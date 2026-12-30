'use client';

// Avisos push en la app de la alumna.
//
// `lib/notifications/push-client.ts` ya sabe suscribir un dispositivo, pero
// registra `/sw.js` SIN scope. La app registra el suyo acotado a
// `/portal/<slug>/` (components/student/RegistroSW.tsx) precisamente para que
// el SW no controle también el panel y la landing; un segundo registro sin
// scope desharía eso. Aquí se reutiliza el registro acotado y se manda la
// suscripción al MISMO endpoint que usa el panel: misma tabla
// `push_subscription`, misma clave VAPID, mismo motor. No hay un segundo
// sistema de push.

import { portalAuthHeader } from '@/lib/student/api-publica';
import { supabasePortal } from '@/lib/db/supabase-portal';
import { altaSeguida, antesDelAlta, esIOS, esStandalone, estadoPermiso, pushSoportado, soltarDispositivoEnServidor, suscripcionRegistradaEnServidor, urlBase64ToUint8Array } from '@/lib/notifications/push-client';
import { tocaRenovarPush, type ContextoPush } from '@/lib/student/push-estado';
import { anotarDueno, anular, duenoDe, entraAhora, reconciliarPush, usuarioDe, sesionDeCabeceras, soltadaPor } from '@/lib/notifications/push-dueno';
import { registroDelEstudio, scopeDe } from '@/lib/student/sw-registro';
import { esAppNativa } from '@/lib/nativo/puente';
import { activarPushNativo, contextoPushNativo, desactivarPushNativo, cortarPushNativoAjeno, renovarPushNativo, soltarPushNativo } from '@/lib/student/push-nativo';

export type ResultadoPush =
  | { ok: true }
  | { ok: false; motivo: 'unsupported' | 'denied' | 'sin-clave' | 'error'; detalle?: string };

// Un service worker puede no llegar a activarse (desarrollo, o registro fallido). Un interruptor que se queda en
// «activando…» para siempre es peor que un error: se acota.
function conPlazo<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('el service worker no ha arrancado a tiempo')), ms);
    p.then((v) => { clearTimeout(t); res(v); }, (e) => { clearTimeout(t); rej(e); });
  });
}

async function registroActivo(slug: string): Promise<ServiceWorkerRegistration | null> {
  const scope = scopeDe(slug);
  let reg = await registroDelEstudio(navigator.serviceWorker, slug);
  if (!reg) {
    // En producción RegistroSW ya lo ha hecho al montar la app; en desarrollo no
    // se registra (cachearía el HTML de Next). Registrarlo aquí bajo demanda con
    // el mismo fichero y el mismo scope no duplica nada.
    try {
      reg = await navigator.serviceWorker.register('/sw.js', { scope });
    } catch {
      return null;
    }
  }
  // Se espera a ESTE registro: `serviceWorker.ready` puede ser el de la portada.
  const obrero = reg.installing ?? reg.waiting;
  if (!reg.active && obrero) {
    await conPlazo(new Promise<void>((ok) => {
      obrero.addEventListener('statechange', () => { if (obrero.state === 'activated') ok(); });
    }), 10_000);
  }
  return reg;
}

/**
 * Lo que sabemos de los avisos en ESTE dispositivo: el navegador Y el servidor.
 * `suscrita` solo es true si las dos cosas son ciertas. En la web SOLO pregunta:
 * pintar una pantalla no da de alta a nadie.
 */
export async function contextoPushStudent(slug: string, studioId?: string): Promise<ContextoPush> {
  // Dentro de la app de iOS no hay service worker: el aparato va por APNs.
  if (esAppNativa()) return contextoPushNativo(studioId);
  const permiso = estadoPermiso();
  let suscrita = false;
  if (permiso === 'granted') {
    try {
      const reg = await registroDelEstudio(navigator.serviceWorker, slug);
      const sub = await reg?.pushManager.getSubscription();
      suscrita = !!sub && (await suscripcionRegistradaEnServidor(sub.endpoint, portalAuthHeader)) === true;
    } catch {
      suscrita = false;
    }
  }
  return {
    permiso,
    esIOS: esIOS(),
    esStandalone: esStandalone(),
    hayClave: !!process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY,
    suscrita,
  };
}

/** Al cerrar sesión: este dispositivo deja de recibir los avisos de esta cuenta. */
export async function soltarPushStudent(): Promise<void> {
  if (esAppNativa()) { await soltarPushNativo(); return; }
  await soltarDispositivoEnServidor(portalAuthHeader, 'alumna');
  // La próxima cuenta que entre aquí tiene que volver a registrar el dispositivo
  // sin esperar 24 h a la renovación diaria. En todos los estudios: la baja los suelta todos.
  olvidarRenovaciones();
}

function olvidarRenovaciones(): void {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(claveRenovado(''))) localStorage.removeItem(k);
  } catch { /* sin almacenamiento */ }
}

/**
 * Al cerrar la cuenta de Tentare (app global, sin estudio): lo mismo para este dispositivo. En la
 * web se borra la suscripción de este navegador; los demás dispositivos de la cuenta no se tocan.
 * No espera a la red más de `esperaMs`. En la web son plazos cortos: quien sale sigue en
 * pantalla mientras tanto, y si el servidor no contesta se anula en el navegador.
 */
export async function soltarPushDeLaCuenta(esperaMs?: number): Promise<void> {
  if (esAppNativa()) { await soltarPushNativo(esperaMs); return; }
  // Se olvida la marca de renovación de todos, para que quien entre después
  // vuelva a registrar este navegador sin esperar 24 h.
  olvidarRenovaciones();
  let plazo: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([soltarDispositivoEnServidor(portalAuthHeader, 'alumna', 1000), new Promise<void>((ok) => { plazo = setTimeout(ok, esperaMs ?? 2500); })]);
  clearTimeout(plazo);
}

// ── «Los apagué yo» ─────────────────────────────────────────────────────────
//
// Apagar los avisos deja el permiso del dispositivo concedido, y «permiso sin
// suscripción» es justo el estado en que Inicio ofrece «Activa los avisos». Sin
// recordar que fue ELLA quien los apagó, la tarjeta volvía a salir al instante
// y la alumna acababa harta del propio interruptor. Local al dispositivo: es
// una decisión de este aparato, y activarlos de nuevo la borra.
const claveApagados = (slug: string) => `tentare:avisos-apagados:${slug}`;

export function avisosApagadosAposta(slug: string): boolean {
  try { return localStorage.getItem(claveApagados(slug)) === '1'; } catch { return false; }
}
function marcarApagados(slug: string, apagados: boolean) {
  try {
    if (apagados) localStorage.setItem(claveApagados(slug), '1');
    else localStorage.removeItem(claveApagados(slug));
  } catch { /* sin almacenamiento: solo se pierde el recuerdo */ }
}

/** Pide permiso, se suscribe con el SW acotado y guarda la suscripción en el servidor. */
export async function activarPushStudent(studioId: string, slug: string): Promise<ResultadoPush> {
  const r = await activarSinMarca(studioId, slug);
  if (r.ok) marcarApagados(slug, false);
  return r;
}

async function activarSinMarca(studioId: string, slug: string): Promise<ResultadoPush> {
  if (esAppNativa()) return activarPushNativo(studioId);
  if (!pushSoportado()) return { ok: false, motivo: 'unsupported' };
  const clave = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!clave) return { ok: false, motivo: 'sin-clave' };

  const antes = antesDelAlta('alumna');
  try {
    // La llamada al permiso ocurre antes de cualquier espera de red o del SW.
    const permiso = await Notification.requestPermission();
    if (permiso !== 'granted') return { ok: false, motivo: 'denied' };
    const reg = await registroActivo(slug);
    if (!reg) return { ok: false, motivo: 'error', detalle: 'no se ha podido registrar el service worker' };
    // Una suscripción previa con OTRA clave VAPID hace que subscribe() lance
    // InvalidStateError: se cancela antes (mismo cuidado que en el panel).
    const previa = await reg.pushManager.getSubscription();
    if (previa) { try { await previa.unsubscribe(); } catch { /* da igual */ } }
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(clave) as BufferSource,
    });
    const cabeceras = await portalAuthHeader();
    const res = await altaSeguida(reg, sub, antes, usuarioDe(cabeceras), portalAuthHeader, () => fetch('/api/notifications/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...cabeceras },
      body: JSON.stringify({ studioId, subscription: sub.toJSON(), userAgent: navigator.userAgent }),
    }));
    if (!res) return { ok: false, motivo: 'error', detalle: 'se ha cerrado la sesión mientras se activaban' };
    if (!res.ok) {
      // Si el servidor no la ha guardado, el navegador no puede quedarse
      // suscrito: la pantalla diría «activado» y no llegaría nunca nada.
      try { await sub.unsubscribe(); } catch { /* da igual */ }
      return { ok: false, motivo: 'error', detalle: `el servidor respondió ${res.status}` };
    }
    anotarDueno(reg, usuarioDe(cabeceras), sesionDeCabeceras(cabeceras));
    return { ok: true };
  } catch (e) {
    return { ok: false, motivo: 'error', detalle: e instanceof Error ? `${e.name}: ${e.message}` : String(e) };
  }
}

/** Borra la suscripción del servidor y del navegador. `false` si el servidor no la ha borrado. */
export async function desactivarPushStudent(slug: string): Promise<boolean> {
  const ok = await desactivarSinMarca(slug);
  // Aunque el servidor haya fallado, ella ha dicho que no: no se le vuelve a ofrecer.
  marcarApagados(slug, true);
  return ok;
}

async function desactivarSinMarca(slug: string): Promise<boolean> {
  if (esAppNativa()) return desactivarPushNativo();
  if (!pushSoportado()) return true;
  try {
    const reg = await registroDelEstudio(navigator.serviceWorker, slug);
    const sub = await reg?.pushManager.getSubscription();
    if (!sub) return true;
    const res = await fetch('/api/notifications/subscribe', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', ...(await portalAuthHeader()) },
      body: JSON.stringify({ endpoint: sub.endpoint }),
    });
    // Se cancela en el navegador aunque el servidor haya fallado: una fila
    // huérfana la limpia el motor al recibir 410; una suscripción viva sin
    // fila sería el caso contrario, y ese no se limpia solo.
    await sub.unsubscribe();
    return res.ok;
  } catch {
    return false;
  }
}

const claveRenovado = (slug: string) => `tentare:push-renovado:${slug}`;

/** Fuera lo que no sea de quien ha entrado (lib/notifications/push-dueno.ts). */
async function soltarLoAjeno(usuario: string, auth: Record<string, string>, propia?: string): Promise<void> {
  if (!entraAhora('alumna', auth)) return;
  await reconciliarPush(usuario, (endpoint) => suscripcionRegistradaEnServidor(endpoint, async () => auth), propia, 'alumna', sesionDeCabeceras(auth));
}

/** Para las entradas de clientes sin app de estudio (/reservar, /app). */
export async function alEntrarEnClientes(): Promise<void> {
  // La sesión, sin `portalAuthHeader`: ese avisa de «otra cuenta», en /reservar eso
  // relanza a quien nos llama y la pantalla se quedaba cargando sin fin.
  const { data: { session } } = await supabasePortal.auth.getSession();
  const auth: Record<string, string> = session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {};
  const usuario = usuarioDe(auth);
  if (!usuario) return;
  if (esAppNativa()) await cortarPushNativoAjeno(usuario);
  else await soltarLoAjeno(usuario, auth);
}

/** La marca es de UNA cuenta (`usuaria|hora`): la de otra no vale. */
function ultimaRenovacion(slug: string, usuario: string | null): number | null {
  try {
    const [de, hora] = (localStorage.getItem(claveRenovado(slug)) ?? '').split('|');
    return de === (usuario ?? '') && hora ? Number(hora) : null;
  } catch { return null; }
}

/**
 * Al abrir la app, vuelve a mandar al servidor la suscripción de ESTE
 * dispositivo, como mucho una vez al día, y SOLO si esta cuenta ya la tenía
 * (apuntada aquí, soltada por ella al salir o registrada en el servidor): que el
 * navegador esté suscrito no da de alta a quien no lo ha pedido. El servidor, al recibirla, retira
 * las viejas del mismo dispositivo.
 *
 * Solo con el permiso YA concedido: aquí nunca se pregunta nada. Y nunca se
 * cancela una suscripción que existe: en iPhone, volver a suscribirse sin un
 * toque de la alumna puede fallar, y la dejaría sin avisos.
 */
export async function renovarSuscripcionPush(studioId: string, slug: string): Promise<void> {
  if (esAppNativa()) {
    await alEntrarEnClientes().catch(() => {});
    if (!avisosApagadosAposta(slug)) await renovarPushNativo(studioId);
    return;
  }
  if (!pushSoportado() || estadoPermiso() !== 'granted') return;
  if (!process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY) return;
  const antes = antesDelAlta('alumna');
  try {
    const auth = await portalAuthHeader();
    // Sin sesión el servidor no sabría de quién es: no hay nada que renovar.
    const usuario = usuarioDe(auth);
    if (!auth.Authorization) return;
    const reg = await registroDelEstudio(navigator.serviceWorker, slug);
    // Antes de mirar la marca diaria: al cambiar de cuenta no se espera a mañana.
    // La de este estudio sin dueño apuntado se reasigna abajo; las de otros
    // estudios que no sean suyas se anulan.
    // Con los avisos apagados no se va a renovar, pero lo de otra cuenta se suelta igual.
    const apagados = avisosApagadosAposta(slug);
    if (usuario) await soltarLoAjeno(usuario, auth, apagados ? undefined : (await reg?.pushManager.getSubscription())?.endpoint);
    if (!reg || apagados || !tocaRenovarPush(ultimaRenovacion(slug, usuario), Date.now())) return;
    // Sin suscripción NO se rehace: con el permiso concedido, eso es que ella
    // apagó los avisos de este dispositivo, y volver a suscribirla sería
    // desobedecerla.
    const sub = await reg.pushManager.getSubscription();
    if (!sub) return;
    const teniaAqui = !!usuario && (duenoDe(reg) === usuario || soltadaPor(reg) === usuario);
    const enServidor = teniaAqui || await suscripcionRegistradaEnServidor(sub.endpoint, async () => auth);
    if (enServidor !== true) {
      // Sin dueño apuntado y el servidor dice que no es suya: puede ser de la cuenta anterior. Sin respuesta, no se toca.
      if (enServidor === false && duenoDe(reg) === null) await anular(reg, sub);
      return;
    }
    const res = await altaSeguida(reg, sub, antes, usuario, portalAuthHeader, () => fetch('/api/notifications/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth },
      body: JSON.stringify({ studioId, subscription: sub.toJSON(), userAgent: navigator.userAgent }),
    })).catch(() => null);
    if (res?.ok) {
      anotarDueno(reg, usuario, sesionDeCabeceras(auth));
      try { localStorage.setItem(claveRenovado(slug), `${usuario ?? ''}|${Date.now()}`); } catch { /* da igual */ }
    }
  } catch {
    // Renovar es un extra: si falla, la próxima vez que abra la app se reintenta.
  }
}
