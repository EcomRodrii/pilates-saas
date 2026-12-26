'use client';

// Las gráficas de Tentare Manager. Una serie, un color; la comparación, en gris y a trazos. Se dibujan de izquierda
// a derecha al entrar y, arrastrando el dedo, dicen la cifra de cada día. Con «reducir movimiento» salen puestas.
// Quien no las ve tiene los mismos datos en una tabla.

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { ArrowDown, ArrowUp, Minus } from 'lucide-react';
import { curvaMonotona } from '@/components/dashboard/grafica-area';
import { marcasEje } from '@/lib/inicio/cifras';
import { comparar } from '@/lib/gestion/negocio-reglas';
import Link from './enlace';
import { EMPUJE } from './recorrido';

/** La línea pequeña que acompaña a una cifra. Adorno: la cifra lo dice todo. */
export function MiniLinea({ valores, ancho = 72, alto = 26 }: { valores: readonly number[]; ancho?: number; alto?: number }) {
  if (valores.length < 2) return null;
  const max = Math.max(...valores, 0);
  const pts = valores.map((v, i) => [3 + (i / (valores.length - 1)) * (ancho - 6), max > 0 ? alto - 3 - (v / max) * (alto - 6) : alto - 3] as const);
  const fin = pts[pts.length - 1];
  return (
    <svg className="gm-minilinea" width={ancho} height={alto} aria-hidden>
      <path d={curvaMonotona(pts)} />
      <circle cx={fin[0]} cy={fin[1]} r={2.5} />
    </svg>
  );
}

/** «12 % más que…», con su flecha. Sin nada con lo que comparar, no sale. */
export function Comparado({ ahora, antes, con }: { ahora: number; antes: number; con: string }) {
  const c = comparar(ahora, antes, con);
  if (!c) return null;
  const Flecha = c.signo === 'mas' ? ArrowUp : c.signo === 'menos' ? ArrowDown : Minus;
  return <p className="gm-comparado" data-signo={c.signo}><Flecha aria-hidden size={15} strokeWidth={2.4} />{c.texto}</p>;
}

/** Una cifra con su nombre y, a la derecha, su línea. Con `href`, la tarjeta entera lleva a su detalle. */
export function TarjetaCifra({ etiqueta, cifra, ahora, antes, con, nota, valores, href }: {
  etiqueta: string; cifra: string; ahora?: number; antes?: number; con?: string; nota?: string; valores?: readonly number[]; href?: string;
}) {
  return (
    <li className="gm-tarjeta gm-tarjeta-cifra">
      <div className="gm-tarjeta-texto">
        <h2 className="gm-tarjeta-etiqueta">{href ? <Link href={href} transitionTypes={EMPUJE} className="gm-tarjeta-enlace">{etiqueta}</Link> : etiqueta}</h2>
        <p className="gm-tarjeta-numero">{cifra}</p>
        {ahora != null && antes != null && con && <Comparado ahora={ahora} antes={antes} con={con} />}
        {nota && <p className="gm-tarjeta-nota">{nota}</p>}
      </div>
      {valores && <MiniLinea valores={valores} ancho={112} alto={40} />}
    </li>
  );
}

export interface SerieGrafica { nombre: string; valores: readonly number[]; antes?: boolean }

const M = { izq: 4, der: 4, arr: 12, abajo: 26 };

/** Una línea por días, con sus ejes. `dias`: lo que se lee al señalar cada punto; `ejeX`: lo que se escribe debajo. */
export function GraficaDias({ titulo, series, dias, ejeX, formato, formatoEje, alto = 190 }: {
  titulo: string; series: readonly SerieGrafica[]; dias: readonly string[]; ejeX: ReadonlyArray<{ i: number; texto: string }>;
  formato: (n: number) => string; formatoEje: (n: number) => string; alto?: number;
}) {
  const caja = useRef<HTMLDivElement>(null);
  const [ancho, setAncho] = useState(0);
  const [en, setEn] = useState<number | null>(null);
  useEffect(() => {
    const el = caja.current;
    if (!el) return;
    const medir = () => setAncho(Math.round(el.getBoundingClientRect().width));
    medir();
    const o = new ResizeObserver(medir);
    o.observe(el);
    return () => o.disconnect();
  }, []);

  const n = dias.length;
  const marcas = marcasEje(Math.max(0, ...series.flatMap((s) => s.valores)), 3);
  const tope = marcas[marcas.length - 1];
  const base = alto - M.abajo;
  const x = (i: number) => M.izq + (n <= 1 ? 0 : (i / (n - 1)) * (ancho - M.izq - M.der));
  const y = (v: number) => base - (v / tope) * (base - M.arr);
  const senalar = (e: PointerEvent<SVGSVGElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    setEn(Math.min(n - 1, Math.max(0, Math.round(((px - M.izq) / Math.max(1, ancho - M.izq - M.der)) * (n - 1)))));
  };

  return (
    <div ref={caja} className="gm-grafica">
      {series.length > 1 && (
        <ul className="gm-leyenda" aria-hidden>
          {series.map((s) => <li key={s.nombre} data-antes={s.antes || undefined}>{s.nombre}</li>)}
        </ul>
      )}
      <div className="gm-grafica-lienzo" style={{ height: alto }}>
        {ancho > 0 && (
          <svg
            width={ancho} height={alto} aria-hidden
            onPointerDown={senalar} onPointerMove={senalar} onPointerLeave={() => setEn(null)}
            onPointerUp={(e) => { if (e.pointerType !== 'mouse') setEn(null); }} onPointerCancel={() => setEn(null)}
          >
            {marcas.map((m) => (
              <g key={m} className="gm-grafica-eje">
                <line x1={M.izq} x2={ancho - M.der} y1={y(m)} y2={y(m)} />
                <text x={M.izq} y={y(m) - 4}>{formatoEje(m)}</text>
              </g>
            ))}
            {ejeX.map(({ i, texto }) => (
              <text key={i} className="gm-grafica-dia" x={x(i)} y={alto - 6} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}>{texto}</text>
            ))}
            {en !== null && <line className="gm-grafica-guia" x1={x(en)} x2={x(en)} y1={M.arr} y2={base} />}
            {[...series].reverse().map((s) => {
              const pts = s.valores.map((v, i) => [x(i), y(v)] as const);
              const linea = curvaMonotona(pts);
              const fin = pts[pts.length - 1];
              const punto = en !== null ? pts[en] : s.antes ? undefined : fin;
              return (
                <g key={s.nombre} className="gm-grafica-serie" data-antes={s.antes || undefined}>
                  {!s.antes && pts.length > 1 && <path className="gm-grafica-area" d={`${linea} L${fin[0]},${base} L${pts[0][0]},${base} Z`} />}
                  <path className="gm-grafica-linea" d={linea} />
                  {punto && <circle cx={punto[0]} cy={punto[1]} r={4.5} />}
                </g>
              );
            })}
          </svg>
        )}
        {en !== null && (
          <div className="gm-grafica-dato" style={{ '--gm-x': `${x(en)}px`, '--gm-ancho': `${ancho}px` } as CSSProperties} aria-hidden>
            <span>{dias[en]}</span>
            {series.map((s) => s.valores[en] != null && (
              <strong key={s.nombre} data-antes={s.antes || undefined}>{formato(s.valores[en])}</strong>
            ))}
          </div>
        )}
      </div>
      {/* La caja va oculta, no la tabla: una tabla no baja de lo que mide su texto y en Safari ensancha la página. */}
      <div className="sr-only">
        <table>
          <caption>{titulo}</caption>
          <thead><tr><th scope="col">Día</th>{series.map((s) => <th key={s.nombre} scope="col">{s.nombre}</th>)}</tr></thead>
          <tbody>
            {dias.map((d, i) => (
              <tr key={d}><th scope="row">{d}</th>{series.map((s) => <td key={s.nombre}>{s.valores[i] != null ? formato(s.valores[i]) : '–'}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Barras tumbadas, con su cifra al lado: se leen sin tocar nada y crecen con la letra. */
export function Barras({ filas, formato }: { filas: ReadonlyArray<{ clave: string; texto: string; valor: number; actual?: boolean }>; formato: (n: number) => string }) {
  const max = Math.max(...filas.map((f) => f.valor), 0);
  return (
    <ol className="gm-barras">
      {filas.map((f) => (
        <li key={f.clave} data-actual={f.actual || undefined}>
          <span className="gm-barras-texto">{f.texto}</span>
          <span className="gm-barras-carril" aria-hidden><span style={{ width: `${max > 0 ? Math.max(0, (f.valor / max) * 100) : 0}%` }} /></span>
          <span className="gm-barras-valor">{formato(f.valor)}</span>
        </li>
      ))}
    </ol>
  );
}
