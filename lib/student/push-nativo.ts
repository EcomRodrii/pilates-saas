// Los avisos de la alumna DENTRO de la app de iOS: el mismo circuito que la web
// (`POST /api/notifications/subscribe`, misma tabla, mismo motor), pero el
// dispositivo se registra con su token de APNs en vez de con un service worker
// (lib/notifications/apns.ts). Las funciones de lib/student/push.ts pasan por
// aquí cuando `esAppNativa()`; la pantalla y sus estados no cambian.
//
// Sin 'use client': módulo de funciones, solo lo llaman componentes de cliente.

import { portalAuthHeader } from '@/lib/student/api-publica';
import { datosRegistroToken, permisoPushNativo, registrarPushNativo } from '@/lib/nativo/puente';
import { tocaRenovarPush, type ContextoPush } from '@/lib/student/push-estado';

/** El endpoint con el que el servidor guardó ESTE dispositivo (`apns://…`). Uno por app y aparato. */
const CLAVE_ENDPOINT = 'tentare:push-nativo:endpoint';
const CLAVE_RENOVADO = 'tentare:push-nativo:renovado';
/** Los apagó ella desde la app: el permiso de iOS sigue concedido, pero no se la vuelve a registrar. */
const CLAVE_APAGADOS = 'tentare:push-nativo:apagados';

const leer = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const escribir = (k: string, v: string | null) => {
  try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* sin almacenamiento */ }
};

type Resultado = { ok: true } | { ok: false; motivo: 'unsupported' | 'denied' | 'sin-clave' | 'error'; detalle?: string };

/** Registra el token en APNs y lo guarda en el servidor para ESTE estudio. */
async function registrar(studioId: string): Promise<Resultado> {
  try {
    const t = await registrarPushNativo();
    if ('error' in t) return { ok: false, motivo: t.error === 'permiso-denegado' ? 'denied' : 'error', detalle: t.error };
    const nativo = await datosRegistroToken(t.token);
    if (!nativo) return { ok: false, motivo: 'error', detalle: 'sin identificador de la app' };
    const res = await fetch('/api/notifications/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await portalAuthHeader()) },
      body: JSON.stringify({ studioId, nativo, userAgent: 'TentareApp iOS' }),
    });
    const datos = (await res.json().catch(() => null)) as { endpoint?: string } | null;
    if (!res.ok || !datos?.endpoint) return { ok: false, motivo: 'error', detalle: `el servidor respondió ${res.status}` };
    escribir(CLAVE_ENDPOINT, datos.endpoint);
    escribir(CLAVE_RENOVADO, String(Date.now()));
    return { ok: true };
  } catch {
    return { ok: false, motivo: 'error', detalle: 'No se ha podido registrar este iPhone. Inténtalo de nuevo.' };
  }
}

/** Si los apagó en este iPhone, nada los enciende solo: solo ella, a mano. */
export const avisosNativosApagados = () => leer(CLAVE_APAGADOS) === '1';

export async function contextoPushNativo(studioId?: string): Promise<ContextoPush> {
  const permiso = await permisoPushNativo();
  let suscrita = false;
  const endpoint = leer(CLAVE_ENDPOINT);
  if (permiso === 'granted' && endpoint && !avisosNativosApagados()) {
    try {
      const res = await fetch(`/api/notifications/subscribe?endpoint=${encodeURIComponent(endpoint)}`, { headers: await portalAuthHeader() });
      const d = (await res.json().catch(() => null)) as { registrada?: boolean } | null;
      // El permiso de iOS no prueba que exista un registro válido en el servidor.
      suscrita = res.ok && d?.registrada === true;
      if (res.ok && !suscrita && studioId) suscrita = (await registrar(studioId)).ok;
    } catch {
      suscrita = false;
    }
  }
  // Dentro de la app no hay «instálala» ni clave VAPID que falte: es la app.
  return { permiso, esIOS: true, esStandalone: true, hayClave: true, suscrita };
}

export function activarPushNativo(studioId: string): Promise<Resultado> {
  escribir(CLAVE_APAGADOS, null);
  return registrar(studioId);
}

async function borrarEnServidor(endpoint: string): Promise<boolean> {
  try {
    const res = await fetch('/api/notifications/subscribe', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', ...(await portalAuthHeader()) },
      body: JSON.stringify({ endpoint }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Ella apaga los avisos de este dispositivo (el permiso de iOS no se retira desde aquí). */
export async function desactivarPushNativo(): Promise<boolean> {
  escribir(CLAVE_APAGADOS, '1');
  const endpoint = leer(CLAVE_ENDPOINT);
  if (!endpoint) return true;
  const ok = await borrarEnServidor(endpoint);
  // Sin la marca local, la renovación diaria no lo vuelve a encender.
  if (ok) escribir(CLAVE_ENDPOINT, null);
  return ok;
}

/**
 * Al cerrar sesión: este aparato deja de recibir los avisos de esa cuenta. Se
 * borra en el servidor pero se recuerda que aquí estaban activados, como en la
 * web: quien entre después los recupera sin que se le vuelva a preguntar.
 */
export async function soltarPushNativo(): Promise<void> {
  const endpoint = leer(CLAVE_ENDPOINT);
  if (endpoint) await borrarEnServidor(endpoint);
  escribir(CLAVE_RENOVADO, null);
}

/**
 * Con el permiso de iOS concedido, registra este iPhone si aún no lo está (aceptar
 * el diálogo, por sí solo, no lo registraba) y después renueva el token como mucho
 * una vez al día. Nunca pregunta, y respeta si ella los apagó.
 */
export async function renovarPushNativo(studioId: string): Promise<void> {
  if (avisosNativosApagados() || (await permisoPushNativo()) !== 'granted') return;
  if (leer(CLAVE_ENDPOINT)) {
    const ultima = Number(leer(CLAVE_RENOVADO) ?? 'NaN');
    if (!tocaRenovarPush(Number.isFinite(ultima) ? ultima : null, Date.now())) return;
  }
  if (!(await portalAuthHeader()).Authorization) return;
  await registrar(studioId).catch(() => undefined);
}
