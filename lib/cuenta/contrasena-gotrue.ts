// Cambia la contraseña CON la sesión de la propia persona (`PUT /auth/v1/user`), no con la clave de servicio:
// `admin.updateUserById({ password })` cierra TODAS las sesiones de la cuenta, también la de quien lo pide, y la
// alumna acababa fuera justo después del «hecho». Con su propio token GoTrue conserva esta sesión y cierra las demás.
// Sin imports: lo ejercita el test de integración contra GoTrue local.

export type CambioContrasena =
  | { resultado: 'ok' }
  /** El proyecto exige reautenticarse o la contraseña actual: con su sesión no se puede. */
  | { resultado: 'requiere_servicio' }
  | { resultado: 'error'; codigo: string };

const EXIGE_OTRA_PRUEBA = new Set(['reauthentication_needed', 'reauthentication_not_valid', 'current_password_required']);

export async function cambiarContrasenaConSuSesion(
  p: { url: string; anonKey: string; token: string; contrasena: string },
): Promise<CambioContrasena> {
  const res = await fetch(`${p.url}/auth/v1/user`, {
    method: 'PUT',
    headers: { apikey: p.anonKey, Authorization: `Bearer ${p.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: p.contrasena }),
    cache: 'no-store',
  });
  if (res.ok) return { resultado: 'ok' };
  const cuerpo = await res.json().catch(() => null) as { error_code?: unknown } | null;
  const codigo = typeof cuerpo?.error_code === 'string' ? cuerpo.error_code : `http_${res.status}`;
  // Ya era su contraseña: queda como la quería.
  if (codigo === 'same_password') return { resultado: 'ok' };
  if (EXIGE_OTRA_PRUEBA.has(codigo)) return { resultado: 'requiere_servicio' };
  return { resultado: 'error', codigo };
}
