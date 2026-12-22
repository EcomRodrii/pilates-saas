// ───────────────────────────────────────────────────────────
// Los eventos de adopción — lista CERRADA y su lectura, pura (sin red ni Supabase).
//
// La misma regla que `lib/alta/embudo.ts`: el NAVEGADOR solo puede pedir apuntar lo que únicamente él ve (una
// ayuda enseñada, una recomendación descartada, una pantalla visitada). Que algo se usó o se configuró lo mide el
// servidor con los datos reales: si el navegador pudiera escribir «uso», mediríamos lo que dice la pantalla.
// Lista = la del CHECK de supabase/migrations/20261214184834_activacion_adopcion.sql (la cruza eventos.test.ts).
// ───────────────────────────────────────────────────────────

export const TIPOS_EVENTO = [
  'visita', 'configuracion', 'uso', 'abandono', 'recomendacion_mostrada', 'recomendacion_descartada',
  'recomendacion_aplazada', 'recomendacion_usada', 'ayuda_vista', 'ayuda_cerrada',
] as const;
export type TipoEvento = (typeof TIPOS_EVENTO)[number];

/** Lo único que el navegador puede apuntar. `configuracion`, `uso` y `recomendacion_usada` los mide el servidor. */
export const TIPOS_DEL_NAVEGADOR = [
  'visita', 'abandono', 'recomendacion_mostrada', 'recomendacion_descartada', 'recomendacion_aplazada', 'ayuda_vista', 'ayuda_cerrada',
] as const satisfies readonly TipoEvento[];

export const ESTADOS_APRENDIZAJE = ['vista', 'cerrada', 'descartada', 'aplazada', 'hecha'] as const;
export type EstadoAprendizaje = (typeof ESTADOS_APRENDIZAJE)[number];

/** El mismo formato que el CHECK de `clave`. */
export const FORMATO_CLAVE = /^[a-z0-9][a-z0-9_.:-]{0,59}$/;
export const MAX_DIAS_APLAZAR = 30;
export const DIAS_APLAZAR_DE_SERIE = 7;

export interface EventoDelNavegador {
  tipo: (typeof TIPOS_DEL_NAVEGADOR)[number];
  clave: string;
  /** Solo con `recomendacion_aplazada`: entre 1 y 30; de serie, 7. */
  dias?: number;
}

export function leerEventoDelNavegador(x: unknown): EventoDelNavegador | null {
  if (!x || typeof x !== 'object') return null;
  const { tipo, clave, dias } = x as Record<string, unknown>;
  if (typeof tipo !== 'string' || !(TIPOS_DEL_NAVEGADOR as readonly string[]).includes(tipo)) return null;
  if (typeof clave !== 'string' || !FORMATO_CLAVE.test(clave)) return null;
  const t = tipo as EventoDelNavegador['tipo'];
  if (t !== 'recomendacion_aplazada') return { tipo: t, clave };
  const n = typeof dias === 'number' && Number.isFinite(dias) ? Math.trunc(dias) : DIAS_APLAZAR_DE_SERIE;
  return { tipo: t, clave, dias: Math.min(MAX_DIAS_APLAZAR, Math.max(1, n)) };
}

/** El estado de aprendizaje que deja un evento; `null` si no cambia lo que sabe la persona. */
export function estadoDeEvento(tipo: TipoEvento): EstadoAprendizaje | null {
  switch (tipo) {
    case 'ayuda_vista': return 'vista';
    case 'ayuda_cerrada': return 'cerrada';
    case 'recomendacion_descartada': return 'descartada';
    case 'recomendacion_aplazada': return 'aplazada';
    case 'recomendacion_usada': return 'hecha';
    default: return null;
  }
}

/**
 * Un estado nuevo no pisa uno más fuerte: «hecha» es final, y «vista» no deshace un descarte. Orden de fuerza:
 * vista < cerrada < aplazada < descartada < hecha.
 */
const FUERZA: Record<EstadoAprendizaje, number> = { vista: 0, cerrada: 1, aplazada: 2, descartada: 3, hecha: 4 };
export function estadoResultante(actual: EstadoAprendizaje | null | undefined, nuevo: EstadoAprendizaje): EstadoAprendizaje {
  if (!actual) return nuevo;
  // Volver a aplazar una aplazada alarga el plazo; cualquier otro caso mantiene el más fuerte.
  if (actual === 'aplazada' && nuevo === 'aplazada') return 'aplazada';
  return FUERZA[nuevo] >= FUERZA[actual] ? nuevo : actual;
}
