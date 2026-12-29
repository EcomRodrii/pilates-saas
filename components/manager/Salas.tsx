'use client';

// Las salas en «Tu estudio»: tocar una para cambiar su nombre o sus plazas. Crear, borrar, color, foto y averías, en el panel.

import { useCallback, useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { supabase } from '@/lib/db/supabase';
import { mensajeDeFalloAlGuardar } from '@/lib/errores';
import { ErrorGestion, guardarEnLaBase } from '@/lib/gestion/cliente';
import { camposTocados } from '@/lib/gestion/clientes-reglas';
import { clasesPorEncima, guardarSala, leerSalas, SIN_PERMISO_SALAS, textoClasesPorEncima, type SalaManager } from '@/lib/gestion/salas';
import { useManager } from './contexto';
import { FilaTexto, FormularioDeHoja, Grupo } from './formulario';

export function Salas({ alGuardar, alEnsuciar }: { alGuardar: (texto: string | null) => void; alEnsuciar: (sucio: boolean) => void }) {
  const { studioId } = useManager().sesion;
  const { alCaducar } = useManager();
  const [salas, setSalas] = useState<SalaManager[] | null>(null);
  const [fallo, setFallo] = useState(false);
  const [elegida, setElegida] = useState<SalaManager | null>(null);
  const [intento, setIntento] = useState(0);

  useEffect(() => {
    let vivo = true;
    leerSalas(supabase, studioId).then(
      (s) => { if (vivo) { setSalas(s); setFallo(false); } },
      (e) => {
        if (!vivo) return;
        if (e instanceof ErrorGestion && e.tipo === 'sin-sesion') { alCaducar(); return; }
        setFallo(true);
      },
    );
    return () => { vivo = false; };
  }, [studioId, alCaducar, intento]);

  if (elegida) return <FormSala sala={elegida} alGuardar={alGuardar} alEnsuciar={alEnsuciar} />;
  if (fallo) {
    return (
      <div className="gm-formulario">
        <p className="gm-nota" role="alert" data-error>No hemos podido cargarlo.</p>
        <div className="gm-formulario-pie"><button type="button" className="gm-boton-secundario" onClick={() => { setFallo(false); setIntento((n) => n + 1); }}>Reintentar</button></div>
      </div>
    );
  }
  if (!salas) return <p className="gm-nota" role="status">Cargando…</p>;
  if (salas.length === 0) return <p className="gm-nota">Aún no hay salas. Se crean desde «Todas las opciones de salas».</p>;
  return (
    <ul className="gm-grupo" aria-label="Salas">
      {salas.map((s) => (
        <li key={s.id}>
          <button type="button" className="gm-fila gm-fila-boton" onClick={() => setElegida(s)}>
            <span className="gm-fila-centro">
              <span className="gm-fila-titulo">{s.nombre}</span>
              <span className="gm-fila-detalle">{s.capacidad} {s.capacidad === 1 ? 'plaza' : 'plazas'}</span>
            </span>
            <ChevronRight aria-hidden size={18} className="gm-chevron" />
          </button>
        </li>
      ))}
    </ul>
  );
}

function FormSala({ sala, alGuardar, alEnsuciar }: { sala: SalaManager; alGuardar: (texto: string | null) => void; alEnsuciar: (sucio: boolean) => void }) {
  const { studioId } = useManager().sesion;
  const inicial = { nombre: sala.nombre, plazas: String(sala.capacidad) };
  const [campos, setCampos] = useState(inicial);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const sucio = campos.nombre !== inicial.nombre || campos.plazas !== inicial.plazas;
  useEffect(() => { alEnsuciar(sucio); }, [sucio, alEnsuciar]);

  const capacidad = Number(campos.plazas);
  const bloqueo = !campos.nombre.trim() ? 'Ponle un nombre a la sala.' : !(capacidad >= 1) ? 'En una sala cabe al menos 1 persona.' : null;

  const guardar = useCallback(async () => {
    if (bloqueo || guardando) return;
    const tocados = camposTocados({ nombre: sala.nombre, capacidad: sala.capacidad }, { nombre: campos.nombre.trim(), capacidad });
    if (Object.keys(tocados).length === 0) { alGuardar(null); return; }
    setGuardando(true);
    setError(null);
    // Al bajar las plazas, primero se dice lo que queda por encima; se guarda al pulsar otra vez.
    if (!aviso && capacidad < sala.capacidad) {
      try {
        const n = await clasesPorEncima(supabase, studioId, sala.id, capacidad);
        if (n > 0) { setAviso(textoClasesPorEncima(n, capacidad)); setGuardando(false); return; }
      } catch {
        setError('No hemos podido comprobar las clases de esta sala. No se ha guardado nada.');
        setGuardando(false);
        return;
      }
    }
    const r = await guardarEnLaBase(() => guardarSala(supabase, studioId, sala.id, tocados));
    setGuardando(false);
    if (!r.ok) {
      setError(r.error instanceof Error && r.error.message === SIN_PERMISO_SALAS ? SIN_PERMISO_SALAS : mensajeDeFalloAlGuardar(r.error));
      return;
    }
    alGuardar('Sala guardada');
  }, [bloqueo, guardando, sala, campos.nombre, capacidad, aviso, studioId, alGuardar]);

  const cambiar = (c: Partial<typeof inicial>) => { setCampos((x) => ({ ...x, ...c })); setAviso(null); setError(null); };

  return (
    <FormularioDeHoja boton={aviso ? 'Guardar igualmente' : 'Guardar'} guardando={guardando} error={error ?? bloqueo} alEnviar={() => void guardar()}>
      <Grupo>
        <FilaTexto nombre="Nombre" value={campos.nombre} alCambiar={(nombre) => cambiar({ nombre })} maxLength={80} />
        <FilaTexto nombre="Plazas" value={campos.plazas} alCambiar={(v) => cambiar({ plazas: v.replace(/\D/g, '').slice(0, 3) })} inputMode="numeric" pattern="[0-9]*" />
      </Grupo>
      {aviso && <p className="gm-aviso" role="alert">{aviso}</p>}
    </FormularioDeHoja>
  );
}
