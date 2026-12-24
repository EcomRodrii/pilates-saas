import { PLAN_INFO } from '@/lib/billing/entitlements';
import { euros, importeDe } from '@/lib/billing/intervalo-ui';
import type { IntencionPlan } from '@/lib/alta/intencion-plan';

/** Lo que se le dice mientras crea la cuenta: qué eligió y que todavía no se cobra. */
export function textoPlanElegido(i: IntencionPlan): string {
  const precio = `${euros(importeDe(PLAN_INFO[i.plan].precioMes, i.intervalo))} €/${i.intervalo === 'anual' ? 'año' : 'mes'}`;
  return `Has elegido ${PLAN_INFO[i.plan].nombre} (${precio}). Primero creas tu estudio y después confirmas el pago: todavía no se te cobra nada.`;
}
