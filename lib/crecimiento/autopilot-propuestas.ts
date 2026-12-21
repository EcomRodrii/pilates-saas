// ─────────────────────────────────────────────────────────────────────────────
// Qué enseña la pestaña Autopilot en «Esperan tu aprobación» (Crecimiento F3).
// Lógica pura: la usa components/configuracion/tab-autopilot.tsx y la prueba
// autopilot-propuestas.test.ts. Solo decide qué se ENSEÑA en esa pestaña; qué
// puede salir solo lo decide lib/decision/autonomia.ts, que no cambia aquí.
// ─────────────────────────────────────────────────────────────────────────────

import { modoDe, type ModosAutopilot } from '../decision/autonomia.ts';
import type { Recomendacion } from '../decision/tipos.ts';

/** Lo mínimo de una recomendación que hace falta para decidirlo. */
export interface RecomendacionParaAutopilot {
  socioId?: string | null;
  tipo: string;
  accion: { tipo: string };
  datosUsados?: Record<string, string | number | boolean>;
}

/**
 * Avisos de dinero: reclamar un recibo pendiente también es un contacto con
 * una clienta, pero no es crecimiento y se gestiona en el Centro de Control.
 */
const TIPOS_DE_COBRO: ReadonlySet<string> = new Set(['COBRAR_PENDIENTE', 'RECUPERAR_PAGOS']);

/**
 * Una propuesta de Autopilot: un mensaje (email o contacto) a una clienta
 * concreta para recuperarla, convertirla o renovarla. Fuera los avisos
 * internos (sin clienta), los que no escriben a nadie y los de cobro.
 */
export function esPropuestaDeAutopilot(r: RecomendacionParaAutopilot, modos?: ModosAutopilot): boolean {
  const escribeAUnaClienta = !!r.socioId && !TIPOS_DE_COBRO.has(r.tipo)
    && (r.accion.tipo === 'ENVIAR_EMAIL' || r.accion.tipo === 'CONTACTO_MANUAL');
  // `typeof`: pasada tal cual a `Array.filter`, el segundo argumento es el índice.
  if (!escribeAUnaClienta || typeof modos !== 'object' || modos === null) return escribeAUnaClienta;
  // Lo que la propietaria ha dejado en «No permitido» no se le propone aquí: sigue
  // en Oportunidades, para que lo haga ella si quiere.
  const rec = { tipo: r.tipo, accion: r.accion, datosUsados: r.datosUsados ?? {} } as unknown as Pick<Recomendacion, 'tipo' | 'datosUsados' | 'accion'>;
  return modoDe(rec, { modos }) !== 'NO';
}
