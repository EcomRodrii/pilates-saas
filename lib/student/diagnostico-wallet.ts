// Diagnóstico de Apple Pay: APAGADO salvo para los estudios de soporte o de pruebas que se autoricen en
// NEXT_PUBLIC_DIAGNOSTICO_WALLET_ESTUDIOS (ids separados por comas). Sin la variable, nadie lo ve.
// Solo salen textos fijos de aquí: nada de lo que escriba Stripe llega a la pantalla.

/** TEMPORAL (dic-2026, autorizado por el fundador): su estudio, Pilates Boutique, hasta saber por qué no sale Apple Pay. */
const ESTUDIOS_DE_SOPORTE = ['studio-1'];

export function diagnosticoPermitido(studioId: string, autorizados: string | undefined): boolean {
  return !!studioId && [...ESTUDIOS_DE_SOPORTE, ...(autorizados ?? '').split(',').map((s) => s.trim())].includes(studioId);
}

export function cuentaEnmascarada(cuenta: string | null): string {
  return cuenta && cuenta.length > 9 ? `acct_…${cuenta.slice(-4)}` : cuenta ? 'acct_…' : 'ninguna';
}

/** De la lista de Stripe solo se lee si cada cartera está: cualquier otro dato se descarta. */
export function resumenMetodos(m: unknown): string {
  const de = (k: string) => {
    const v = (m as Record<string, unknown> | null | undefined)?.[k];
    return v === true || (v as { available?: unknown } | undefined)?.available === true ? 'sí' : 'no';
  };
  return `Apple Pay ${de('applePay')} · Google Pay ${de('googlePay')}`;
}

const ERRORES: Record<string, string> = {
  api_connection_error: 'E-RED: no se ha podido hablar con Stripe',
  authentication_error: 'E-CLAVE: la clave o la cuenta no valen',
  invalid_request_error: 'E-PETICION: Stripe rechaza la configuración',
  rate_limit_error: 'E-LIMITE: demasiadas peticiones',
  api_error: 'E-STRIPE: fallo de Stripe',
};

export function codigoDeError(tipo: unknown): string {
  return (typeof tipo === 'string' && ERRORES[tipo]) || 'E-OTRO: el botón no ha cargado';
}

export const SIN_STRIPE_JS = 'E-JS: Stripe no ha cargado';
