// ─────────────────────────────────────────────────────────────────────────────
// «Tu estudio» del alta: quién eres y dónde está. De lo que se escribe a lo que
// se guarda, sin red, para probarlo con `node --test`.
//
//   · tu nombre → `auth.users.user_metadata.nombre` (el que ya leen el saludo
//     del Resumen y Mi perfil);
//   · dirección, código postal y ciudad → `studios` (la página de reservas pinta
//     «ciudad · dirección», app/reservar/[slug]/page.tsx). Es opcional.
//
// La provincia NO se guarda: sale del código postal cuando hace falta
// (lib/geo/provincias.ts). El horario y las sedes ya no se preguntan en el alta
// (27-dic-2026): están en Configuración y en Suscripción, y lo de aquí abajo
// sirve para leerlos.
//
// Puro, sin `@/`.
// ─────────────────────────────────────────────────────────────────────────────

import type { DiaHorario } from '../types.ts';
import { PLAN_INFO } from '../billing/entitlements.ts';
import { provinciaDeCp } from '../geo/provincias.ts';

// ── «¿Tienes varias sedes?» ──────────────────────────────────────────────────

/** 5 = «5 o más». */
export const TOTALES_SEDES = [2, 3, 4, 5] as const;
export type TotalSedes = (typeof TOTALES_SEDES)[number];
export type Sedes = { tipo: 'una' } | { tipo: 'varias'; total: TotalSedes };

/** El plan de varias sedes: su precio sale SIEMPRE del catálogo, nunca escrito a mano. */
export const PRECIO_CADENA_MES = PLAN_INFO.CADENA.precioMes;

/**
 * Al revés, para volver a la pantalla con lo que ya contestó. Entiende también
 * las respuestas del asistente de siempre («2-3 estudios», «Más de 10»): una
 * cuenta que lo contestó allí no tiene que volver a hacerlo. Sin respuesta,
 * `null` (la pantalla enseña «Solo esta», lo más habitual).
 */
export function sedesDeOnbCentros(valor: string | null | undefined): Sedes | null {
  const v = (valor ?? '').trim();
  if (!v) return null;
  if (/^más de/i.test(v)) return { tipo: 'varias', total: 5 };
  const n = Number(/^(\d+)/.exec(v)?.[1]);
  if (!Number.isFinite(n) || n <= 1) return { tipo: 'una' };
  return { tipo: 'varias', total: (Math.min(n, 5) as TotalSedes) };
}

/** «2», «3»… o «4 o más»: cuántas quedan por abrir además de la de hoy. */
export function otrasSedes(total: TotalSedes): string {
  return total >= 5 ? '4 o más' : String(total - 1);
}

// ── «Dónde está» ─────────────────────────────────────────────────────────────

export interface DatosDonde {
  nombre: string;
  direccion: string;
  codigoPostal: string;
  ciudad: string;
}

export type ErroresDonde = Partial<Record<keyof DatosDonde, string>>;

/**
 * Lo que falta o no vale, campo a campo, con el mensaje que se enseña debajo. Vacío = se puede guardar.
 *
 * Solo hace falta el nombre: la dirección se puede dejar para luego (decisión del fundador, 26-dic-2026).
 * Un código postal a medias o que no existe sigue sin valer.
 */
export function erroresDonde(d: DatosDonde): ErroresDonde {
  const e: ErroresDonde = {};
  if (!d.nombre.trim()) e.nombre = 'Escribe tu nombre: es para saludarte y para tu perfil.';
  const cp = d.codigoPostal.replace(/\s/g, '');
  if (cp && !/^\d{5}$/.test(cp)) e.codigoPostal = 'El código postal tiene 5 cifras. Si no, déjalo vacío.';
  else if (cp && !provinciaDeCp(cp)) e.codigoPostal = 'Ese código postal no es de ninguna provincia. Revísalo o déjalo vacío.';
  return e;
}

/** Lo que se manda: sin espacios de más y con el código postal sin huecos. */
export function limpiarDonde(d: DatosDonde): DatosDonde {
  const una = (t: string, max: number) => t.replace(/\s+/g, ' ').trim().slice(0, max);
  return {
    nombre: una(d.nombre, 80),
    direccion: una(d.direccion, 200),
    codigoPostal: d.codigoPostal.replace(/\s/g, '').slice(0, 5),
    ciudad: una(d.ciudad, 100),
  };
}

/** «HH:MM:SS» o «HH:MM» → «HH:MM». */
export function aHoraCorta(h: string | null | undefined): string {
  const m = /^(\d{2}):(\d{2})/.exec(h ?? '');
  return m ? `${m[1]}:${m[2]}` : '';
}

/** Lunes primero, como se lee una semana; `diaSemana` es el de `studio_horario` (0 = domingo … 6 = sábado). */
export const DIAS_ALTA = [
  { letra: 'L', nombre: 'Lunes', corto: 'LUN', diaSemana: 1 },
  { letra: 'M', nombre: 'Martes', corto: 'MAR', diaSemana: 2 },
  { letra: 'X', nombre: 'Miércoles', corto: 'MIÉ', diaSemana: 3 },
  { letra: 'J', nombre: 'Jueves', corto: 'JUE', diaSemana: 4 },
  { letra: 'V', nombre: 'Viernes', corto: 'VIE', diaSemana: 5 },
  { letra: 'S', nombre: 'Sábado', corto: 'SÁB', diaSemana: 6 },
  { letra: 'D', nombre: 'Domingo', corto: 'DOM', diaSemana: 0 },
] as const;

/** Sin nada guardado: de lunes a sábado. */
const DIAS_POR_DEFECTO: readonly boolean[] = [true, true, true, true, true, true, false];

/**
 * Los días que abre (lunes primero) según su horario por día. Un estudio recién
 * creado no tiene filas en `studio_horario` (no hay trigger: las crea el primer
 * guardado), y entonces se proponen los de serie.
 */
export function diasDe(horarioSemana: readonly DiaHorario[] | null | undefined): boolean[] {
  if (!horarioSemana || horarioSemana.length !== 7) return [...DIAS_POR_DEFECTO];
  return DIAS_ALTA.map(d => horarioSemana.find(f => f.diaSemana === d.diaSemana)?.abierto ?? false);
}

/** ¿Ha guardado ya su horario por día alguna vez? (Si no, las horas de `studios` son las de serie, no una elección.) */
export function horarioGuardado(horarioSemana: readonly DiaHorario[] | null | undefined): boolean {
  return !!horarioSemana && horarioSemana.length === 7;
}

// ── El embudo ────────────────────────────────────────────────────────────────

/**
 * ¿Terminó el alta de verdad? Lo mira el SERVIDOR antes de apuntar
 * `config_completada` en el embudo (app/api/alta/paso): se mide lo que hay en la
 * base de datos, no lo que dice la pantalla. Hasta el 27-dic-2026 eran las siete
 * filas del horario por día; el alta ya no lo pregunta, así que ahora es el sello
 * que se pone al entrar al panel (`studios.bienvenida_vista_en`).
 */
export function tuEstudioGuardado(f: { bienvenidaVistaEn: string | null | undefined }): boolean {
  return !!f.bienvenidaVistaEn;
}
