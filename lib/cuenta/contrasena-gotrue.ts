// Cambia la contraseña CON la sesión de la propia persona (`PUT /auth/v1/user`), no con la clave de servicio:
// `admin.updateUserById({ password })` cierra TODAS las sesiones de la cuenta, también la de quien lo pide, y la
// alumna acababa fuera justo después del «hecho». Con su propio token GoTrue conserva esta sesión y cierra las demás.
// Sin imports: lo ejercita el test de integración contra GoTrue local.

export type CambioContrasena =
  | { resultado: 'ok' }
  /** «Secure password change» activo y sesión de más de 24 h: hace falta el código que manda GoTrue. */
  | { resultado: 'reautenticar' }
  /** El código de GoTrue no vale o ha caducado. */
  | { resultado: 'codigo_no_valido' }
  /** Con verificación en dos pasos, esta sesión tiene que pasarla con la app de códigos (`aal2`). */
  | { resultado: 'segundo_paso' }
  /** El proyecto exige la contraseña actual, que aquí no se tiene: con su sesión no se puede. */
  | { resultado: 'requiere_servicio' }
  | { resultado: 'error'; codigo: string };

const POR_CODIGO: Record<string, CambioContrasena['resultado']> = {
  // Ya era su contraseña: queda como la quería.
  same_password: 'ok',
  reauthentication_needed: 'reautenticar',
  reauthentication_not_valid: 'codigo_no_valido',
  otp_expired: 'codigo_no_valido',
  insufficient_aal: 'segundo_paso',
  current_password_required: 'requiere_servicio',
};

type ConSuSesion = { url: string; anonKey: string; token: string };
const cabeceras = (p: ConSuSesion) => ({ apikey: p.anonKey, Authorization: `Bearer ${p.token}`, 'Content-Type': 'application/json' });
const codigoDeError = async (res: Response) => {
  const cuerpo = await res.json().catch(() => null) as { error_code?: unknown } | null;
  return typeof cuerpo?.error_code === 'string' ? cuerpo.error_code : `http_${res.status}`;
};

export async function cambiarContrasenaConSuSesion(p: ConSuSesion & { contrasena: string; nonce?: string }): Promise<CambioContrasena> {
  const res = await fetch(`${p.url}/auth/v1/user`, {
    method: 'PUT',
    headers: cabeceras(p),
    body: JSON.stringify({ password: p.contrasena, ...(p.nonce ? { nonce: p.nonce } : {}) }),
    cache: 'no-store',
    // Colgada no sirve: quien tiene un respaldo necesita que falle para usarlo.
    signal: AbortSignal.timeout(10_000),
  });
  if (res.ok) return { resultado: 'ok' };
  const codigo = await codigoDeError(res);
  const resultado = POR_CODIGO[codigo];
  return resultado && resultado !== 'error' ? { resultado } : { resultado: 'error', codigo };
}

/** Pide a GoTrue el código de reautenticación al email de la cuenta. Uno reciente sigue valiendo. */
export async function pedirReautenticacion(p: ConSuSesion): Promise<boolean> {
  try {
    const res = await fetch(`${p.url}/auth/v1/reauthenticate`, { headers: cabeceras(p), cache: 'no-store' });
    return res.ok || (await codigoDeError(res)) === 'over_email_send_rate_limit';
  } catch {
    return false;
  }
}

/** Lo mínimo de `admin.auth.admin` que hace falta para cerrar sesiones. */
export type AdminDeSesiones = {
  auth: { admin: { signOut(token: string, scope: 'others'): Promise<{ error: unknown }> } };
};

/**
 * Cierra las demás sesiones de la cuenta y deja la del `token`: lo mismo tras cambiar contraseña o email.
 * El cambio ya está hecho cuando se llama, así que no lanza: reintenta una vez y devuelve `false` para que
 * quien llama lo deje registrado. GoTrue retira sus tokens de renovación; un token de acceso ya emitido
 * puede seguir valiendo hasta que caduque (≤1 h) donde solo se comprueba la firma.
 */
export async function cerrarOtrasSesiones(admin: AdminDeSesiones, token: string): Promise<boolean> {
  for (let intento = 0; intento < 2; intento++) {
    try {
      if (!(await admin.auth.admin.signOut(token, 'others')).error) return true;
    } catch { /* se reintenta */ }
  }
  return false;
}
