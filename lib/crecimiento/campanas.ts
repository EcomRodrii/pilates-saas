// Crecimiento F2 — Campañas como enlaces y QR medidos.
//
// Una campaña es un nombre, un canal y una etiqueta `camp-…` que va en el
// enlace a la página de reservas (`?ref=camp-…`) y en su QR. No envía nada: sus
// resultados son los de la F1 filtrados por esa etiqueta —
// `embudo_widget_por_origen` (visitas y reservas) y `clientas_nuevas_por_origen`
// (altas y lo que hicieron en sus primeros 30 días)—, así que las dos pantallas
// cuentan igual.
//
// Puro: se prueba con `node --test` (imports relativos con `.ts`).

import { normalizarOrigen } from '../reservar/origen-llegada.ts';
import { embudoPorWidget, type FilaEmbudoOrigen } from '../widgets/embudo.ts';

export const CANALES = [
  { id: 'instagram', nombre: 'Instagram' },
  { id: 'facebook', nombre: 'Facebook' },
  { id: 'tiktok', nombre: 'TikTok' },
  { id: 'google', nombre: 'Google' },
  { id: 'email', nombre: 'Correo' },
  { id: 'whatsapp', nombre: 'WhatsApp' },
  { id: 'flyer', nombre: 'Flyer o cartel' },
  { id: 'evento', nombre: 'Evento' },
  { id: 'colaboracion', nombre: 'Colaboración' },
  { id: 'otro', nombre: 'Otro' },
] as const;

export type CanalCampana = (typeof CANALES)[number]['id'];

/**
 * La campaña con la que se mide Autopilot (Crecimiento F3): los correos que
 * manda el motor llevan un botón a la página de reservas con esta etiqueta.
 * Se crea al encender Autopilot (`dbAsegurarCampanaAutopilot`).
 */
export const CAMPANA_AUTOPILOT = { nombre: 'Autopilot', canal: 'email', etiqueta: 'camp-autopilot' } as const satisfies {
  nombre: string; canal: CanalCampana; etiqueta: string;
};

export function nombreDeCanal(canal: string): string {
  return CANALES.find(c => c.id === canal)?.nombre ?? 'Otro';
}

export interface CampanaEnlace {
  id: string;
  nombre: string;
  canal: CanalCampana;
  etiqueta: string;
  /** `YYYY-MM-DD` o `null` (sin fecha de inicio: activa desde que se crea). */
  inicio: string | null;
  fin: string | null;
  gasto: number | null;
  creadoEn: string;
}

// ── Etiqueta ────────────────────────────────────────────────────────────────

export const PREFIJO_CAMPANA = 'camp-';
// 40 (MAX_ORIGEN) menos el prefijo: la etiqueta entra entera en la medición.
const MAX_CUERPO = 35;

/**
 * `camp-<nombre en minúsculas, sin acentos, con guiones>`, única en el estudio
 * (`-2`, `-3`… si ya existe). Mismo alfabeto que el CHECK de la tabla y que deja
 * `normalizarOrigen`, para que lo medido sea exactamente lo guardado.
 */
export function etiquetaDeCampana(nombre: string, ocupadas: ReadonlySet<string>): string {
  const cuerpo = nombre
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_CUERPO)
    .replace(/-+$/, '') || 'campana';
  let etiqueta = PREFIJO_CAMPANA + cuerpo;
  for (let n = 2; ocupadas.has(etiqueta); n++) {
    const sufijo = `-${n}`;
    etiqueta = PREFIJO_CAMPANA + cuerpo.slice(0, MAX_CUERPO - sufijo.length).replace(/-+$/, '') + sufijo;
  }
  return etiqueta;
}

/** El enlace a la página de reservas con la etiqueta de la campaña. */
export function enlaceDeCampana(origen: string, rutaReservas: string, etiqueta: string): string {
  return `${origen}${rutaReservas}?ref=${encodeURIComponent(etiqueta)}`;
}

// ── Estado ──────────────────────────────────────────────────────────────────

export type EstadoCampana = 'programada' | 'activa' | 'finalizada';

export function estadoDeCampana(c: Pick<CampanaEnlace, 'inicio' | 'fin'>, hoy: string): EstadoCampana {
  if (c.inicio && hoy < c.inicio) return 'programada';
  if (c.fin && hoy > c.fin) return 'finalizada';
  return 'activa';
}

const ORDEN_ESTADO: Record<EstadoCampana, number> = { activa: 0, programada: 1, finalizada: 2 };

/** Activas arriba, luego programadas y finalizadas; dentro, la más reciente primero. */
export function ordenarCampanas<T extends CampanaEnlace>(campanas: readonly T[], hoy: string): T[] {
  return [...campanas].sort((a, b) =>
    ORDEN_ESTADO[estadoDeCampana(a, hoy)] - ORDEN_ESTADO[estadoDeCampana(b, hoy)] || b.creadoEn.localeCompare(a.creadoEn));
}

// ── Formulario ──────────────────────────────────────────────────────────────

export interface EntradaCampana {
  nombre: string;
  canal: string;
  inicio: string;
  fin: string;
  /** Tal cual se escribe: «120», «12,50», o vacío. */
  gasto: string;
}

export type DatosCampana = Pick<CampanaEnlace, 'nombre' | 'canal' | 'inicio' | 'fin' | 'gasto'>;

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export function validarCampana(e: EntradaCampana): { ok: true; datos: DatosCampana } | { ok: false; error: string } {
  const nombre = e.nombre.trim().replace(/\s+/g, ' ');
  if (!nombre) return { ok: false, error: 'Ponle un nombre a la campaña.' };
  if (nombre.length > 80) return { ok: false, error: 'El nombre puede tener hasta 80 caracteres.' };
  // El nombre acaba en el enlace público: nada de correos ni teléfonos.
  if (normalizarOrigen(nombre) === null || nombre.replace(/\D/g, '').length >= 9) {
    return { ok: false, error: 'Usa un nombre de campaña, no un correo ni un teléfono.' };
  }
  const canal = CANALES.find(c => c.id === e.canal)?.id;
  if (!canal) return { ok: false, error: 'Elige un canal.' };
  const inicio = e.inicio.trim() || null;
  const fin = e.fin.trim() || null;
  if ((inicio && !FECHA.test(inicio)) || (fin && !FECHA.test(fin))) return { ok: false, error: 'Revisa las fechas.' };
  if (inicio && fin && fin < inicio) return { ok: false, error: 'La fecha de fin no puede ser anterior a la de inicio.' };
  let gasto: number | null = null;
  const textoGasto = e.gasto.trim().replace(/\s|€/g, '');
  if (textoGasto) {
    const normal = textoGasto.includes(',') ? textoGasto.replace(/\./g, '').replace(',', '.') : textoGasto;
    if (!/^\d+(\.\d{1,2})?$/.test(normal)) return { ok: false, error: 'Escribe el gasto en euros, por ejemplo 120 o 49,90.' };
    gasto = Number(normal);
    if (gasto > 99_999_999.99) return { ok: false, error: 'Revisa el gasto.' };
  }
  return { ok: true, datos: { nombre, canal, inicio, fin, gasto } };
}

// ── Resultados ──────────────────────────────────────────────────────────────

/** Lo que devuelve `dbClientasNuevasPorOrigen` (sin importar el cliente de datos aquí). */
export interface FilaClientasNuevas {
  origen: string | null;
  altas: number;
  conReserva: number;
  conCompra: number | null;
  ingresos30Dias: number | null;
}

export interface ResultadoCampana {
  /** `null` = no se pudo leer (no «cero»). */
  visitas: number | null;
  reservas: number | null;
  altas: number | null;
  altasQueReservaron: number | null;
  /** `null` también para quien no ve finanzas: la base no se los da. */
  altasQueCompraron: number | null;
  ingresos30Dias: number | null;
  /** Gasto / clientas nuevas; `null` sin gasto o sin altas. */
  costePorAlta: number | null;
}

/** Desde cuándo pedir los datos: el día (UTC) en que se creó la más antigua. Antes, su etiqueta no existía. */
export function desdeDeCampanas(campanas: readonly Pick<CampanaEnlace, 'creadoEn'>[]): string | null {
  let min: string | null = null;
  for (const c of campanas) {
    const dia = c.creadoEn.slice(0, 10);
    if (min === null || dia < min) min = dia;
  }
  return min;
}

export function resultadosDeCampanas(
  campanas: readonly CampanaEnlace[],
  embudo: readonly FilaEmbudoOrigen[] | null,
  nuevas: readonly FilaClientasNuevas[] | null,
): Map<string, ResultadoCampana> {
  const porEtiqueta = new Map(embudo ? embudoPorWidget(embudo).map(w => [w.etiqueta, w] as const) : []);
  const nuevasPorOrigen = new Map(nuevas ? nuevas.map(f => [f.origen, f] as const) : []);
  const out = new Map<string, ResultadoCampana>();
  for (const c of campanas) {
    const w = porEtiqueta.get(c.etiqueta);
    const f = nuevasPorOrigen.get(c.etiqueta);
    const altas = nuevas ? (f?.altas ?? 0) : null;
    out.set(c.etiqueta, {
      visitas: embudo ? (w?.visitas ?? 0) : null,
      reservas: embudo ? (w?.reservasCompletadas ?? 0) : null,
      altas,
      altasQueReservaron: nuevas ? (f?.conReserva ?? 0) : null,
      // Sin fila, nadie compró: cero, salvo que la base oculte el dinero (entonces
      // cualquier otra fila lo trae a null y no se inventa nada).
      altasQueCompraron: nuevas ? (f ? f.conCompra : ocultaDinero(nuevas) ? null : 0) : null,
      ingresos30Dias: nuevas ? (f ? f.ingresos30Dias : ocultaDinero(nuevas) ? null : 0) : null,
      costePorAlta: c.gasto !== null && altas !== null && altas > 0 ? Math.round((c.gasto / altas) * 100) / 100 : null,
    });
  }
  return out;
}

/**
 * Si alguna fila llega sin dinero, a quien mira no se le enseña dinero. Sin
 * ninguna fila no se sabe: lo decide quien pinta (por su rol), no estos datos.
 */
function ocultaDinero(nuevas: readonly FilaClientasNuevas[]): boolean {
  return nuevas.some(f => f.conCompra === null || f.ingresos30Dias === null);
}
