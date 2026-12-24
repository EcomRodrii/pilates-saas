// De quién es la suscripción push de cada registro de ESTE navegador.
//
// Una suscripción pertenece al navegador, no a la sesión: si otra cuenta entra
// sin que la anterior la soltara, los avisos de la anterior siguen llegando.
// Aquí se apunta el dueño y, si ya no es quien ha entrado, se anula EN EL
// NAVEGADOR: la fila ajena no se toca (la retira el envío al recibir un 410).
//
// Valores: id de usuaria · '' (soltada: la fila ya no existe) · sin apuntar (anterior a esto).

/** `alumna`: los registros de /portal/<estudio>. `panel`: el de la raíz (panel y Manager). */
export type AmbitoPush = 'panel' | 'alumna';

const PREFIJO = 'tentare:push-dueno:';
const rutaDe = (reg: { scope: string }) => new URL(reg.scope).pathname;
export const enAmbito = (reg: { scope: string }, ambito: AmbitoPush) =>
  (ambito === 'alumna' ? rutaDe(reg).startsWith('/portal/') : rutaDe(reg) === '/');

export const duenoDe = (reg: { scope: string }): string | null => {
  try { return localStorage.getItem(PREFIJO + rutaDe(reg)); } catch { return null; }
};
export function anotarDueno(reg: { scope: string }, usuario: string | null): void {
  if (usuario === null) return;
  try { localStorage.setItem(PREFIJO + rutaDe(reg), usuario); } catch { /* sin almacenamiento */ }
}

/** El `sub` del token con el que se habla con el servidor. No valida nada: eso es cosa suya. */
export function usuarioDe(headers: Record<string, string>): string | null {
  try {
    const cuerpo = headers.Authorization?.split('.')[1];
    if (!cuerpo) return null;
    const { sub } = JSON.parse(atob(cuerpo.replace(/-/g, '+').replace(/_/g, '/'))) as { sub?: unknown };
    return typeof sub === 'string' && sub ? sub : null;
  } catch { return null; }
}

/** Anula la suscripción en el navegador (funciona sin red). */
export async function anular(reg: { scope: string }, sub: { unsubscribe(): Promise<boolean> }): Promise<void> {
  try {
    if (await sub.unsubscribe()) localStorage.removeItem(PREFIJO + rutaDe(reg));
  } catch { /* se reintenta en el siguiente arranque: el dueño sigue apuntado */ }
}

/**
 * Con `usuario` dentro: anula en este navegador las suscripciones de otra cuenta.
 * `sigueSiendoSuya` resuelve las anteriores a apuntar dueño (null = no se sabe,
 * no se toca); sin ella se dejan, y la renovación las reasigna.
 */
export async function reconciliarPush(
  ambito: AmbitoPush, usuario: string, sigueSiendoSuya?: (endpoint: string) => Promise<boolean | null>,
): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    for (const reg of await navigator.serviceWorker.getRegistrations()) {
      if (!enAmbito(reg, ambito)) continue;
      const dueno = duenoDe(reg);
      if (dueno === usuario || dueno === '') continue;
      const sub = await reg.pushManager?.getSubscription();
      if (!sub) continue;
      if (dueno !== null) { await anular(reg, sub); continue; }
      const suya = await sigueSiendoSuya?.(sub.endpoint);
      // Mientras se preguntaba, un alta puede haberla hecho suya: no se pisa.
      if (duenoDe(reg) !== null) continue;
      if (suya === true) anotarDueno(reg, usuario);
      else if (suya === false) await anular(reg, sub);
    }
  } catch { /* los avisos nunca tumban la entrada */ }
}

/** La cuenta con sesión en la otra app de este navegador: id, null = nadie, undefined = no se sabe. */
export type SesionDeLaOtraApp = () => Promise<string | null | undefined>;

/**
 * Entra `usuario` en una app y la otra (panel ↔ clientes) tiene avisos de una
 * cuenta que ya no tiene sesión aquí (caducada o cerrada): se anulan. Con su
 * sesión viva se quedan, porque es la misma persona con dos cuentas o quien
 * puede abrir esa app de todos modos.
 */
export async function anularSinSesion(
  otra: AmbitoPush, usuario: string, sesionDeLaOtra: SesionDeLaOtraApp,
  sigueSiendoSuya: (endpoint: string) => Promise<boolean | null>,
): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    for (const reg of await navigator.serviceWorker.getRegistrations()) {
      if (!enAmbito(reg, otra)) continue;
      const dueno = duenoDe(reg);
      if (dueno === usuario || dueno === '') continue;
      const sub = await reg.pushManager?.getSubscription();
      if (!sub) continue;
      const conSesion = await sesionDeLaOtra();
      if (conSesion === undefined || (dueno !== null && conSesion === dueno)) continue;
      const ajena = dueno !== null || (conSesion === null && await sigueSiendoSuya(sub.endpoint) === false);
      if (ajena && duenoDe(reg) === dueno) await anular(reg, sub);
    }
  } catch { /* los avisos nunca tumban la entrada */ }
}

/** `getSession` de Supabase como `SesionDeLaOtraApp`: con error (sin red) no se sabe. */
export const sesionDe = (auth: {
  getSession(): Promise<{ data: { session: { user: { id: string } } | null }; error: unknown }>;
}, nadieEsNadie: () => boolean = () => true): SesionDeLaOtraApp => async () => {
  const { data, error } = await auth.getSession();
  if (error) return undefined;
  // La sesión de clientes sin «Recordar» vive en la pestaña: desde otra no verla no significa nada.
  return data.session?.user.id ?? (nadieEsNadie() ? null : undefined);
};
