'use client';

// Las peticiones de clase fija que esperan un sí o un no: darla, ampliarla, una pausa o la vuelta de una pausa que no
// pudo volver sola. Hasta que el estudio decide no cambia nada, y el cliente recibe la respuesta en su app.

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import { useManager } from './contexto';
import { HojaAcciones, HojaCompleta } from './hojas';
import { Seccion } from './piezas';
import { EMPUJE } from './recorrido';
import { decidirPeticion, type PeticionClaseFija } from '@/lib/gestion/cliente-decidir';
import {
  AVISO_QUITAR_CLASE_FIJA, detallePeticion, MAX_MOTIVO_PETICION, quePidePeticion, textoAprobarPeticion, textoRechazarPeticion,
} from '@/lib/plazas-fijas-solicitudes';

export function PeticionesClaseFija({ peticiones, alDecidir, recargar }: {
  peticiones: PeticionClaseFija[]; alDecidir: (texto: string) => void; recargar: () => void;
}) {
  const { alCaducar } = useManager();
  const router = useRouter();
  const [vista, setVista] = useState<PeticionClaseFija | null>(null);
  const [motivo, setMotivo] = useState('');
  const [quitando, setQuitando] = useState(false);
  const [guardando, setGuardando] = useState<'si' | 'no' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const abrir = (p: PeticionClaseFija) => { setVista(p); setMotivo(''); setError(null); };

  async function decidir(aprobar: boolean) {
    if (!vista || guardando) return;
    setGuardando(aprobar ? 'si' : 'no');
    setError(null);
    const r = await decidirPeticion(vista, aprobar, motivo);
    setGuardando(null);
    if (r.ok) { setVista(null); alDecidir(r.texto); return; }
    if (r.sesionCaducada) { alCaducar(); return; }
    setError(r.error);
    // Ahora pasa de su límite: se ve aquí mismo y el botón ya dice «igualmente». Lo demás (la ha decidido otra persona),
    // lo dice la lista al volver a leerla.
    if (r.codigo === 'SUPERA_LIMITE') setVista({ ...vista, superaLimite: true }); else recargar();
  }

  const detalle = vista && detallePeticion(vista);
  return (
    <>
      {peticiones.length > 0 && (
        <Seccion titulo="Clases fijas" contador={peticiones.length} plana>
          {peticiones.map((p) => (
            <li key={p.id} data-testid="peticion-clase-fija">
              <button type="button" className="gm-fila gm-fila-boton" onClick={() => abrir(p)}>
                <span className="gm-fila-centro">
                  <span className="gm-fila-titulo">{p.socia}</span>
                  <span className="gm-fila-detalle">{quePidePeticion(p)} · {p.franja}</span>
                </span>
                <ChevronRight aria-hidden className="gm-chevron" size={18} />
              </button>
            </li>
          ))}
        </Seccion>
      )}
      <HojaCompleta abierta={vista !== null} titulo={vista?.socia ?? ''} textoCerrar="Cerrar" alCerrar={() => setVista(null)}>
        {vista && (
          <form className="gm-formulario" onSubmit={(e) => { e.preventDefault(); void decidir(true); }}>
            <div className="gm-campos">
              <ul className="gm-frases">
                <li data-fuerte>{quePidePeticion(vista)}</li>
                <li>{vista.franja}</li>
                {detalle && <li data-tono={vista.superaLimite ? 'aviso' : undefined}>{detalle}</li>}
                <li><button type="button" className="gm-enlace" onClick={() => { setVista(null); router.push(`/manager/clientes/${vista.socioId}`, { transitionTypes: EMPUJE }); }}>Ver su ficha</button></li>
              </ul>
              <label className="gm-campo">Motivo si no la apruebas (opcional, lo verá en su app)
                <input value={motivo} maxLength={MAX_MOTIVO_PETICION} autoComplete="off" onChange={(e) => setMotivo(e.target.value)} />
              </label>
            </div>
            {error && <p className="gm-nota" role="alert" data-error>{error}</p>}
            <div className="gm-formulario-pie">
              <button type="submit" className="gm-boton" disabled={guardando !== null} aria-busy={guardando === 'si' || undefined}>
                {guardando === 'si' ? 'Guardando…' : textoAprobarPeticion(vista)}
              </button>
              <button
                type="button" className="gm-boton-secundario" data-peligro={vista.tipo === 'REANUDAR' || undefined}
                disabled={guardando !== null} aria-busy={guardando === 'no' || undefined}
                onClick={() => (vista.tipo === 'REANUDAR' ? setQuitando(true) : void decidir(false))}
              >
                {guardando === 'no' ? 'Guardando…' : textoRechazarPeticion(vista)}
              </button>
            </div>
          </form>
        )}
      </HojaCompleta>
      <HojaAcciones
        confirmar
        abierta={quitando}
        titulo={`¿Quitar la clase fija a ${vista?.socia ?? ''}?`}
        sub={AVISO_QUITAR_CLASE_FIJA}
        acciones={[{ texto: 'Quitar', peligro: true, alElegir: () => void decidir(false) }]}
        alCerrar={() => setQuitando(false)}
      />
    </>
  );
}
