'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { LogoTentare } from '@/components/marca/logo-tentare';
import type { EdicionRegistrada } from '@/lib/editions/registro';

// El archivo como una estantería de discos. En el ordenador, las ediciones de pie en una balda: al pulsar una, sale al
// frente; «Detalles» le da la vuelta y enseña el reverso (lo que trae). En el móvil, una caja de discos: la de arriba
// está de pie, las demás tumbadas detrás; se toca otra para sacarla. Cada portada está hecha de capas que se separan
// con el puntero (profundidad), y nada de eso es imprescindible: sin JS o con movimiento reducido se ve y se abre igual.

export interface EdicionEnEstante {
  slug: string;
  ruta: string;
  portada: EdicionRegistrada['portada'];
  marca: string;
  numero: number;
  periodo: string;
  lema: string;
  fecha: string;
  /** «Vista previa · sin aprobar», o null si está publicada. */
  estado: string | null;
  total: string;
  capitulos: { numero: string; nombre: string; cuantas?: number }[];
}

const dos = (n: number) => String(n).padStart(2, '0');

function Frente({ e }: { e: EdicionEnEstante }) {
  if (e.portada === '2027') {
    return (
      <div className="fe-cub fe-cub--2027">
        <span className="fe-cub-banda" />
        <span className="fe-cub-capa fe-cub-cifra" style={{ '--z': 1 } as CSSProperties}>20<br />27</span>
        <span className="fe-cub-capa fe-cub-movil" style={{ '--z': 3 } as CSSProperties}>
          {/* eslint-disable-next-line @next/next/no-img-element -- captura ya optimizada de la propia edición */}
          <img src="/editions/2027/capturas/app-inicio-390.webp" alt="" width={390} height={844} loading="lazy" decoding="async" />
        </span>
        <span className="fe-cub-capa fe-cub-sello" style={{ '--z': 4 } as CSSProperties}><LogoTentare formato="isotipo" tinta="tinta" decorativo /></span>
        <span className="fe-cub-capa fe-cub-pie" style={{ '--z': 2 } as CSSProperties}>
          <small>{e.marca} · Nº {dos(e.numero)}</small>
          <b>{e.lema}</b>
        </span>
      </div>
    );
  }
  return (
    <div className="fe-cub fe-cub--invierno">
      <span className="fe-cub-capa fe-cub-arcos" style={{ '--z': 1 } as CSSProperties}><i /><i /><i /><i /></span>
      <span className="fe-cub-capa fe-cub-cifra" style={{ '--z': 2 } as CSSProperties}>26</span>
      <span className="fe-cub-capa fe-cub-pastilla" style={{ '--z': 4 } as CSSProperties}>{e.lema}</span>
      <span className="fe-cub-capa fe-cub-pie" style={{ '--z': 3 } as CSSProperties}>
        <small>{e.marca} · Nº {dos(e.numero)}</small>
        <b>{e.periodo}</b>
      </span>
    </div>
  );
}

function Reverso({ e }: { e: EdicionEnEstante }) {
  return (
    <div className={`fe-cub fe-cub-reverso fe-cub--${e.portada === '2027' ? '2027' : 'invierno'}`}>
      <span className="fe-cub-banda" />
      <p className="fe-rev-cab"><span>Nº {dos(e.numero)}</span><span>{e.periodo}</span></p>
      <p className="fe-rev-lema">{e.lema}</p>
      <ol className="fe-rev-lista">
        {e.capitulos.map((c) => (
          <li key={c.numero}><span>{c.numero}</span>{c.nombre}{c.cuantas ? <em>{c.cuantas}</em> : null}</li>
        ))}
      </ol>
      <p className="fe-rev-pie">
        <span className="fe-rev-logo"><LogoTentare formato="isotipo" tinta={e.portada === '2027' ? 'blanco' : 'tinta'} decorativo /></span>
        <span>{e.total}<br />{e.fecha}<br />tentare.app{e.ruta}</span>
      </p>
    </div>
  );
}

/** La portada, de frente o del revés, con la profundidad que sigue al puntero. */
function Disco({ e, girada, viva }: { e: EdicionEnEstante; girada: boolean; viva: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const mover = (ev: PointerEvent<HTMLDivElement>) => {
    if (!viva || ev.pointerType !== 'mouse') return;
    const r = ref.current!.getBoundingClientRect();
    ref.current!.style.setProperty('--px', ((ev.clientX - r.left) / r.width - 0.5).toFixed(3));
    ref.current!.style.setProperty('--py', ((ev.clientY - r.top) / r.height - 0.5).toFixed(3));
  };
  const soltar = () => { ref.current?.style.setProperty('--px', '0'); ref.current?.style.setProperty('--py', '0'); };
  return (
    <div ref={ref} className="fe-disco" onPointerMove={mover} onPointerLeave={soltar}>
      {/* Una sola cara a la vez: la nueva entra girando desde el canto (más fiable que dos caras en 3D con capas). */}
      <div key={girada ? 'atras' : 'frente'} className="fe-disco-cara" data-cara={girada ? 'atras' : 'frente'}>
        {girada ? <Reverso e={e} /> : <Frente e={e} />}
      </div>
    </div>
  );
}

export function Estanteria({ ediciones }: { ediciones: EdicionEnEstante[] }) {
  const [actual, setActual] = useState(0);
  const [abierta, setAbierta] = useState(false);
  const [girada, setGirada] = useState(false);
  const volverA = useRef<HTMLButtonElement | null>(null);
  const e = ediciones[actual];

  const sacar = (i: number, boton: HTMLButtonElement) => { volverA.current = boton; setActual(i); setGirada(false); setAbierta(true); };
  const cerrar = useCallback(() => { setAbierta(false); setGirada(false); volverA.current?.focus(); }, []);

  useEffect(() => {
    if (!abierta) return;
    const tecla = (ev: KeyboardEvent) => { if (ev.key === 'Escape') cerrar(); };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [abierta, cerrar]);

  if (!e) return <p className="fe-estante-vacio">Todavía no hay ediciones publicadas.</p>;

  return (
    <div className="fe-estante" data-abierta={abierta ? '' : undefined}>
      {/* La balda (ordenador) o la caja (móvil): cada portada es un botón que la saca al frente. */}
      <ul className="fe-balda" aria-label="Ediciones">
        {ediciones.map((x, i) => (
          <li key={x.slug} data-actual={i === actual ? '' : undefined} style={{ '--i': i } as CSSProperties}>
            <button type="button" className="fe-balda-disco" onClick={(ev) => sacar(i, ev.currentTarget)} aria-label={`${x.marca} ${x.periodo}: ${x.lema}`}>
              <Frente e={x} />
            </button>
            <span className="fe-balda-rotulo"><b>{x.periodo}</b>{x.lema}</span>
          </li>
        ))}
      </ul>

      {/* El escaparate: la portada elegida, de frente o del revés. */}
      <section className="fe-escaparate" aria-label={`${e.marca} ${e.periodo}`} aria-live="polite">
        <div className="fe-escaparate-escena">
          <Disco key={e.slug} e={e} girada={girada} viva />
        </div>
        <div className="fe-escaparate-barra">
          <p><small>{e.estado ?? e.fecha}</small><b>{e.periodo} · {e.lema}</b></p>
          <div>
            <button type="button" className="fe-escaparate-volver" onClick={cerrar}>Volver</button>
            <button type="button" className="fe-escaparate-boton" aria-pressed={girada} onClick={() => setGirada((g) => !g)}>
              {girada ? 'Portada' : 'Detalles'}
            </button>
            <Link href={e.ruta} className="fe-escaparate-boton fe-escaparate-boton--abrir">Abrir</Link>
          </div>
        </div>
      </section>
    </div>
  );
}
