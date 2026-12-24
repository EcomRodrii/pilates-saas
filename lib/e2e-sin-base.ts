/**
 * ¿Es la suite E2E de navegador, la que corre SIN base de datos?
 *
 * No basta con `E2E_TEST=1`, que alguien puede poner con una base de datos real
 * detrás: la que no la tiene apunta a la dirección de mentira de Supabase
 * (playwright.config.ts, ci.yml). Con cualquier otra se lee lo de verdad.
 */
export function e2eSinBaseDeDatos(env: Record<string, string | undefined>): boolean {
  return env.E2E_TEST === '1' && env.NEXT_PUBLIC_SUPABASE_URL === 'https://example.supabase.co';
}
