/**
 * Qué da de baja un alta de plan — la regla única de la ficha (y del módulo de
 * Membresías). La base (`asignar_plan_completo`) exige exactamente esta lista, así que
 * una pantalla desfasada nunca cancela de más.
 *
 *  · Nunca saldo ya pagado: un bono con sesiones o una clase suelta.
 *  · Un bono o una clase suelta CONVIVEN con la cuota mensual (manual o de Stripe): no la
 *    cancelan, ni la pausan, ni tocan su renovación ni su próximo cobro.
 *  · Solo otra cuota mensual sustituye a la cuota activa (una sola cuota mensual): es la
 *    acción explícita de cambiar de cuota. Si esa cuota la cobra Stripe, antes hay que
 *    cancelarla en Stripe (la base responde CUOTA_STRIPE).
 *  · Lo demás activo y sin saldo (un bono gastado, por ejemplo) se da de baja.
 */
export interface SuscripcionAlta {
  id: string;
  socioId: string;
  planId?: string | null;
  estado: string;
  sesionesRestantes?: number | null;
  stripeSubscriptionId?: string | null;
}

export function suscripcionesQueDaDeBajaElAlta<S extends SuscripcionAlta>(e: {
  socioId: string;
  tipoPlanNuevo: string | null | undefined;
  suscripciones: ReadonlyArray<S>;
  planes: ReadonlyArray<{ id: string; tipo: string }>;
}): S[] {
  const tipoDe = (s: S) => e.planes.find(p => p.id === s.planId)?.tipo;
  const esCuotaNueva = e.tipoPlanNuevo === 'MENSUAL';
  return e.suscripciones.filter(s => {
    if (s.socioId !== e.socioId || s.estado !== 'ACTIVA') return false;
    const tipo = tipoDe(s);
    if (tipo === 'PUNTUAL' || (tipo === 'BONO' && (s.sesionesRestantes ?? 0) > 0)) return false;
    if (!esCuotaNueva && (tipo === 'MENSUAL' || s.stripeSubscriptionId)) return false;
    return true;
  });
}
