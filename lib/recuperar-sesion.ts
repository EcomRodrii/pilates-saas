// ─────────────────────────────────────────────────────────────────────────────
// A-3 (auditoría 20-ago): el JWT caducado dejaba el panel «vacío».
//
// Una pestaña dormida despierta con el access token caducado. El autorefresh
// del SDK lo renueva solo unos segundos después, pero las consultas que ya
// fallaron con PGRST303 devolvieron `[]` UNA vez y nada las reintenta: si el
// fallo pilló a `resolveStudioId` en el arranque, la propietaria ve su estudio
// entero vacío sin ninguna explicación (8 issues en Sentry, 36 eventos, 1
// usuaria real). La recuperación: refrescar la sesión y recargar — con las
// guardas de este módulo, que es puro a propósito (sin imports con alias) para
// poder fijar la tabla de decisión con tests de node --test.
// ─────────────────────────────────────────────────────────────────────────────

/** ¿Este error de PostgREST/Supabase es «el token de la sesión caducó»? */
export function esJwtCaducado(error: unknown): boolean {
  const e = (error ?? {}) as { code?: unknown; message?: unknown };
  const code = typeof e.code === 'string' ? e.code : '';
  const msg =
    typeof e.message === 'string' ? e.message
    : error instanceof Error ? error.message
    : typeof error === 'string' ? error
    : '';
  return code === 'PGRST303' || /\bjwt expired\b/i.test(msg);
}

// JAVASCRIPT-NEXTJS-29 (7-sep-2026): una escritura de staff murió con
// «permission denied for table tipos_clase» y el `hint` de Postgres decía
// literalmente «GRANT SELECT ON public.tipos_clase TO anon». Eso solo puede
// significar que la petición viajó SIN la sesión de la usuaria — Postgres
// tailorea el `hint` al rol que de verdad ejecutó la sentencia, así que un
// 42501 de una usuaria autenticada de verdad JAMÁS menciona «anon» en su
// hint (mencionaría «authenticated»). Mismo síntoma de fondo que el JWT
// caducado (la sesión murió sin que la pestaña se enterase a tiempo), y la
// misma recuperación sirve: refrescar y, si el refresco también falla,
// mandar a /login — por eso NO es una función nueva, es un segundo criterio
// para el MISMO camino de recuperación.
//
// ⚠️ Exige el `hint` con "anon" a propósito, no basta con `code === '42501'`:
// el test de abajo fija que un 42501 CUALQUIERA (RLS de verdad denegando a
// una usuaria autenticada sin permiso real) no debe tratarse como sesión
// caducada — confundirlos reintentaría en bucle una acción a la que ese rol
// nunca tuvo acceso.
export function esSesionAnonimaInesperada(error: unknown): boolean {
  const e = (error ?? {}) as { code?: unknown; hint?: unknown };
  const code = typeof e.code === 'string' ? e.code : '';
  const hint = typeof e.hint === 'string' ? e.hint : '';
  return code === '42501' && /\bto anon\b/i.test(hint);
}

/** La petición murió porque la sesión no iba o había caducado: se recupera la sesión, no es un fallo de la base. */
export function esFalloDeSesion(error: unknown): boolean {
  return esJwtCaducado(error) || esSesionAnonimaInesperada(error);
}

/**
 * ¿El error al refrescar la sesión es pasajero? (6-oct-2026: «recordar sesión
 * funciona a veces sí, a veces no»). Lo es si no hubo respuesta (sin red, el
 * móvil volviendo de segundo plano) o si Supabase contestó 5xx — se ha medido
 * un «500: error finding refresh token: context canceled». Solo un 4xx de
 * GoTrue (refresh token no encontrado, ya usado, sesión borrada) dice que la
 * sesión murió de verdad. Ante la duda, pasajero: echar a alguien con la
 * sesión viva es peor que reintentar.
 */
export function esFalloTransitorioDeRefresh(error: unknown): boolean {
  if (!error) return false;
  const e = error as { name?: unknown; status?: unknown };
  if (e.name === 'AuthRetryableFetchError') return true;
  const status = typeof e.status === 'number' ? e.status : 0;
  return !(status >= 400 && status < 500);
}

export type DecisionRecuperacionJwt = 'recargar' | 'login' | 'nada';

// Si la última recarga por este motivo fue hace menos de esto y el token
// vuelve a caducar, refrescar «funciona» pero las consultas siguen muriendo:
// algo más está roto (reloj del cliente, proyecto caído) y recargar en bucle
// solo lo escondería. Se corta hacia /login, que es visible y accionable.
export const VENTANA_ANTIBUCLE_MS = 5 * 60_000;

/**
 * Qué hacer cuando una consulta muere por JWT caducado.
 *
 *  · Sin sesión local de staff no hay nada que recuperar — y sobre todo, NUNCA
 *    se manda a /login a una visitante de una página pública.
 *  · Refresh fallido = el refresh token también murió (sesión revocada o
 *    agotada): a /login con motivo, en vez de un panel vacío que no explica.
 *  · Refresh OK = la sesión vive; recargar deja el panel como si nada… salvo
 *    que ya recargáramos hace nada (ver VENTANA_ANTIBUCLE_MS).
 */
export function decidirRecuperacionJwt(p: {
  haySesionLocal: boolean;
  refreshOk: boolean;
  /** El refresco falló por la red o por un 5xx de Supabase: la sesión puede seguir viva. */
  refreshTransitorio?: boolean;
  ultimaRecargaMs: number | null;
  ahoraMs: number;
}): DecisionRecuperacionJwt {
  if (!p.haySesionLocal) return 'nada';
  // Sin red o con Supabase caído un momento, el refresh token sigue valiendo:
  // mandar a /login (y antes, cerrar sesión) echaba a la persona por un corte
  // de un segundo. El SDK lo reintenta solo; la siguiente consulta funcionará.
  if (!p.refreshOk && p.refreshTransitorio) return 'nada';
  if (!p.refreshOk) return 'login';
  if (p.ultimaRecargaMs !== null && p.ahoraMs - p.ultimaRecargaMs < VENTANA_ANTIBUCLE_MS) {
    return 'login';
  }
  return 'recargar';
}
