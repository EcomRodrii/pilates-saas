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
  candidatos: readonly C[], disparador: (c: C) => string,
  /** `null` = no se ha podido leer: todo lo que perfila se deja para otra pasada. */
  opuestas: ReadonlySet<string> | null,
): C[] {
  return candidatos.filter(c => !(c.socio && DISPARADORES_QUE_PERFILAN.has(disparador(c)) && (!opuestas || opuestas.has(c.socio.id))));
}

/** Asuntos con los que el panel aprueba una propuesta automática. El servidor los reconoce sin mirar el texto. */
export const ASUNTOS_DE_PROPUESTA = {
  OFRECER_DESCUENTO: 'Te guardamos un hueco 💛',
  PROPONER_PLAN: 'Una idea para tu plan 💡',
} as const;

export const esAsuntoDePropuesta = (titulo: unknown): boolean =>
  typeof titulo === 'string' && (Object.values(ASUNTOS_DE_PROPUESTA) as string[]).includes(titulo.trim());
