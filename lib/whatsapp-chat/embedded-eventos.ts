// Lo que la ventana de Meta (Embedded Signup) avisa por `postMessage`. PURO. Nada de esto se da por bueno: el servidor lo
// revalida todo contra Meta.
// https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users

export type EventoRegistro =
  | { tipo: 'fin'; wabaId?: string; phoneNumberId?: string; businessId?: string; coexistencia: boolean }
  /** La persona cerró o Meta no dejó seguir; `motivo` es el texto de Meta (p. ej., el número no vale). */
  | { tipo: 'cancelado'; motivo: string | null };

export function leerEventoRegistro(crudo: unknown): EventoRegistro | null {
  let p: { type?: unknown; event?: unknown; data?: Record<string, unknown> };
  try {
    p = JSON.parse(String(crudo)) as typeof p;
  } catch { return null; }
  if (p?.type !== 'WA_EMBEDDED_SIGNUP') return null;
  const texto = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
  const d = p.data ?? {};
  if (p.event === 'FINISH' || p.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING') {
    return {
      tipo: 'fin', wabaId: texto(d.waba_id), phoneNumberId: texto(d.phone_number_id), businessId: texto(d.business_id),
      coexistencia: p.event !== 'FINISH',
    };
  }
  if (p.event === 'CANCEL' || p.event === 'ERROR') return { tipo: 'cancelado', motivo: texto(d.error_message)?.slice(0, 300) ?? null };
  return null;
}
