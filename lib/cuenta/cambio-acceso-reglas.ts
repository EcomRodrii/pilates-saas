// Reglas puras del cambio de email y contraseña de la cuenta (lib/cuenta/cambio-acceso.ts habla con la BD).
// Sin `@/` para poder probarlas con node --test.
export {
  DIGITOS_CODIGO_CORREO as DIGITOS_CODIGO, MINUTOS_CODIGO_CORREO as MINUTOS_CODIGO,
  MAX_INTENTOS_CODIGO_CORREO as MAX_INTENTOS, SEGUNDOS_ENTRE_ENVIOS, MAX_ENVIOS_POR_VENTANA,
  VENTANA_ENVIOS_SEGUNDOS, MAX_VERIFICACIONES_POR_VENTANA, caducidadCodigo, codigoDesdeEntero,
  esperaParaReenviar, formatoCodigoValido,
} from '../auth/codigo-correo-reglas.ts';

export type Proposito = 'contrasena' | 'email';
export type ResultadoCambio = 'ok' | 'incorrecto' | 'caducado' | 'agotado' | 'sin_codigo';

const EMAIL = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;

/** El email tal como se guarda: sin espacios y en minúsculas. `null` si no es un email. */
export function emailNormalizado(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const e = v.trim().toLowerCase();
  return e.length <= 320 && EMAIL.test(e) ? e : null;
}

/** Para decir a dónde se ha mandado sin repetir el email entero en pantalla: «lu•••@gmail.com». */
export function emailOculto(email: string): string {
  const [usuario, dominio] = email.split('@');
  if (!dominio) return email;
  return `${usuario.slice(0, Math.min(2, usuario.length))}•••@${dominio}`;
}

export function textoResultado(r: Exclude<ResultadoCambio, 'ok'>): string {
  switch (r) {
    case 'incorrecto': return 'El código no es correcto.';
    case 'caducado': return 'El código ha caducado. Pide otro.';
    case 'agotado': return 'Demasiados intentos con este código. Pide otro.';
    case 'sin_codigo': return 'Ese código ya no vale. Pide otro.';
  }
}
