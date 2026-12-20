import type { Recomendacion } from './tipos.ts';

/**
 * Versión de una recomendación ya guardada para los pasos de Inngest, que
 * persisten lo que devuelven. Quita titulo, motivo, impacto.formula, datosUsados (llevan el
 * nombre de la socia) y el contenido de la acción (textos sugeridos, emails).
 * Conserva lo que lee el motor de decisiones sobre pendientes y resueltas:
 * id, dedupeKey, tipo, estado, fechas, socioId, resueltoPor, resultado y
 * accion.tipo (calcularExpiraciones, enCooldown, detectarHechosPorFeedback,
 * calcularAjusteFeedback, construirMientrasDormias). El tipo no cambia.
 */
export function minimizarRecomendacion(r: Recomendacion): Recomendacion {
  return {
    ...r,
    titulo: '',
    motivo: '',
    datosUsados: {},
    impacto: r.impacto ? { ...r.impacto, formula: '' } : r.impacto,
    accion: { tipo: r.accion.tipo } as Recomendacion['accion'],
  };
}

export function minimizarRecomendaciones(rs: readonly Recomendacion[]): Recomendacion[] {
  return rs.map(minimizarRecomendacion);
}
