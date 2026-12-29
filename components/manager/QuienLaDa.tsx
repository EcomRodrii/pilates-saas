'use client';

// Quién da la clase y, si aún no ha empezado, cambiarlo. Es la sustitución del panel («¿Ya sabes quién la da?»): queda
// anotada, se avisa a quien la va a dar y el servidor comprueba que no tenga otra clase a esa hora.

import { useImperativeHandle, useState, type Ref } from 'react';
import { ChevronRight } from 'lucide-react';
import { useManager } from './contexto';
import { HojaAcciones, HojaCompleta } from './hojas';
import { Esqueleto, Iniciales, Seccion } from './piezas';
import { leerOpcionesClase } from '@/lib/gestion/cliente';
import { asignarClase, type Hecho } from '@/lib/gestion/cliente-clase';

interface Quien { id: string; nombre: string }

export function QuienLaDa({ sesionId, clase, actual, alHacer, ref }: {
  sesionId: string; clase: string; actual: (Quien & { cubierta?: true }) | null; alHacer: (r: Hecho) => void;
  /** Para abrir la elección desde «Editar clase». */
  ref?: Ref<{ abrir: () => void }>;
}) {
  const { sesion } = useManager();
  const [abierta, setAbierta] = useState(false);
  const [equipo, setEquipo] = useState<Quien[] | 'fallo' | null>(null);
  const [elegida, setElegida] = useState<Quien | null>(null);
  const [guardando, setGuardando] = useState(false);

  const cargar = async () => {
    setEquipo(null);
    const o = await leerOpcionesClase(sesion, sesionId);
    setEquipo(o && o !== 'no-puede' ? o.instructoras.filter((i) => i.id !== actual?.id) : 'fallo');
  };
  const abrir = () => { setAbierta(true); void cargar(); };
  useImperativeHandle(ref, () => ({ abrir }));
  const confirmar = async (quien: Quien) => {
    setGuardando(true);
    alHacer(await asignarClase(sesionId, quien));
    setGuardando(false);
  };

  // Solo cabe una sustitución por clase: volver a cambiarla es editar la clase, en el panel.
  if (actual?.cubierta) {
    return (
      <Seccion etiqueta="Quién da la clase">
        <li className="gm-fila">
          <Iniciales nombre={actual.nombre} />
          <span className="gm-fila-centro">
            <span className="gm-fila-titulo">{actual.nombre}</span>
            <span className="gm-fila-detalle">Da la clase por sustitución. Otro cambio, en «Más de esta clase».</span>
          </span>
        </li>
      </Seccion>
    );
  }

  return (
    <>
      <Seccion etiqueta="Quién da la clase">
        <li>
          <button type="button" className="gm-fila gm-fila-boton" aria-haspopup="dialog" disabled={guardando} aria-busy={guardando || undefined} onClick={abrir}>
            {actual ? <Iniciales nombre={actual.nombre} /> : <span className="gm-marca" aria-hidden />}
            <span className="gm-fila-centro">
              <span className="gm-fila-titulo">{actual?.nombre ?? 'Sin instructor'}</span>
              <span className="gm-fila-detalle">{guardando ? 'Cambiando…' : actual ? 'Da la clase' : 'Elige quién la da'}</span>
            </span>
            <ChevronRight aria-hidden className="gm-chevron" size={18} />
          </button>
        </li>
      </Seccion>

      <HojaCompleta abierta={abierta} titulo="Quién la da" alCerrar={() => setAbierta(false)}>
        {abierta && (
          <div className="gm-hoja-cuerpo">
            {equipo === null ? <Esqueleto /> : equipo === 'fallo' ? (
              <p className="gm-aviso" role="alert" data-error>
                No hemos podido cargar el equipo
                <button type="button" className="gm-enlace" onClick={() => void cargar()}>Reintentar</button>
              </p>
            ) : equipo.length === 0 ? <p className="gm-nota">No hay nadie más disponible ese día.</p> : (
              <ul className="gm-lista" data-plana="">
                {equipo.map((q) => (
                  <li key={q.id}>
                    <button type="button" className="gm-fila gm-fila-boton" onClick={() => { setAbierta(false); setElegida(q); }}>
                      <Iniciales nombre={q.nombre} />
                      <span className="gm-fila-centro"><span className="gm-fila-titulo">{q.nombre}</span></span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </HojaCompleta>
      <HojaAcciones
        confirmar
        abierta={elegida !== null}
        titulo={elegida ? `¿La da ${elegida.nombre}?` : ''}
        sub={`${clase}. La clase queda a su nombre y se lo avisamos.${actual ? ` Se anota como sustitución de ${actual.nombre}.` : ''} A los clientes apuntados, según tus ajustes.`}
        alCerrar={() => setElegida(null)}
        acciones={[{ texto: 'Confirmar', alElegir: () => { if (elegida) void confirmar(elegida); } }]}
      />
    </>
  );
}
