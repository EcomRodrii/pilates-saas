// Reglas de «Amigas», sin Supabase ni navegador: las usan el servidor y la app,
// y se prueban con `node --test`.

import { TZ_ESTUDIO } from '../utils.ts';

/** Con la app abierta se avisa al servidor cada 4 min; pasado este margen ya no cuenta como conectada. */
export const EN_LINEA_MS = 5 * 60 * 1000;
export const LATIDO_MS = 4 * 60 * 1000;

const dia = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ_ESTUDIO }).format(d);
const hora = (d: Date) => new Intl.DateTimeFormat('es-ES', { timeZone: TZ_ESTUDIO, hour: '2-digit', minute: '2-digit' }).format(d);

export interface Conexion { enLinea: boolean; texto: string }

/** `null` = no hay nada que enseñar: la oculta o nunca ha entrado. */
export function conexionDe(p: { vistoEn: string | null; oculta: boolean } | null, ahora: Date): Conexion | null {
  if (!p || p.oculta || !p.vistoEn) return null;
  const visto = new Date(p.vistoEn);
  if (!Number.isFinite(visto.getTime())) return null;
  if (ahora.getTime() - visto.getTime() < EN_LINEA_MS) return { enLinea: true, texto: 'En línea' };
  if (dia(visto) === dia(ahora)) return { enLinea: false, texto: `Última vez hoy a las ${hora(visto)}` };
  if (dia(visto) === dia(new Date(ahora.getTime() - 24 * 60 * 60 * 1000))) return { enLinea: false, texto: `Última vez ayer a las ${hora(visto)}` };
  const fecha = new Intl.DateTimeFormat('es-ES', { timeZone: TZ_ESTUDIO, day: 'numeric', month: 'short' }).format(visto);
  return { enLinea: false, texto: `Última vez el ${fecha}` };
}

/**
 * Cómo sale otra alumna en «quién va». Ser amiga no basta: manda su interruptor.
 * Con un bloqueo de por medio no sale con nombre en ningún sentido.
 */
export function nombreEnClase(p: {
  nombre: string; apellidos: string | null;
  amiga: boolean; bloqueada: boolean;
  amigasVenMisClases: boolean; visibleEnClase: boolean;
}): { nombre: string; amiga: boolean } | null {
  if (p.bloqueada) return null;
  if (p.amiga && p.amigasVenMisClases) return { nombre: `${p.nombre} ${p.apellidos ?? ''}`.trim(), amiga: true };
  if (p.visibleEnClase) return { nombre: p.nombre.trim(), amiga: p.amiga };
  return null;
}
