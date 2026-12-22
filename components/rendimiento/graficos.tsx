'use client';

// Las gráficas de Rendimiento: línea pequeña, periodo contra el anterior y barra por partes.
// SVG propio con los tokens del panel: `ChartLine` no compara dos periodos.
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { OrigenReservas, PeriodoResumen } from '@/lib/crecimiento/resumen';
import { masDias } from '@/lib/utils';
import { diaCorto } from './piezas';

const ANCHO_INICIAL = 720, ALTO = 220, IZQ = 44, DER = 8, ARRIBA = 10, ABAJO = 26;
const AHORA = 'var(--cat-4)';
/** El periodo anterior, en gris y a trazos: es la referencia, no otra medida. */
const ANTES = 'var(--muted-foreground)';

/** Un tope «redondo» para el eje, con cuatro tramos. */
export function topeDelEje(max: number): number {
  if (max <= 4) return 4;
  const base = 10 ** Math.floor(Math.log10(max / 4));
  const paso = [1, 2, 2.5, 5, 10].map(f => f * base).find(p => p * 4 >= max && (max < 10 ? Number.isInteger(p) : true)) ?? 10 * base;
  return paso * 4;
}

const camino = (xs: readonly number[], x: (i: number) => number, y: (v: number) => number) =>
  xs.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');

/** La forma de una cifra en su tarjeta. Decorativa: el número y su cambio van escritos al lado. */
export function Tendencia({ serie }: { serie: readonly number[] }) {
  if (serie.length < 2) return null;
  const max = Math.max(...serie, 1);
  return (
    <svg aria-hidden viewBox="0 0 96 28" preserveAspectRatio="none" className="h-7 w-20 shrink-0">
      <path d={camino(serie, i => 1 + (i / (serie.length - 1)) * 94, v => 26 - (v / max) * 24)} fill="none" stroke={AHORA} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

const rango = (t: { desde: string; hasta: string }) => `${diaCorto(t.desde)} – ${diaCorto(t.hasta)}`;

/** Día a día, este periodo y el anterior. Con ratón, dedo o flechas se lee cada día. */
export function LineaComparada({ titulo, periodo, serie, anterior, formato }: {
  titulo: string; periodo: PeriodoResumen; serie: readonly number[]; anterior: readonly number[]; formato: (n: number) => string;
}) {
  const [sel, setSel] = useState<number | null>(null);
  const idTabla = useId();
  // Se dibuja al ancho que hay: escalar un lienzo fijo dejaba los ejes ilegibles en el móvil.
  const lienzo = useRef<HTMLDivElement>(null);
  const [ancho, setAncho] = useState(ANCHO_INICIAL);
  useEffect(() => {
    if (!lienzo.current) return;
    const ro = new ResizeObserver(([e]) => { if (e.contentRect.width > 0) setAncho(Math.round(e.contentRect.width)); });
    ro.observe(lienzo.current);
    return () => ro.disconnect();
  }, []);
  const n = serie.length;
  const tope = topeDelEje(Math.max(...serie, ...anterior, 0));
  const x = (i: number) => IZQ + (n > 1 ? (i / (n - 1)) * (ancho - IZQ - DER) : 0);
  const y = (v: number) => ALTO - ABAJO - (v / tope) * (ALTO - ARRIBA - ABAJO);
  const marcas = [0, 1, 2, 3, 4].map(k => (tope / 4) * k);
  const fechas = n <= 7 ? [0, Math.floor((n - 1) / 2), n - 1] : [0, Math.round((n - 1) / 3), Math.round(((n - 1) * 2) / 3), n - 1];
  const mover = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * ancho;
    setSel(Math.max(0, Math.min(n - 1, Math.round(((px - IZQ) / (ancho - IZQ - DER)) * (n - 1)))));
  };
  const teclas = (e: KeyboardEvent) => {
    const paso = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (e.key === 'Escape') { setSel(null); return; }
    if (!paso) return;
    e.preventDefault();
    setSel(s => Math.max(0, Math.min(n - 1, (s ?? (paso > 0 ? -1 : n)) + paso)));
  };
  return (
    <figure className="min-w-0">
      <figcaption className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted-foreground">
        <span className="font-semibold text-foreground">{titulo}</span>
        <span className="inline-flex items-center gap-1.5"><Trazo color={AHORA} />{rango(periodo.actual)}</span>
        <span className="inline-flex items-center gap-1.5"><Trazo color={ANTES} aTrazos />{rango(periodo.anterior)}</span>
      </figcaption>
      <div ref={lienzo} className="relative">
        <svg
          height={ALTO}
          viewBox={`0 0 ${ancho} ${ALTO}`}
          role="group"
          aria-label={`${titulo}, día a día. Con las flechas se recorre.`}
          aria-describedby={idTabla}
          tabIndex={0}
          className="block w-full touch-pan-y rounded-md focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          onPointerMove={mover}
          onPointerDown={mover}
          onPointerLeave={() => setSel(null)}
          onKeyDown={teclas}
          onBlur={() => setSel(null)}
        >
          {marcas.map(m => (
            <g key={m}>
              <line x1={IZQ} x2={ancho - DER} y1={y(m)} y2={y(m)} stroke="var(--border)" strokeWidth={1} />
              <text x={IZQ - 8} y={y(m) + 4} textAnchor="end" fontSize={11} fill="var(--muted-foreground)">{formato(m)}</text>
            </g>
          ))}
          {fechas.map((i, k) => (
            <text key={i} x={x(i)} y={ALTO - 6} fontSize={11} fill="var(--muted-foreground)" textAnchor={k === 0 ? 'start' : k === fechas.length - 1 ? 'end' : 'middle'}>
              {diaCorto(masDias(periodo.actual.desde, i))}
            </text>
          ))}
          <path d={camino(anterior, x, y)} fill="none" stroke={ANTES} strokeWidth={2} strokeDasharray="4 5" strokeLinejoin="round" strokeLinecap="round" />
          <path d={camino(serie, x, y)} fill="none" stroke={AHORA} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {sel !== null && (
            <g>
              <line x1={x(sel)} x2={x(sel)} y1={ARRIBA} y2={ALTO - ABAJO} stroke="var(--muted-foreground)" strokeWidth={1} />
              <circle cx={x(sel)} cy={y(anterior[sel] ?? 0)} r={4} fill={ANTES} stroke="var(--card)" strokeWidth={2} />
              <circle cx={x(sel)} cy={y(serie[sel] ?? 0)} r={5} fill={AHORA} stroke="var(--card)" strokeWidth={2} />
            </g>
          )}
        </svg>
        {sel !== null && (
          <div
            role="status"
            className="pointer-events-none absolute top-0 z-10 whitespace-nowrap rounded-lg border border-border bg-card px-3 py-2 text-[12px] shadow-t-card"
            style={sel > n / 2 ? { right: `${100 - (x(sel) / ancho) * 100 + 2}%` } : { left: `${(x(sel) / ancho) * 100 + 2}%` }}
          >
            <p className="flex items-center gap-2 font-semibold tabular-nums text-foreground"><Trazo color={AHORA} />{diaCorto(masDias(periodo.actual.desde, sel))} · {formato(serie[sel] ?? 0)}</p>
            <p className="mt-0.5 flex items-center gap-2 tabular-nums text-muted-foreground"><Trazo color={ANTES} aTrazos />{diaCorto(masDias(periodo.anterior.desde, sel))} · {formato(anterior[sel] ?? 0)}</p>
          </div>
        )}
      </div>
      <p id={idTabla} className="sr-only">
        {rango(periodo.actual)}: {formato(serie.reduce((a, b) => a + b, 0))} en total. {rango(periodo.anterior)}: {formato(anterior.reduce((a, b) => a + b, 0))}.
      </p>
      <div className="sr-only">
        <table>
          <caption>{titulo}, día a día</caption>
          <thead><tr><th scope="col">Día</th><th scope="col">Este periodo</th><th scope="col">El anterior</th></tr></thead>
          <tbody>{serie.map((v, i) => <tr key={i}><th scope="row">{diaCorto(masDias(periodo.actual.desde, i))}</th><td>{formato(v)}</td><td>{formato(anterior[i] ?? 0)}</td></tr>)}</tbody>
        </table>
      </div>
    </figure>
  );
}

function Trazo({ color, aTrazos }: { color: string; aTrazos?: boolean }) {
  return (
    <svg aria-hidden width={16} height={4} className="shrink-0">
      <line x1={1} x2={15} y1={2} y2={2} stroke={color} strokeWidth={2} strokeLinecap="round" strokeDasharray={aTrazos ? '3 4' : undefined} />
    </svg>
  );
}

// Un orden de los colores del panel en el que ningún par vecino se confunde, tampoco
// con daltonismo (validado: ΔE ≥ 14,7 en claro y en oscuro). No se reordenan.
const COLORES = ['var(--cat-4)', 'var(--cat-9)', 'var(--cat-6)', 'var(--cat-1)', 'var(--cat-5)'];
const GRIS = 'color-mix(in srgb, var(--muted-foreground) 45%, var(--card))';
const GRIS_SUAVE = 'color-mix(in srgb, var(--muted-foreground) 22%, var(--card))';

export interface Parte { nombre: string; valor: number; color: string }

/** Las cinco primeras con su color, el resto junto en «Otros» y lo que llegó sin etiqueta, en gris al final. */
export function partesPorOrigen(origenes: readonly OrigenReservas[]): Parte[] {
  const conNombre = origenes.filter(o => o.tipo !== 'sin-etiqueta');
  const partes = conNombre.slice(0, COLORES.length).map((o, i) => ({ nombre: o.nombre, valor: o.reservas, color: COLORES[i] }));
  const suma = (xs: readonly OrigenReservas[]) => xs.reduce((a, o) => a + o.reservas, 0);
  const otros = suma(conNombre.slice(COLORES.length));
  const sin = suma(origenes.filter(o => o.tipo === 'sin-etiqueta'));
  if (otros > 0) partes.push({ nombre: 'Otros', valor: otros, color: GRIS });
  if (sin > 0) partes.push({ nombre: 'Sin etiqueta', valor: sin, color: GRIS_SUAVE });
  return partes;
}

export function BarraPorPartes({ partes }: { partes: readonly Parte[] }) {
  const total = partes.reduce((a, p) => a + p.valor, 0);
  if (total === 0) return null;
  const pct = (v: number) => Math.round((v / total) * 100);
  return (
    <div>
      <div aria-hidden className="flex h-8 gap-0.5 overflow-hidden rounded-lg">
        {partes.map((p, i) => (
          <span key={`${p.nombre}-${i}`} title={`${p.nombre}: ${p.valor.toLocaleString('es-ES')} (${pct(p.valor)} %)`} className="min-w-1 transition-opacity hover:opacity-80" style={{ flexGrow: p.valor, flexBasis: 0, backgroundColor: p.color }} />
        ))}
      </div>
      <ul className="mt-4 grid gap-x-6 gap-y-2 sm:grid-cols-2">
        {partes.map((p, i) => (
          <li key={`${p.nombre}-${i}`} className="flex min-w-0 items-center gap-2 text-[13px]">
            <span aria-hidden className="size-2.5 shrink-0 rounded-[3px]" style={{ backgroundColor: p.color }} />
            <span className="min-w-0 flex-1 truncate text-foreground" title={p.nombre}>{p.nombre}</span>
            <span className="tabular-nums font-semibold text-foreground">{p.valor.toLocaleString('es-ES')}</span>
            <span className="w-10 text-right tabular-nums text-muted-foreground">{pct(p.valor)} %</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
