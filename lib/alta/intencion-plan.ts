// El plan que se eligió en la web antes de crear la cuenta. Es solo una INTENCIÓN: no se escribe
// en el estudio ni cobra nada. Viaja en la URL hasta /suscripcion, donde la propietaria confirma y
// `/api/billing/checkout` valida plan, intervalo y precio.
//
// Founding Studio (BASE) no lleva intención: es gratis y es en lo que ya nace el estudio.

import type { IntervaloUi } from '@/lib/billing/intervalo-ui';

export interface IntencionPlan { plan: 'ESTUDIO'; intervalo: IntervaloUi }

const CLAVE = 'tentare:alta-intencion-plan';
/** Lo mismo que dura el borrador del alta. */
const CADUCA_MS = 7 * 86_400_000;

type Valor = string | string[] | null | undefined;
const uno = (v: Valor) => (Array.isArray(v) ? v[0] : v);

/** `null` si no hay plan de pago elegido o viene algo que no vendemos así. */
export function intencionDe(plan: Valor, intervalo: Valor): IntencionPlan | null {
  if (uno(plan) !== 'ESTUDIO') return null;
  return { plan: 'ESTUDIO', intervalo: uno(intervalo) === 'anual' ? 'anual' : 'mensual' };
}

export function rutaAlta(plan: string, intervalo: IntervaloUi): string {
  return plan === 'ESTUDIO' ? `/crear-estudio?plan=ESTUDIO&intervalo=${intervalo}` : '/crear-estudio?plan=BASE';
}

export function rutaPago(i: IntencionPlan): string {
  return `/suscripcion?elegir=${i.plan}&intervalo=${i.intervalo}`;
}

// ── Recordarla mientras dura el alta ────────────────────────────────────────
// El código del correo o el enlace de confirmación pueden volver a /crear-estudio sin parámetros.
// Todo en try: sin almacenamiento (modo privado) el alta sigue igual.

type Almacen = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const almacen = (): Almacen | null => {
  try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; }
};

export function guardarIntencion(i: IntencionPlan, ahora = Date.now(), donde = almacen()): void {
  try { donde?.setItem(CLAVE, JSON.stringify({ ...i, guardado: ahora })); } catch { /* sin almacenamiento */ }
}

export function leerIntencion(ahora = Date.now(), donde = almacen()): IntencionPlan | null {
  try {
    const d = JSON.parse(donde?.getItem(CLAVE) ?? 'null') as { plan?: string; intervalo?: string; guardado?: number } | null;
    if (!d || typeof d.guardado !== 'number' || ahora - d.guardado > CADUCA_MS) return null;
    return intencionDe(d.plan, d.intervalo);
  } catch {
    return null;
  }
}

export function olvidarIntencion(donde = almacen()): void {
  try { donde?.removeItem(CLAVE); } catch { /* sin almacenamiento */ }
}
