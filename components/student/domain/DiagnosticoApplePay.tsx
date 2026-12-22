'use client';

import { cuentaEnmascarada } from '@/lib/student/diagnostico-wallet';

/** Lo que contesta Stripe sobre Apple Pay, para verlo en el propio iPhone (en la web de Stripe no se ve). */
export type AvisosApplePay = Partial<Record<'carga' | 'listo' | 'cambio' | 'error', string>>;

type ConApplePay = Window & { ApplePaySession?: { canMakePayments: () => boolean } };

function delDispositivo(): string {
  try {
    const s = (window as ConApplePay).ApplePaySession;
    if (!s) return 'no (este navegador no tiene Apple Pay)';
    return s.canMakePayments() ? 'sí' : 'no';
  } catch {
    return 'no se puede preguntar en esta página';
  }
}

/** Solo se pinta en estudios autorizados (`diagnosticoPermitido`). Textos fijos y la cuenta enmascarada. */
export function DiagnosticoApplePay({ cuenta, clave, avisos }: { cuenta: string | null; clave: string | null; avisos: AvisosApplePay }) {
  const filas: [string, string][] = [
    ['Apple Pay en este dispositivo', delDispositivo()],
    ['Dominio', window.location.hostname],
    ['Cuenta de Stripe', cuentaEnmascarada(cuenta)],
    ['Modo', clave?.startsWith('pk_live_') ? 'real' : clave ? 'prueba' : 'sin clave'],
    ['Botón de Stripe', avisos.carga ?? 'sin respuesta'],
    ['Aviso «listo»', avisos.listo ?? 'no ha llegado'],
    ['Aviso de métodos', avisos.cambio ?? 'no ha llegado'],
    ['Error', avisos.error ?? 'ninguno'],
  ];
  return (
    <dl data-testid="diagnostico-applepay" style={{ margin: 0, fontSize: 12, overflowWrap: 'anywhere' }}>
      {filas.map(([k, v]) => <div key={k}><dt style={{ fontWeight: 600, display: 'inline' }}>{k}: </dt><dd style={{ display: 'inline', margin: 0 }}>{v}</dd></div>)}
    </dl>
  );
}
