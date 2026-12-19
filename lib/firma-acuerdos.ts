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

export interface FirmaPrevia {
  texto_hash: string;
  sesion_id: string | null;
  /** Qué plantilla firmó. `null`/ausente = el texto único histórico del estudio (`studios.firma_acuerdos_*`). */
  plantilla_id?: string | null;
}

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

// ───────────────────────────────────────────────────────────
// Plantillas de acuerdos (fase 1, dic-2026). Un estudio puede tener VARIOS documentos: el texto único de
// siempre («Acuerdos del estudio», `id: null`, para todas las clases) y plantillas extra, cada una con su
// ámbito (todas las clases o tipos de clase concretos), obligatoria u opcional, y su modo.
//
//  · Solo las OBLIGATORIAS y ACTIVAS bloquean; una opcional nunca impide reservar.
//  · Una firma vale para su plantilla y su versión exacta (hash): si el texto cambia, esa plantilla se vuelve
//    a pedir y lo firmado con la versión anterior sigue guardado.
//  · Ámbito de tipos concretos y clase desconocida (p. ej. comprar un bono, sin clase): NO aplica. Reservar
//    siempre llega con clase; lo que no se puede saber no se bloquea por un documento de un servicio.
// ───────────────────────────────────────────────────────────

export interface PlantillaFirma {
  /** `null` = el texto único histórico del estudio. */
  id: string | null;
  nombre: string;
  texto: string;
  hash: string;
  modo: ModoFirma;
  obligatoria: boolean;
  /** `null` = todas las clases. */
  tiposClase: string[] | null;
}

export const NOMBRE_ACUERDOS_ESTUDIO = 'Acuerdos del estudio';

/** ¿Este documento se aplica a esta clase? */
export function plantillaAplica(p: PlantillaFirma, tipoClaseId: string | null): boolean {
  if (p.tiposClase === null) return true;
  return tipoClaseId !== null && p.tiposClase.includes(tipoClaseId);
}

/** Las firmas que cuentan para ESTA plantilla (la histórica es la que no lleva plantilla). */
function firmasDe(p: PlantillaFirma, firmas: FirmaPrevia[]): FirmaPrevia[] {
  return firmas.filter((f) => (f.plantilla_id ?? null) === p.id);
}

/** Los documentos que la alumna tiene que firmar ahora, en orden, para reservar esta clase. */
export function plantillasPendientes(e: {
  plantillas: PlantillaFirma[]; firmas: FirmaPrevia[]; sesionId: string | null; tipoClaseId: string | null;
}): PlantillaFirma[] {
  return e.plantillas.filter((p) =>
    p.obligatoria && plantillaAplica(p, e.tipoClaseId) && necesitaFirma({
      activa: true, modo: p.modo, hash: p.hash, firmas: firmasDe(p, e.firmas), sesionId: e.sesionId,
    }));
}

/**
 * Para reservar varias clases con un gesto: ¿alguno de los documentos YA FILTRADOS por la clase (`aplicables`)
 * pide firma en cada reserva? No se vuelve a filtrar por ámbito: hacerlo con otra clase desconocida los descartaba.
 */
export function pideFirmaEnCadaReserva(aplicables: PlantillaFirma[]): boolean {
  return aplicables.some((p) => p.obligatoria && p.modo === 'cada_vez');
}

// ───────────────────────────────────────────────────────────
// Estado de UN documento para UNA clienta, para la ficha del panel (fase 3). No decide si puede reservar (eso
// es `plantillasPendientes`, que depende de la clase): cuenta lo que consta en su ficha.
//
//  · «firmado»: tiene firma del texto vigente (en «cada reserva», alguna firma del texto vigente).
//  · «texto_nuevo»: firmó una versión anterior y el estudio ha cambiado el texto.
//  · «pendiente» / «opcional»: no ha firmado nada de este documento.
// ───────────────────────────────────────────────────────────

export type EstadoDocumentoSocia = 'firmado' | 'texto_nuevo' | 'pendiente' | 'opcional';

export interface FirmaConstancia extends FirmaPrevia { firmado_en: string }

export function estadoDocumentoSocia(
  p: PlantillaFirma, firmas: FirmaConstancia[],
): { estado: EstadoDocumentoSocia; firmadoEn: string | null } {
  const suyas = firmas.filter((f) => (f.plantilla_id ?? null) === p.id)
    .sort((a, b) => b.firmado_en.localeCompare(a.firmado_en));
  const vigente = suyas.find((f) => f.texto_hash === p.hash);
  if (vigente) return { estado: 'firmado', firmadoEn: vigente.firmado_en };
  if (suyas.length > 0) return { estado: 'texto_nuevo', firmadoEn: suyas[0].firmado_en };
  return { estado: p.obligatoria ? 'pendiente' : 'opcional', firmadoEn: null };
}
