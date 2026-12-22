'use client';

import Link from 'next/link';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { PortadaFrente, PortadaReverso, type DatosPortada } from './portadas';

// El archivo como la estantería de Shopify Editions: una pared clara con una balda y las portadas de pie encima, y abajo
// la línea de tiempo de las ediciones. Al tocar una portada sale de la balda hasta el centro (las demás se desenfocan),
// con su nombre a la izquierda; al tocarla otra vez se da la vuelta (lo que trae y su QR). «Abrir» entra en la edición.
// Escape o tocar la pared la devuelven a su sitio. Sin JS se ve la balda; con movimiento reducido no hay transiciones.

export interface EdicionEnEstante extends DatosPortada {
  slug: string;
  ruta: string;
  lema: string;
  fecha: string;
  anio: string;
  numero: number;
  /** «Vista previa · sin aprobar», o null si está publicada. */
  estado: string | null;
}

type Modo = 'estante' | 'frente' | 'reverso';

export function Estanteria({ ediciones }: { ediciones: EdicionEnEstante[] }) {
  const [actual, setActual] = useState(0);
  const [modo, setModo] = useState<Modo>('estante');
  const pared = useRef<HTMLDivElement>(null);
  const huecos = useRef<(HTMLLIElement | null)[]>([]);
  const botones = useRef<(HTMLButtonElement | null)[]>([]);
  const [salto, setSalto] = useState<{ dx: number; dy: number; s: number } | null>(null);
  const e = ediciones[actual];

  // Cuánto tiene que moverse y crecer la portada elegida para quedar en el centro de la pared.
  const medir = useCallback(() => {
    const hueco = huecos.current[actual];
    const p = pared.current;
    if (!hueco || !p || modo === 'estante') return setSalto(null);
    const h = hueco.getBoundingClientRect();
    const r = p.getBoundingClientRect();
    const lado = Math.min(r.height * 0.8, r.width * 0.84, 520);
    setSalto({ dx: r.left + r.width / 2 - (h.left + h.width / 2), dy: r.top + r.height / 2 - (h.top + h.height / 2), s: lado / h.width });
  }, [actual, modo]);

  useLayoutEffect(() => { medir(); }, [medir]);
  useEffect(() => {
    if (modo === 'estante') return;
    window.addEventListener('resize', medir);
    const tecla = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      setModo('estante');
      botones.current[actual]?.focus();
    };
    window.addEventListener('keydown', tecla);
    return () => { window.removeEventListener('resize', medir); window.removeEventListener('keydown', tecla); };
  }, [modo, medir, actual]);

  if (!e) return <p className="fe-estante-vacio">Todavía no hay ediciones publicadas.</p>;

  const sacar = (i: number, cara: Modo = 'frente') => { setActual(i); setModo(cara); };
  const senalar = (i: number) => { if (modo === 'estante') setActual(i); };

  return (
    <div className="fe-estante fe-escaparate" data-modo={modo}>
      <div
        ref={pared}
        className="fe-pared"
        // Tocar la pared (no una portada) devuelve la elegida a la balda.
        onClick={(ev) => { if (modo !== 'estante' && !(ev.target as HTMLElement).closest('.fe-tapa')) setModo('estante'); }}
      >
        <div className="fe-sacada" aria-live="polite">
          {modo !== 'estante' && (
            <>
              <h2>{e.titulo}</h2>
              <p>{e.marca} · {e.fecha}</p>
            </>
          )}
        </div>

        <div className="fe-balda-zona">
          <ul className="fe-balda" aria-label="Ediciones">
            {ediciones.map((x, i) => {
              const fuera = modo !== 'estante' && i === actual;
              const cara = fuera && modo === 'reverso' ? 'atras' : 'frente';
              return (
                <li key={x.slug} ref={(el) => { huecos.current[i] = el; }} data-fuera={fuera || undefined} data-actual={i === actual || undefined}>
                  <div
                    className="fe-tapa"
                    style={fuera && salto ? ({ '--dx': `${salto.dx}px`, '--dy': `${salto.dy}px`, '--s': salto.s } as CSSProperties) : undefined}
                  >
                    <button
                      ref={(el) => { botones.current[i] = el; }}
                      type="button"
                      className="fe-pila-disco"
                      aria-label={`${x.marca} ${x.periodo}: ${x.lema}`}
                      aria-pressed={fuera ? modo === 'reverso' : undefined}
                      onMouseEnter={() => senalar(i)}
                      onFocus={() => senalar(i)}
                      // En la balda, tocarla la saca; fuera, tocarla le da la vuelta.
                      onClick={() => (fuera ? setModo(modo === 'frente' ? 'reverso' : 'frente') : sacar(i))}
                    >
                      {/* Una sola cara a la vez: la nueva entra girando desde el canto. */}
                      <span key={cara} className="fe-pila-cara" data-cara={cara}>
                        {cara === 'atras' ? <PortadaReverso d={x} /> : <PortadaFrente d={x} />}
                      </span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="fe-balda-tabla" aria-hidden="true" />
        </div>
      </div>

      <section className="fe-estante-barra" aria-label={`${e.marca} ${e.periodo}`}>
        <ol className="fe-linea" aria-label="Línea de tiempo">
          {ediciones.map((x, i) => (
            <li key={x.slug}>
              <button type="button" aria-current={i === actual ? 'true' : undefined} onClick={() => sacar(i)} onMouseEnter={() => senalar(i)}>
                <small>{x.anio}</small>
                <small>Nº {String(x.numero).padStart(2, '0')}</small>
                <b>{x.titulo}</b>
              </button>
            </li>
          ))}
        </ol>
        <div className="fe-estante-acciones">
          {e.estado && <small className="fe-estante-estado">{e.estado}</small>}
          {modo === 'estante'
            ? <button type="button" className="fe-pastilla" onClick={() => sacar(actual, 'reverso')}>Detalles</button>
            : <button type="button" className="fe-pastilla" onClick={() => setModo(modo === 'frente' ? 'reverso' : 'frente')}>Dar la vuelta</button>}
          <Link href={e.ruta} className="fe-pastilla fe-pastilla--abrir">Abrir</Link>
        </div>
      </section>
    </div>
  );
}
