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
 * Con `usuario` dentro: anula en este navegador TODAS las suscripciones que no
 * consten como suyas, de las dos apps, aunque la otra cuenta siga con sesión.
 * Los roles y estudios de una misma cuenta comparten id y se quedan.
 * `sigueSiendoSuya` resuelve las que no tienen dueño apuntado: solo un `true`
 * las salva (volver a activarlas es un toque; entregar lo ajeno no se deshace).
 * `omitir`: la que quien llama va a reasignar a continuación.
 */
export async function reconciliarPush(
  usuario: string, sigueSiendoSuya: (endpoint: string) => Promise<boolean | null>, omitir?: string,
): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    for (const reg of await navigator.serviceWorker.getRegistrations()) {
      const dueno = duenoDe(reg);
      if (dueno === usuario || dueno === '') continue;
      const sub = await reg.pushManager?.getSubscription();
      if (!sub) continue;
      if (dueno !== null) { await anular(reg, sub); continue; }
      if (sub.endpoint === omitir) continue;
      const suya = await sigueSiendoSuya(sub.endpoint);
      // Mientras se preguntaba, un alta puede haberla hecho suya: no se pisa.
      if (duenoDe(reg) !== null) continue;
      if (suya === true) anotarDueno(reg, usuario);
      else await anular(reg, sub);
    }
  } catch { /* los avisos nunca tumban la entrada */ }
}

// Quién entró por última vez EN ESTA PESTAÑA, por app. Al volver el foco, Supabase
// repite `SIGNED_IN` con la misma cuenta: eso no es entrar, y contarlo dejaba que
// una pestaña vieja quitara los avisos de quien entró después.
const entradas = new Map<AmbitoPush, string>();
export function entraAhora(ambito: AmbitoPush, usuario: string): boolean {
  if (entradas.get(ambito) === usuario) return false;
  entradas.set(ambito, usuario);
  return true;
}
/** Cerró la sesión o caducó: la próxima vez vuelve a ser una entrada. */
export const olvidarEntrada = (ambito: AmbitoPush) => { entradas.delete(ambito); };
