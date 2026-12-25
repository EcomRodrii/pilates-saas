'use client';

// Cuándo puede cubrir una clase. Lo que decide vive en `/api/portal/instructora/disponibilidad`.

import { Fragment, useCallback, useState } from 'react';
import { Check } from 'lucide-react';
import { useManager } from './contexto';
import { Cabecera, Esqueleto } from './piezas';
import { Fallo, useServidor } from './use-servidor';
import { useEnLinea } from './usos';
import { ErrorGestion, leerAgenda } from '@/lib/gestion/cliente';
import { guardarDisponibilidad, leerDisponibilidad } from '@/lib/gestion/cliente-instructor';
import { DIAS, FRANJAS, celdaKey } from '@/lib/sustituciones/franjas';
import { celdasDesdeClases } from '@/lib/sustituciones/disponibilidad-desde-clases';
import { alternarDia, resumenDisponibilidad, textoResumenDisponibilidad } from '@/lib/student/disponibilidad-vista';
import { clasesLocalesDesdeAgenda } from '@/lib/student/agenda-instructora';
import { addDias, hoyISO } from '@/lib/student/formato';

const CLAVES = FRANJAS.map((f) => f.key);

export function Disponibilidad() {
  const { sesion, alCaducar } = useManager();
  const enLinea = useEnLinea();
  const cargar = useCallback(async () => {
    const hoy = hoyISO();
    const [celdas, clases] = await Promise.all([leerDisponibilidad(sesion), leerAgenda(sesion, hoy, addDias(hoy, 27))]);
    return { celdas, desdeClases: [...celdasDesdeClases(clasesLocalesDesdeAgenda(clases))] };
  }, [sesion]);
  const { datos, error, reintentar } = useServidor(cargar);

  const [editadas, setEditadas] = useState<Set<string> | null>(null);
  const [guardadas, setGuardadas] = useState<Set<string> | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<{ texto: string; mal: boolean } | null>(null);
  const actuales = editadas ?? guardadas ?? new Set(datos?.celdas ?? []);
  const cambiar = (s: Set<string>) => { setEditadas(s); setAviso(null); };
  const alternar = (clave: string) => {
    const s = new Set(actuales);
    if (s.has(clave)) s.delete(clave); else s.add(clave);
    cambiar(s);
  };

  const guardar = async () => {
    if (!editadas || guardando || editadas.size === 0) return;
    setGuardando(true);
    try {
      await guardarDisponibilidad(sesion, [...editadas]);
      setGuardadas(editadas);
      setEditadas(null);
      setAviso({ mal: false, texto: 'Disponibilidad guardada' });
    } catch (e) {
      if (e instanceof ErrorGestion && e.tipo === 'sin-sesion') { alCaducar(); return; }
      setAviso({ mal: true, texto: e instanceof ErrorGestion ? e.message : 'No hemos podido guardarla. Vuelve a intentarlo.' }); // toast-no-es-error: es un aviso en pantalla, en rojo
    }
    setGuardando(false);
  };

  const resumen = textoResumenDisponibilidad(resumenDisponibilidad(actuales));

  return (
    <main className="gm-pantalla">
      <Cabecera atras titulo="Disponibilidad" sub="Cuándo puedes cubrir una clase" />
      {error ? <Fallo error={error} reintentar={reintentar} /> : !datos ? <Esqueleto /> : (
        <>
          <p className="gm-nota" data-testid="resumen-disponibilidad">{resumen ?? 'Sin ninguna franja marcada no te pueden proponer para cubrir clases.'}</p>
          <div className="gm-rejilla" role="group" aria-label="Disponibilidad por día y franja" style={{ gridTemplateColumns: `minmax(4.5rem, auto) repeat(${FRANJAS.length}, minmax(0, 1fr))` }}>
            <span />
            {FRANJAS.map((f) => <span key={f.key} className="gm-rejilla-franja">{f.label}</span>)}
            {DIAS.map((d) => (
              <Fragment key={d.dow}>
                <button type="button" className="gm-rejilla-dia" aria-label={`Marcar o quitar el ${d.label.toLowerCase()} entero`} onClick={() => cambiar(alternarDia(actuales, d.dow, CLAVES))}>
                  {d.label}
                </button>
                {FRANJAS.map((f) => {
                  const clave = celdaKey(d.dow, f.key);
                  const on = actuales.has(clave);
                  return (
                    <button key={clave} type="button" className="gm-rejilla-celda" aria-pressed={on} aria-label={`${d.label}, ${f.label}`} data-celda={clave} onClick={() => alternar(clave)}>
                      {on && <Check aria-hidden size={18} />}
                    </button>
                  );
                })}
              </Fragment>
            ))}
          </div>
          {datos.desdeClases.length > 0 && (
            <div className="gm-formulario-pie">
              <button type="button" className="gm-boton-secundario" onClick={() => cambiar(new Set([...actuales, ...datos.desdeClases]))}>Rellenar con mis clases</button>
            </div>
          )}
          {aviso && <p role={aviso.mal ? 'alert' : 'status'} className="gm-nota" data-error={aviso.mal || undefined}>{aviso.texto}</p>}
          <div className="gm-formulario-pie">
            <button type="button" className="gm-boton" disabled={!enLinea || guardando || !editadas || editadas.size === 0} onClick={() => void guardar()}>
              {guardando ? 'Guardando…' : 'Guardar disponibilidad'}
            </button>
          </div>
        </>
      )}
    </main>
  );
}
