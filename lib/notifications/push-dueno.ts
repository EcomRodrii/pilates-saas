// De quién es la suscripción push de cada registro de ESTE navegador.
//
// Una suscripción pertenece al navegador, no a la sesión: si otra cuenta entra
// sin que la anterior la soltara, los avisos de la anterior siguen llegando.
// Aquí se apunta el dueño y, si ya no es quien ha entrado, se anula EN EL
// NAVEGADOR: la fila ajena no se toca (la retira el envío al recibir un 410).
//
// Valores: id de usuaria · '' (soltada: la fila ya no existe) · sin apuntar (anterior a esto).
// De una soltada se apunta además QUIÉN la soltó: si vuelve a entrar esa cuenta, recupera sus avisos; otra, no.

import { usuarioDeLaSesion } from '../gestion/cache-lectura.ts';

/** `alumna`: los registros de /portal/<estudio>. `panel`: el de la raíz (panel y Manager). */
export type AmbitoPush = 'panel' | 'alumna';

const PREFIJO = 'tentare:push-dueno:';
const SOLTADA = 'tentare:push-soltada:';
const SESION = 'tentare:push-sesion:';
const rutaDe = (reg: { scope: string }) => new URL(reg.scope).pathname;
export const enAmbito = (reg: { scope: string }, ambito: AmbitoPush) =>
  (ambito === 'alumna' ? rutaDe(reg).startsWith('/portal/') : rutaDe(reg) === '/');

export const duenoDe = (reg: { scope: string }): string | null => {
  try { return localStorage.getItem(PREFIJO + rutaDe(reg)); } catch { return null; }
};
export function anotarDueno(reg: { scope: string }, usuario: string | null, sesion: string | null = null): void {
  if (usuario === null) return;
  try {
    localStorage.setItem(PREFIJO + rutaDe(reg), usuario);
    anotarSesion(reg, sesion);
    localStorage.removeItem(SOLTADA + rutaDe(reg));
  } catch { /* sin almacenamiento */ }
}

/** Con qué sesión de la cuenta se apuntó (o entró por última vez): solo el final de ESA la anula. */
function anotarSesion(reg: { scope: string }, sesion: string | null): void {
  try {
    if (sesion) localStorage.setItem(SESION + rutaDe(reg), sesion);
    else localStorage.removeItem(SESION + rutaDe(reg));
  } catch { /* sin almacenamiento */ }
}
export const sesionDeCabeceras = (headers: Record<string, string>): string | null => {
  const { session_id: id } = claims(headers);
  return typeof id === 'string' && id ? id : null;
};

/** Al cerrar sesión. Solo cuenta como suya si lo era: quien nunca activó los avisos aquí no los «recupera» al volver. */
export function anotarSoltada(reg: { scope: string }, usuario: string | null): void {
  const eraSuya = !!usuario && duenoDe(reg) === usuario;
  try {
    localStorage.setItem(PREFIJO + rutaDe(reg), '');
    if (eraSuya) localStorage.setItem(SOLTADA + rutaDe(reg), usuario);
  } catch { /* sin almacenamiento */ }
}
export const soltadaPor = (reg: { scope: string }): string | null => {
  try { return localStorage.getItem(SOLTADA + rutaDe(reg)); } catch { return null; }
};

function claims(headers: Record<string, string>): { sub?: unknown; session_id?: unknown } {
  try {
    const cuerpo = headers.Authorization?.split('.')[1];
    return cuerpo ? JSON.parse(atob(cuerpo.replace(/-/g, '+').replace(/_/g, '/'))) as { sub?: unknown; session_id?: unknown } : {};
  } catch { return {}; }
}

/** El `sub` del token con el que se habla con el servidor. No valida nada: eso es cosa suya. */
export function usuarioDe(headers: Record<string, string>): string | null {
  const { sub } = claims(headers);
  return typeof sub === 'string' && sub ? sub : null;
}

/** Anula la suscripción en el navegador (funciona sin red). */
export async function anular(reg: { scope: string }, sub: { unsubscribe(): Promise<boolean> }): Promise<void> {
  try {
    if (await sub.unsubscribe()) for (const clave of [PREFIJO, SOLTADA, SESION]) localStorage.removeItem(clave + rutaDe(reg));
  } catch { /* se reintenta en el siguiente arranque: el dueño sigue apuntado */ }
}

/**
 * Con `usuario` dentro: anula en este navegador TODAS las suscripciones que no
 * consten como suyas, de las dos apps, aunque la otra cuenta siga con sesión.
 * Los roles y estudios de una misma cuenta comparten id y se quedan.
 * `sigueSiendoSuya` resuelve las que no tienen dueño apuntado: solo un `true`
 * las salva (volver a activarlas es un toque; entregar lo ajeno no se deshace).
 * `omitir`: la que quien llama va a reasignar a continuación.
 */
export async function reconciliarPush(
  usuario: string, sigueSiendoSuya: (endpoint: string) => Promise<boolean | null>, omitir?: string,
  ambito?: AmbitoPush, sesion: string | null = null,
): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    for (const reg of await navigator.serviceWorker.getRegistrations()) {
      const dueno = duenoDe(reg);
      if (dueno === usuario && sesion && ambito && enAmbito(reg, ambito)) anotarSesion(reg, sesion);
      if (dueno === usuario || dueno === '') continue;
      // Entrar en una app no quita los avisos de la otra si quien los tiene sigue con su sesión aquí.
      if (dueno && ambito && !enAmbito(reg, ambito) && dueno === quienTieneSesion(ambito === 'panel' ? 'alumna' : 'panel')) continue;
      const sub = await reg.pushManager?.getSubscription();
      if (!sub) continue;
      if (dueno !== null) { await anular(reg, sub); continue; }
      if (sub.endpoint === omitir) continue;
      const suya = await sigueSiendoSuya(sub.endpoint);
      // Mientras se preguntaba, un alta puede haberla hecho suya: no se pisa.
      if (duenoDe(reg) !== null) continue;
      if (suya === true) anotarDueno(reg, usuario, ambito && enAmbito(reg, ambito) ? sesion : null);
      else await anular(reg, sub);
    }
  } catch { /* los avisos nunca tumban la entrada */ }
}

// La sesión que entró por última vez EN ESTA PESTAÑA, por app. Al volver el foco,
// Supabase repite `SIGNED_IN` con la misma: eso no es entrar, y contarlo dejaba
// que una pestaña vieja quitara los avisos de quien entró después. Renovar el
// token conserva `session_id`; volver a iniciar sesión lo cambia.
const entradas = new Map<AmbitoPush, string>();
export function entraAhora(ambito: AmbitoPush, headers: Record<string, string>): boolean {
  const { sub, session_id: sesion } = claims(headers);
  const clave = `${String(sub)}|${String(sesion)}`;
  if (entradas.get(ambito) === clave) return false;
  entradas.set(ambito, clave);
  return true;
}

/** Quién tiene sesión guardada en cada app, hasta donde se ve desde aquí (la de otra pestaña sin «recordar» no se ve). */
function quienTieneSesion(ambito: AmbitoPush): string | null {
  if (ambito === 'panel') return usuarioDeLaSesion(typeof localStorage === 'undefined' ? null : localStorage);
  try {
    const crudo = localStorage.getItem('sb-portal-auth') ?? globalThis.sessionStorage?.getItem('sb-portal-auth') ?? 'null';
    return (JSON.parse(crudo) as { user?: { id?: string } } | null)?.user?.id ?? null;
  } catch { return null; }
}

/**
 * Se ha quitado de este navegador una sesión sin pasar por «Cerrar sesión» (revocada, caducada, cuenta borrada): ya no hay
 * con qué borrar la fila, así que se anula aquí. Solo lo de ESA cuenta y esa sesión, en su app. Una soltada (dueño vacío) se
 * queda, para recuperarla al volver.
 */
export async function soltarSinSesion(ambito: AmbitoPush, cerrada: { quien: string; sesion: string | null }): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    for (const reg of await navigator.serviceWorker.getRegistrations()) {
      if (!enAmbito(reg, ambito) || duenoDe(reg) !== cerrada.quien) continue;
      let apuntada: string | null = null;
      try { apuntada = localStorage.getItem(SESION + rutaDe(reg)); } catch { /* sin almacenamiento */ }
      if (apuntada && cerrada.sesion && apuntada !== cerrada.sesion) continue;
      const sub = await reg.pushManager?.getSubscription();
      if (sub) await anular(reg, sub);
    }
  } catch { /* los avisos nunca tumban la salida */ }
}

// Las salidas de cada app, para que las vean las demás pestañas.
const SALIDAS = 'tentare:push-salidas:';
export const salidasDe = (ambito: AmbitoPush): string | null => {
  try { return localStorage.getItem(SALIDAS + ambito); } catch { return null; }
};
export function anotarSalida(ambito: AmbitoPush): void {
  try { localStorage.setItem(SALIDAS + ambito, `${Date.now()}-${Math.random()}`); } catch { /* sin almacenamiento */ }
}
