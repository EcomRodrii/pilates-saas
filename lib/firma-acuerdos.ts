// ───────────────────────────────────────────────────────────
// Firma de acuerdos al reservar, activable por estudio (15-dic-2026). Reglas PURAS: se prueban con
// `node --test`. El servidor (lib/db/firma-acuerdos-admin.ts) las aplica; la pantalla solo las refleja.
//
//  · «cada_vez»: hace falta una firma de ESTA clase (sesión) con el texto vigente.
//  · «una_vez»: basta una firma con el texto vigente; si el estudio cambia el texto, firma otra vez.
//  · Apagado o sin texto: nunca se pide.
// ───────────────────────────────────────────────────────────

export const CODIGO_FALTA_FIRMA = 'falta-firma';
export const MODOS_FIRMA = ['cada_vez', 'una_vez'] as const;
export type ModoFirma = (typeof MODOS_FIRMA)[number];
export const TEXTO_FIRMA_MAX = 20_000;

export function esModoFirma(v: unknown): v is ModoFirma {
  return typeof v === 'string' && (MODOS_FIRMA as readonly string[]).includes(v);
}

/** Un trazo es una lista de puntos [x, y] en una cuadrícula 0..1000 (independiente del tamaño de pantalla). */
export type Trazo = [number, number][][];

const ESCALA = 1000;
const MAX_TRAZOS = 20;
const MAX_PUNTOS_TRAZO = 800;
const MAX_PUNTOS = 3000;
/** Una firma que se ve: ocupa algo de ancho y recorrido (un punto o una raya mínima no cuenta). */
const ANCHO_MIN = 60;
const RECORRIDO_MIN = 150;

export type ResultadoTrazo = { ok: true; trazo: Trazo } | { ok: false; error: string };

/** Valida y normaliza lo que manda el navegador: tipos, límites y que haya firma de verdad. */
export function validarTrazo(entrada: unknown): ResultadoTrazo {
  const malo = (error: string): ResultadoTrazo => ({ ok: false, error });
  if (!Array.isArray(entrada) || entrada.length === 0) return malo('Firma con el dedo antes de continuar.');
  if (entrada.length > MAX_TRAZOS) return malo('La firma tiene demasiados trazos.');
  const trazo: Trazo = [];
  let puntos = 0;
  let minX = Infinity, maxX = -Infinity, recorrido = 0;
  for (const t of entrada) {
    if (!Array.isArray(t) || t.length === 0 || t.length > MAX_PUNTOS_TRAZO) return malo('La firma no es válida.');
    const limpio: [number, number][] = [];
    for (const p of t) {
      if (!Array.isArray(p) || p.length !== 2) return malo('La firma no es válida.');
      const [x, y] = p as [unknown, unknown];
      if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return malo('La firma no es válida.');
      if (x < 0 || x > ESCALA || y < 0 || y > ESCALA) return malo('La firma no es válida.');
      const px = Math.round(x), py = Math.round(y);
      const ant = limpio[limpio.length - 1];
      if (ant) recorrido += Math.hypot(px - ant[0], py - ant[1]);
      limpio.push([px, py]);
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
    }
    puntos += limpio.length;
    if (puntos > MAX_PUNTOS) return malo('La firma es demasiado larga.');
    trazo.push(limpio);
  }
  if (maxX - minX < ANCHO_MIN || recorrido < RECORRIDO_MIN) return malo('Firma con el dedo antes de continuar.');
  return { ok: true, trazo };
}

export interface FirmaPrevia { texto_hash: string; sesion_id: string | null }

export interface EntradaNecesitaFirma {
  activa: boolean;
  modo: ModoFirma;
  /** Hash del texto vigente; `null` si el estudio no tiene texto. */
  hash: string | null;
  firmas: FirmaPrevia[];
  /** La clase que quiere reservar (solo importa en «cada_vez»). */
  sesionId: string | null;
}

/** ¿Tiene que firmar ahora para poder reservar? */
export function necesitaFirma(e: EntradaNecesitaFirma): boolean {
  if (!e.activa || !e.hash) return false;
  const delTexto = e.firmas.filter((f) => f.texto_hash === e.hash);
  if (e.modo === 'una_vez') return delTexto.length === 0;
  // «cada_vez» sin saber la clase no se puede comprobar: se pide (la puerta cierra, no abre).
  if (!e.sesionId) return true;
  return !delTexto.some((f) => f.sesion_id === e.sesionId);
}
