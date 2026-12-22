'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as KeyboardEventReact } from 'react';
import { PortadaFrente, PortadaReverso, type DatosPortada } from './portadas';

// El archivo como una pila de discos, igual que el de Shopify Editions: las portadas apiladas en perspectiva, la más
// reciente delante. Con la rueda, el dedo o las flechas se pasa de una a otra; al tocar la de delante sale de la pila y
// se ve de frente y, al tocarla otra vez, del revés (lo que trae y su QR); «Detalles» la saca ya del revés; «Abrir» entra. Sin JS se ve la pila y
// cada portada es un botón; con movimiento reducido no hay transiciones.

export interface EdicionEnEstante extends DatosPortada {
  slug: string;
  ruta: string;
  lema: string;
  fecha: string;
  /** «Vista previa · sin aprobar», o null si está publicada. */
  estado: string | null;
}

type Modo = 'pila' | 'frente' | 'reverso';

export function Estanteria({ ediciones }: { ediciones: EdicionEnEstante[] }) {
  const [actual, setActual] = useState(0);
  const [modo, setModo] = useState<Modo>('pila');
  const escena = useRef<HTMLDivElement>(null);
  const bloqueo = useRef(0);
  const e = ediciones[actual];

  const ir = useCallback((paso: number) => {
    setModo('pila');
    setActual((a) => Math.min(ediciones.length - 1, Math.max(0, a + paso)));
  }, [ediciones.length]);

  // La rueda y el dedo pasan de disco (uno por gesto) mientras se mira la pila.
  useEffect(() => {
    const el = escena.current;
    if (!el || modo !== 'pila' || ediciones.length < 2) return;
    const paso = (delta: number) => {
      const ahora = performance.now();
      if (Math.abs(delta) < 24 || ahora - bloqueo.current < 450) return;
      bloqueo.current = ahora;
      ir(delta > 0 ? 1 : -1);
    };
    const rueda = (ev: WheelEvent) => { ev.preventDefault(); paso(ev.deltaY); };
    let inicio: number | null = null;
    const empieza = (ev: TouchEvent) => { inicio = ev.touches[0]?.clientY ?? null; };
    const acaba = (ev: TouchEvent) => {
      if (inicio === null) return;
      paso(inicio - (ev.changedTouches[0]?.clientY ?? inicio));
      inicio = null;
    };
    el.addEventListener('wheel', rueda, { passive: false });
    el.addEventListener('touchstart', empieza, { passive: true });
    el.addEventListener('touchend', acaba, { passive: true });
    return () => { el.removeEventListener('wheel', rueda); el.removeEventListener('touchstart', empieza); el.removeEventListener('touchend', acaba); };
  }, [ir, modo, ediciones.length]);

  useEffect(() => {
    if (modo === 'pila') return;
    const tecla = (ev: KeyboardEvent) => { if (ev.key === 'Escape') setModo('pila'); };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [modo]);

  if (!e) return <p className="fe-estante-vacio">Todavía no hay ediciones publicadas.</p>;

  const flechas = (ev: KeyboardEventReact) => {
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowRight') { ev.preventDefault(); ir(1); }
    if (ev.key === 'ArrowUp' || ev.key === 'ArrowLeft') { ev.preventDefault(); ir(-1); }
  };

  return (
    <div className="fe-estante fe-escaparate" data-modo={modo}>
      <div ref={escena} className="fe-pila-escena" onKeyDown={flechas}>
        <ul className="fe-pila" aria-label="Ediciones">
          {ediciones.map((x, i) => {
            const k = i - actual;
            const fuera = modo !== 'pila' && k === 0;
            const cara = fuera && modo === 'reverso' ? 'atras' : 'frente';
            return (
              <li key={x.slug} style={{ '--k': k } as CSSProperties} data-k={k > 0 ? 'detras' : k < 0 ? 'delante' : 'actual'} data-fuera={fuera || undefined}>
                <button
                  type="button"
                  className="fe-pila-disco"
                  aria-label={`${x.marca} ${x.periodo}: ${x.lema}`}
                  aria-current={k === 0 ? 'true' : undefined}
                  aria-pressed={fuera ? modo === 'reverso' : undefined}
                  // Tocar la de delante la saca de la pila; tocarla fuera le da la vuelta. Tocar otra la trae delante.
                  onClick={() => { if (k !== 0) { setActual(i); setModo('pila'); } else setModo(modo === 'frente' ? 'reverso' : 'frente'); }}
                >
                  {/* Una sola cara a la vez: la nueva entra girando desde el canto (fiable con las cajas 3D de dentro). */}
                  <span key={cara} className="fe-pila-cara" data-cara={cara}>
                    {cara === 'atras' ? <PortadaReverso d={x} /> : <PortadaFrente d={x} />}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <section className="fe-estante-barra" aria-label={`${e.marca} ${e.periodo}`} aria-live="polite">
        <p><small>{e.estado ?? e.fecha}</small><b>{e.periodo} · {e.lema}</b></p>
        <div>
          {modo === 'pila'
            ? <button type="button" className="fe-pastilla" onClick={() => setModo('reverso')}>Detalles</button>
            : <button type="button" className="fe-pastilla" onClick={() => setModo('pila')}>Volver</button>}
          <Link href={e.ruta} className="fe-pastilla fe-pastilla--abrir">Abrir</Link>
        </div>
      </section>
    </div>
  );
}
