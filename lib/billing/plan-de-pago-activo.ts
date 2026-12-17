// ¿Tiene el estudio un plan de PAGO confirmado y activo? Lo decide el estado que
// escribe el webhook de Stripe (`subscriptionStatus`), nunca el clic en «pagar» ni
// la vuelta del checkout: hasta que Stripe lo confirma, el estudio sigue como estaba.
// Fuera: la prueba (`trialing`), el pago pendiente o fallido (`past_due`), el
// Founding gratis y cualquier estado que no se conozca.
// Lo usa el marco del panel para dejar de enseñar el resplandor de «prueba».

export function planDePagoActivo(subscriptionStatus: string | null | undefined): boolean {
  return subscriptionStatus === 'active';
}
