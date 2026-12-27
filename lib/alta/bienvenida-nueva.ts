// ─────────────────────────────────────────────────────────────────────────────
// Lo que queda alrededor del alta: a quién se considera nacido de ella
// (`altas_estudio.version`), la entrada a «Tu primera clase» y de qué programa
// viene un estudio (lo usan Migración e /interno). El alta en sí está en
// `app/crear-estudio` y `components/alta/bienvenida`; sus textos, en
// `lib/alta/bienvenida.ts`. La primera clase se crea en el panel, no en el alta
// (fundador, 21-oct-2026).
//
// Puro, sin `@/`.
// ─────────────────────────────────────────────────────────────────────────────

import { OTRO_SOFTWARE, SIN_SOFTWARE } from '../onboarding/asistente-rapido.ts';

/** «Tu primera clase», sobre el Calendario: la abren la tarea «Crea tu primera clase» y el correo «Tu cuenta está activa». */
export const ENTRADA_PRIMERA_CLASE = '/calendario?primera=1';

// ── Quién la ve ──────────────────────────────────────────────────────────────

/** `altas_estudio.version` de quien se registró con el alta nueva (la de prueba incluida). */
export const VERSIONES_ALTA_NUEVA = ['v2', 'v2_prueba'] as const;

/**
 * ¿Nació este estudio del alta nueva? Entonces lleva la puesta en marcha nueva
 * aunque `ALTA_NUEVA` esté apagado. Una sede de cadena NO: la crea
 * `/api/cadena/sedes` después, desde el panel de quien ya pasó por su alta.
 */
export function nacioConAltaNueva(version: string | null | undefined, cadenaId: string | null | undefined): boolean {
  return !cadenaId && !!version && (VERSIONES_ALTA_NUEVA as readonly string[]).includes(version);
}

// ── De qué programa viene ───────────────────────────────────────────────────

export type Origen = 'programa' | 'hoja' | 'papel' | 'cero';

/**
 * Los programas que se le ofrecen. `valor` es lo que se guarda en
 * `onb_software_anterior`, con la misma grafía que el asistente de siempre
 * (`OPCIONES_SOFTWARE`): /interno los cuenta juntos.
 */
export const PROGRAMAS: readonly { valor: string; etiqueta: string }[] = [
  { valor: 'Momence', etiqueta: 'Momence' },
  { valor: 'TIMP', etiqueta: 'TIMP' },
  { valor: 'Eversports', etiqueta: 'Eversports' },
  { valor: 'Bsport', etiqueta: 'bsport' },
  { valor: 'Mindbody', etiqueta: 'Mindbody' },
  { valor: 'Glofox', etiqueta: 'Glofox' },
  { valor: OTRO_SOFTWARE, etiqueta: 'Otro' },
];

/**
 * Los únicos que se dicen RECONOCIDOS: los que tienen un export con sus
 * columnas reales que el clasificador de la Migración Mágica lee solo, sin IA
 * (ejemplos de Momence y Eversports en lib/migracion/ejemplos.ts, Mindbody en
 * mindbody-saldos.test.ts; lo comprueba tu-estudio.test.ts). TIMP solo tiene un
 * ejemplo «con las convenciones del sector» (no publica sus cabeceras), y bsport
 * y Glofox ninguno: decir que se reconocen sería prometer.
 */
export const PROGRAMAS_RECONOCIDOS = ['Momence', 'Eversports', 'Mindbody'] as const;

export const PAPEL = 'Papel o libreta';
export const HOJA = 'Excel o Google Sheets';

/**
 * Al revés, para volver al paso con lo contestado (aquí o en la bienvenida de
 * siempre: «Bonsai» o «Lorari» no están en esta lista y salen como «Otro»).
 */
export function origenDeSoftware(valor: string | null | undefined): { origen: Origen; programa: string } | null {
  const v = (valor ?? '').trim();
  if (!v) return null;
  if (v === SIN_SOFTWARE) return { origen: 'cero', programa: PROGRAMAS[0].valor };
  if (v === HOJA) return { origen: 'hoja', programa: PROGRAMAS[0].valor };
  if (v === PAPEL) return { origen: 'papel', programa: PROGRAMAS[0].valor };
  const p = PROGRAMAS.find(x => x.valor.toLowerCase() === v.toLowerCase());
  return { origen: 'programa', programa: p?.valor ?? OTRO_SOFTWARE };
}

/** Las tres formas de traer datos que ya existen. */
export type Via = 'programa' | 'magia' | 'plantilla';

const VIA_DE_ORIGEN: Readonly<Record<Exclude<Origen, 'cero'>, Via>> = { programa: 'programa', hoja: 'magia', papel: 'plantilla' };

/** La que le toca por lo que contestó, o `null` si aún no ha contestado o empieza de cero. */
export function viaRecomendada(origen: Origen | null): Via | null {
  return origen && origen !== 'cero' ? VIA_DE_ORIGEN[origen] : null;
}
