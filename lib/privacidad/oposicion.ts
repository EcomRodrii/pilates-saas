// Oposición al perfilado (art. 21 RGPD, `socios.excluir_de_perfilado`) en lo que
// SALE solo: campañas por comportamiento, reactivaciones y recomendaciones ya
// creadas. Siempre por el ID de la socia, nunca por su nombre. Los avisos
// transaccionales (cobros, clases, recibos) no pasan por aquí.
//
// Puro: se prueba con `node --test`.

/** Segmentos que se calculan mirando lo que ha hecho cada persona. Los que elige el estudio a mano (todas, etiqueta) no. */
export const segmentoPerfila = (segmento: string): boolean =>
  ['ACTIVAS', 'INACTIVAS', 'SIN_PLAN', 'BONO', 'BONO_CADUCA_PRONTO'].includes(segmento) || segmento.startsWith('ETAPA:');

/** Automatizaciones que proponen volver, comprar o venir a partir de su comportamiento. */
const DISPARADORES_QUE_PERFILAN: ReadonlySet<string> = new Set([
  'AUSENCIA_DIAS', 'BONO_SESIONES_BAJAS', 'NUEVA_SOCIA', 'INACTIVIDAD_30D', 'SUSCRIPCION_CANCELADA',
]);

export function sinOpuestas<C extends { socio?: { id: string } }>(
  candidatos: readonly C[], disparador: (c: C) => string, opuestas: ReadonlySet<string>,
): C[] {
  return candidatos.filter(c => !(c.socio && opuestas.has(c.socio.id) && DISPARADORES_QUE_PERFILAN.has(disparador(c))));
}
