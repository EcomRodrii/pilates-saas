// Qué registro del service worker es de cada estudio. Puro: lo usan RegistroSW y los avisos (push.ts).

/** El registro de los avisos: con barra, así `/portal/ana/` no alcanza a `/portal/anabel`. */
export function scopeDe(slug: string): string {
  return `/portal/${encodeURIComponent(slug)}/`;
}

/**
 * El registro PROPIO del estudio, o nada. `getRegistration` contesta con el scope
 * más largo que sea prefijo: desde que la portada se registra sin barra,
 * `/portal/ana` también es prefijo de `/portal/anabel/`, y sin comparar el scope
 * los avisos de un estudio se suscribirían en el registro de otro.
 */
export async function registroDelEstudio(
  sw: Pick<ServiceWorkerContainer, 'getRegistration'>, slug: string,
): Promise<ServiceWorkerRegistration | undefined> {
  const reg = await sw.getRegistration(scopeDe(slug));
  return reg && new URL(reg.scope).pathname === scopeDe(slug) ? reg : undefined;
}
