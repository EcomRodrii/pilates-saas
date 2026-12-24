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
const pestana = (): Almacen | null => {
  try { return typeof window === 'undefined' ? null : window.sessionStorage; } catch { return null; }
};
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

// ── Pasando por /login ─────────────────────────────────────────────────────
// Tres caminos pierden los parámetros: el enlace «Entrar», la vuelta de Google o Apple y el enlace
// de confirmación del correo (vuelve a /login, quizá en otro dispositivo).

export function rutaLogin(i: IntencionPlan | null): string {
  return i ? `/login?plan=${i.plan}&intervalo=${i.intervalo}` : '/login';
}

/** El pago solo sustituye a la entrada normal al panel; una invitación o un destino concreto mandan. */
export function destinoConIntencion(destino: string | null | undefined, i: IntencionPlan | null): string {
  if (i && (!destino || destino === '/dashboard')) return rutaPago(i);
  return destino ?? '/dashboard';
}

/** Lo que se guarda en la cuenta con el alta pendiente (`user_metadata`), para el enlace del correo. */
export const METADATO_PLAN = 'plan_elegido';
export function metadatoDe(i: IntencionPlan, ahora = Date.now()) {
  return { ...i, guardado: ahora };
}

/** Caduca como el borrador: si no llegó a borrarse al montar el estudio, no persigue a nadie meses después. */
export function intencionDelMetadato(v: unknown, ahora = Date.now()): IntencionPlan | null {
  const d = v as { plan?: string; intervalo?: string; guardado?: unknown } | null | undefined;
  if (!d || typeof d.guardado !== 'number' || ahora - d.guardado > CADUCA_MS) return null;
  return intencionDe(d.plan, d.intervalo);
}

const CLAVE_VUELTA = 'tentare:plan-vuelta-oauth';
const CADUCA_VUELTA_MS = 15 * 60_000;

/** Justo antes de irse a Google o Apple. De un solo uso y de la misma pestaña. */
export function guardarParaVolver(i: IntencionPlan | null, ahora = Date.now(), donde = pestana()): void {
  try {
    if (i) donde?.setItem(CLAVE_VUELTA, JSON.stringify({ ...i, guardado: ahora }));
    else donde?.removeItem(CLAVE_VUELTA);
  } catch { /* sin almacenamiento */ }
}

export function recogerAlVolver(ahora = Date.now(), donde = pestana()): IntencionPlan | null {
  try {
    const d = JSON.parse(donde?.getItem(CLAVE_VUELTA) ?? 'null') as { plan?: string; intervalo?: string; guardado?: number } | null;
    donde?.removeItem(CLAVE_VUELTA);
    if (!d || typeof d.guardado !== 'number' || ahora - d.guardado > CADUCA_VUELTA_MS) return null;
    return intencionDe(d.plan, d.intervalo);
  } catch {
    return null;
  }
}

/** La salida de /login hacia el alta: con el plan si venía con uno. */
export function alAlta(i: IntencionPlan | null): string {
  return i ? rutaAlta(i.plan, i.intervalo) : '/crear-estudio';
}
