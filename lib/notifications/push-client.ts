// ─────────────────────────────────────────────────────────────────────────────
// Notification Engine — Web Push en el navegador (PR2).
// Registra el Service Worker, pide permiso, se suscribe con la clave pública
// VAPID y guarda la suscripción en el servidor. En iPhone requiere que la PWA
// esté INSTALADA (Añadir a pantalla de inicio) y iOS 16.4+.
// ─────────────────────────────────────────────────────────────────────────────

import type { ContextoPush } from '../student/push-estado.ts';
import { senalConLimite } from '../senal-con-limite.ts';
import { esDeOtraPestana } from '../db/cerrar-aqui.ts';
import { anotarDueno, anotarSalida, anotarSoltada, anular, duenoDe, enAmbito, entraAhora, reconciliarPush, salidasDe, sesionDeCabeceras, soltadaPor, usuarioDe, type AmbitoPush } from './push-dueno.ts';

type Headers = () => Promise<Record<string, string>>;

export function pushSoportado(): boolean {
  return typeof window !== 'undefined'
    && 'serviceWorker' in navigator
    && 'PushManager' in window
    && 'Notification' in window;
}

export function estadoPermiso(): NotificationPermission | 'unsupported' {
  if (!pushSoportado()) return 'unsupported';
  return Notification.permission;
}

export function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
  return arr;
}

export type ResultadoActivar =
  | { ok: true }
  | { ok: false; motivo: 'unsupported' | 'denied' | 'sin-clave' | 'error'; detalle?: string };

// Activa las notificaciones push en ESTE dispositivo.
export async function activarPush(studioId: string, getHeaders: Headers): Promise<ResultadoActivar> {
  if (!pushSoportado()) return { ok: false, motivo: 'unsupported' };
  const clave = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!clave) return { ok: false, motivo: 'sin-clave' };

  const antes = antesDelAlta('panel');
  const permiso = await Notification.requestPermission();
  if (permiso !== 'granted') return { ok: false, motivo: 'denied' };

  try {
    const reg = await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
    // Si ya había una suscripción (posiblemente con OTRA clave VAPID de un intento
    // anterior), se cancela antes: subscribe() con distinta applicationServerKey
    // lanza InvalidStateError y el registro nunca llegaba al servidor.
    const previa = await reg.pushManager.getSubscription();
    if (previa) { try { await previa.unsubscribe(); } catch { /* da igual */ } }
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(clave) as BufferSource,
    });
    const cabeceras = await getHeaders();
    const res = await altaSeguida(reg, sub, antes, usuarioDe(cabeceras), getHeaders, () => fetch('/api/notifications/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...cabeceras },
      body: JSON.stringify({ studioId, subscription: sub.toJSON(), userAgent: navigator.userAgent }),
    }));
    if (!res) return { ok: false, motivo: 'error', detalle: 'se ha cerrado la sesión mientras se activaban' };
    if (!res.ok) return { ok: false, motivo: 'error', detalle: `el servidor respondió ${res.status}` };
    anotarDueno(reg, usuarioDe(cabeceras), sesionDeCabeceras(cabeceras));
    return { ok: true };
  } catch (e) {
    return { ok: false, motivo: 'error', detalle: e instanceof Error ? `${e.name}: ${e.message}` : String(e) };
  }
}

// Desactiva en este dispositivo (cancela la suscripción y la borra del servidor).
export async function desactivarPush(getHeaders: Headers): Promise<void> {
  if (!pushSoportado()) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      await fetch('/api/notifications/subscribe', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', ...(await getHeaders()) },
        body: JSON.stringify({ endpoint: sub.endpoint }),
      });
      await sub.unsubscribe();
    }
  } catch { /* best-effort */ }
}

// iPhone/iPad: Web Push solo funciona si la PWA está INSTALADA (Añadir a inicio)
// e iOS 16.4+. En una pestaña normal de Safari, PushManager no existe, así que
// `pushSoportado()` da false y no se distingue de "navegador incompatible". Estas
// dos permiten mostrar la pista de "Añadir a inicio" solo cuando de verdad aplica.
export function esIOS(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent)
    // iPadOS moderno se presenta como Mac; se distingue por el táctil.
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function esStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(display-mode: standalone)').matches === true
    || (navigator as unknown as { standalone?: boolean }).standalone === true;
}

// ── Estado VERDADERO de los avisos en este dispositivo ──────────────────────
//
// Antes la pantalla decía «activados» con solo mirar `Notification.permission`:
// permiso concedido no es suscripción, y suscripción del navegador no es fila en
// el servidor. Las tres cosas tienen que ser verdad a la vez.

/** `true`/`false` = respuesta del servidor; `null` = no se pudo preguntar (sin red). */
export async function suscripcionRegistradaEnServidor(endpoint: string, getHeaders: Headers): Promise<boolean | null> {
  try {
    const res = await fetch(`/api/notifications/subscribe?endpoint=${encodeURIComponent(endpoint)}`, { headers: { ...(await getHeaders()) } });
    if (!res.ok) return null;
    return ((await res.json()) as { registrada?: boolean }).registrada === true;
  } catch { return null; }
}

// Cerrar sesión con un alta a medias la dejaba viva: el `POST` llegaba después del `DELETE`. Cada salida cuenta aquí
// (lo que empezó antes ya no se manda ni se apunta) y espera a las altas que ya iban de camino.
let salidas = 0;
const altasEnVuelo = new Set<Promise<unknown>>();
const ahoraMismo = (ambito: AmbitoPush) => ({ aqui: salidas, fuera: salidasDe(ambito) });
const ambitoDe = (reg: { scope: string } | null | undefined): AmbitoPush => (reg && enAmbito(reg, 'alumna') ? 'alumna' : 'panel');

/** Se toma ANTES de empezar un alta: lo que salga después la invalida. */
export const antesDelAlta = (ambito: AmbitoPush) => ahoraMismo(ambito);

/**
 * Las altas que no pasan por `confirmarSuscripcion` (activar a mano, la alumna), con las mismas reglas al salir.
 * `null` = entretanto se ha salido o ha entrado otra cuenta: no se apunta. Si nadie más la va a borrar, se anula aquí.
 */
export async function altaSeguida<T>(
  reg: ServiceWorkerRegistration, sub: PushSubscription, antes: ReturnType<typeof ahoraMismo>,
  mio: string | null, quienAhora: Headers, enviar: () => Promise<T>,
): Promise<T | null> {
  const ambito = ambitoDe(reg);
  if (salidas !== antes.aqui || salidasDe(ambito) !== antes.fuera) return null;
  let terminar = () => {};
  const alta = new Promise<void>((ok) => { terminar = ok; });
  altasEnVuelo.add(alta);
  try {
    const res = await enviar();
    // En esta pestaña, `soltarDispositivoEnServidor` está esperando a esta alta para borrar detrás.
    if (salidas !== antes.aqui) return null;
    if (salidasDe(ambito) !== antes.fuera || usuarioDe(await quienAhora()) !== mio) {
      await anular(reg, sub);
      return null;
    }
    return res;
  } finally {
    terminar();
    altasEnVuelo.delete(alta);
  }
}

/** Vuelve a mandar al servidor una suscripción que el navegador ya tiene. */
export async function registrarSuscripcionEnServidor(studioId: string, sub: PushSubscription, getHeaders: Headers): Promise<boolean> {
  const antes = salidas;
  let terminar = () => {};
  let alta: Promise<void> | null = null;
  try {
    const cabeceras = await getHeaders();
    if (salidas !== antes) return false;
    alta = new Promise<void>((ok) => { terminar = ok; });
    altasEnVuelo.add(alta);
    const res = await fetch('/api/notifications/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...cabeceras },
      body: JSON.stringify({ studioId, subscription: sub.toJSON(), userAgent: navigator.userAgent }),
    });
    return res.ok;
  } catch { return false; } finally {
    terminar();
    if (alta) altasEnVuelo.delete(alta);
  }
}

/**
 * Lo que sabe el navegador Y el servidor. Si el navegador está suscrito pero el
 * servidor no lo sabe, se intenta repararlo en el acto: con el permiso ya dado no
 * hace falta preguntar nada. Solo si la reparación falla se dice «sin activar».
 */
export async function confirmarSuscripcion(
  reg: ServiceWorkerRegistration | null | undefined, studioId: string | null, getHeaders: Headers, antes = ahoraMismo(ambitoDe(reg)),
): Promise<boolean> {
  let sub: PushSubscription | null = null;
  try { sub = (await reg?.pushManager.getSubscription()) ?? null; } catch { sub = null; }
  if (!sub) return false;
  const mio = usuarioDe(await getHeaders());
  const enServidor = await suscripcionRegistradaEnServidor(sub.endpoint, getHeaders);
  if (enServidor === null || salidas !== antes.aqui || salidasDe(ambitoDe(reg)) !== antes.fuera) return false; // No afirmar «activado» sin poder verificarlo.
  if (!enServidor && !(studioId && await registrarSuscripcionEnServidor(studioId, sub, getHeaders))) return false;
  const cabeceras = await getHeaders();
  const usuario = usuarioDe(cabeceras);
  // Salir en esta pestaña ya espera al alta y la borra. De otra pestaña, o de otra cuenta entrando, no se entera nadie más:
  // si mientras tanto ha pasado, la fila puede haber llegado tarde y se anula aquí, salvo que ya sea de quien entró.
  if (salidas !== antes.aqui) return false;
  if (salidasDe(ambitoDe(reg)) !== antes.fuera || usuario !== mio) {
    if (reg && !enServidor && [null, '', mio].includes(duenoDe(reg))) await anular(reg, sub);
    return false;
  }
  if (reg) anotarDueno(reg, usuario, sesionDeCabeceras(cabeceras));
  return true;
}

/** Al entrar en el panel o Manager: fuera las suscripciones que dejó otra cuenta. */
export async function reconciliarPushPanel(token: string): Promise<void> {
  const cabeceras = { Authorization: `Bearer ${token}` };
  const usuario = usuarioDe(cabeceras);
  if (usuario && entraAhora('panel', cabeceras)) await reconciliarPush(usuario, (endpoint) => suscripcionRegistradaEnServidor(endpoint, async () => cabeceras), undefined, 'panel', sesionDeCabeceras(cabeceras));
}

/**
 * Quien cerró sesión aquí con los avisos puestos y vuelve a entrar los recupera sin pasar por Configuración: al salir se
 * borró su fila y el navegador siguió suscrito. No se apuntan a otra cuenta (no los ha pedido) ni a quien los apagó
 * (apagarlos quita la suscripción).
 */
export async function reapuntarPushPanel(studioId: string, getHeaders: Headers): Promise<void> {
  if (estadoPermiso() !== 'granted') return;
  const antes = ahoraMismo('panel');
  try {
    const [reg, usuario] = await Promise.all([navigator.serviceWorker.getRegistration(), getHeaders().then(usuarioDe)]);
    if (!reg || !usuario || soltadaPor(reg) !== usuario) return;
    await confirmarSuscripcion(reg, studioId, getHeaders, antes);
  } catch { /* se reintenta al volver a abrir el panel */ }
}

/** Contexto para el PANEL (service worker de scope raíz). */
export async function contextoPushPanel(studioId: string, getHeaders: Headers): Promise<ContextoPush> {
  const permiso = estadoPermiso();
  let suscrita = false;
  if (permiso === 'granted') {
    try { suscrita = await confirmarSuscripcion(await navigator.serviceWorker.getRegistration(), studioId, getHeaders); } catch { suscrita = false; }
  }
  return { permiso, esIOS: esIOS(), esStandalone: esStandalone(), hayClave: !!process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, suscrita };
}

/**
 * Para pintar el interruptor de Manager en el navegador: SOLO pregunta. A diferencia de `contextoPushPanel`, no apunta en
 * el servidor una suscripción que el navegador ya tenga: darse de alta es cosa de quien pulsa.
 */
export async function contextoPushSinAlta(getHeaders: Headers): Promise<ContextoPush> {
  const permiso = estadoPermiso();
  let suscrita = false;
  if (permiso === 'granted') {
    try {
      const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
      suscrita = !!sub && (await suscripcionRegistradaEnServidor(sub.endpoint, getHeaders)) === true;
    } catch { suscrita = false; }
  }
  return { permiso, esIOS: esIOS(), esStandalone: esStandalone(), hayClave: !!process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, suscrita };
}

/**
 * Al cerrar sesión: este dispositivo deja de recibir los avisos de esa cuenta.
 * Se borra la fila del servidor y la suscripción del navegador se conserva, para
 * no volver a pedir permiso. Si el servidor no la borra (sin red, sesión ya
 * muerta), se anula en el navegador. Hay que llamarla ANTES de `signOut`.
 */
export async function soltarDispositivoEnServidor(getHeaders: Headers, ambito: AmbitoPush = 'panel', plazoMs = 4000): Promise<void> {
  if (!pushSoportado()) return;
  salidas += 1;
  anotarSalida(ambito);
  try {
    const hasta = Date.now() + plazoMs;
    // Con plazo también esto: con la sesión caducada, leerla espera a renovarla, y sin red eso no acababa. Sin cabeceras
    // se anula en el navegador, y ya: hacerlo más tarde sería quitárselos a quien entre después.
    let plazo: ReturnType<typeof setTimeout> | undefined;
    const cabeceras = await Promise.race([
      getHeaders().catch((): Record<string, string> => ({})),
      new Promise<Record<string, string>>((ok) => { plazo = setTimeout(() => ok({}), plazoMs); }),
    ]);
    clearTimeout(plazo);
    const usuario = usuarioDe(cabeceras);
    // Pestaña atrasada: esas cabeceras son de quien entró después. `signOut` tampoco le va a cerrar la sesión.
    if (esDeOtraPestana(usuario, ambito)) return;
    // Primero que lleguen las altas en camino, para borrar detrás de ellas. La que no llega en el plazo ya no se puede
    // borrar con certeza: se anula en el navegador, y con eso da igual lo que acabe guardando el servidor.
    let tope: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([Promise.allSettled(altasEnVuelo), new Promise<void>((ok) => { tope = setTimeout(ok, Math.max(0, hasta - Date.now())); })]);
    clearTimeout(tope);
    const colgada = altasEnVuelo.size > 0;
    // A la vez: con la red colgada, en serie cada registro esperaba su plazo entero.
    await Promise.all((await navigator.serviceWorker.getRegistrations()).map(async (reg) => {
      try {
        const sub = await reg.pushManager.getSubscription();
        if (!sub) return;
        const borrada = !colgada && !!cabeceras.Authorization && await fetch('/api/notifications/subscribe', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json', ...cabeceras },
          body: JSON.stringify({ endpoint: sub.endpoint }),
          signal: senalConLimite(Math.max(1, hasta - Date.now())),
        }).then((r) => r.ok, () => false);
        // Lo de la otra app (panel ↔ alumna) puede ser de otra cuenta: solo si consta que es suyo.
        if (!enAmbito(reg, ambito) && !(usuario && duenoDe(reg) === usuario)) return;
        if (borrada) anotarSoltada(reg, usuario);
        else await anular(reg, sub);
      } catch { /* uno no puede dejar sin soltar a los demás */ }
    }));
  } catch { /* cerrar sesión no puede depender de esto */ }
}

/**
 * Lo mismo desde el widget de reservas, que comparte la sesión del portal. En la
 * web de un estudio (otro origen) no hace nada: los registros y la ruta serían suyos.
 * Va aquí, y no con `lib/student/push`, porque el bundle del widget no puede arrastrar Next.
 */
export async function soltarPushDelPortal(baseUrl: string, token: () => Promise<string | undefined>): Promise<void> {
  if (typeof location === 'undefined' || (baseUrl && new URL(baseUrl, location.href).origin !== location.origin)) return;
  // Quien sale sigue en pantalla mientras tanto: plazos cortos, y si el servidor
  // no contesta se anula en el navegador.
  let plazo: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([soltarDispositivoEnServidor(async (): Promise<Record<string, string>> => {
    const t = await token();
    return t ? { Authorization: `Bearer ${t}` } : {};
  }, 'alumna', 1000), new Promise<void>((ok) => { plazo = setTimeout(ok, 2500); })]);
  clearTimeout(plazo);
}
