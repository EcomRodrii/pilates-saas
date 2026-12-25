// Los avisos de la alumna DENTRO de la app de iOS: el mismo circuito que la web
// (`POST /api/notifications/subscribe`, misma tabla, mismo motor), pero el
// dispositivo se registra con su token de APNs en vez de con un service worker
// (lib/notifications/apns.ts). Las funciones de lib/student/push.ts pasan por
// aquí cuando `esAppNativa()`; la pantalla y sus estados no cambian.
//
// Sin 'use client': módulo de funciones, solo lo llaman componentes de cliente.

import { portalAuthHeader } from '@/lib/student/api-publica';
import { datosRegistroToken, permisoPushNativo, quitarPushNativo, registrarPushNativo } from '@/lib/nativo/puente';
import { usuarioDe } from '@/lib/notifications/push-dueno';
import { tocaRenovarPush, type ContextoPush } from '@/lib/student/push-estado';

/** Con qué sesión se habla con el servidor: la de la alumna, salvo en Tentare Manager, que pone la del equipo. */
let cabecerasDeSesion: () => Promise<Record<string, string>> = portalAuthHeader;
let agente = 'TentareApp iOS';
export function usarSesionDelEquipo(cabeceras: () => Promise<Record<string, string>>): void {
  cabecerasDeSesion = cabeceras;
  agente = 'TentareManager iOS';
}

/** El endpoint con el que el servidor guardó ESTE dispositivo (`apns://…`). Uno por app y aparato. */
const CLAVE_ENDPOINT = 'tentare:push-nativo:endpoint';
const CLAVE_RENOVADO = 'tentare:push-nativo:renovado';
/** De qué cuenta es la fila de este iPhone. No se borra al salir salvo que el servidor confirme la baja. */
const CLAVE_DUENO = 'tentare:push-nativo:dueno';
/** Los apagó ella desde la app: el permiso de iOS sigue concedido, pero no se la vuelve a registrar. */
const CLAVE_APAGADOS = 'tentare:push-nativo:apagados';

const leer = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const escribir = (k: string, v: string | null) => {
  try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* sin almacenamiento */ }
};

type Resultado = { ok: true } | { ok: false; motivo: 'unsupported' | 'denied' | 'sin-clave' | 'error'; detalle?: string };

/** El alta que está en marcha: un corte que llega a la vez decide DESPUÉS de ella, no encima. */
let altaEnCurso: Promise<unknown> = Promise.resolve();
function registrar(studioId: string): Promise<Resultado> {
  const alta = registrarYCortarSiFalla(studioId);
  altaEnCurso = alta.catch(() => {});
  return alta;
}

async function registrarYCortarSiFalla(studioId: string): Promise<Resultado> {
  const r = await intentarRegistro(studioId);
  const dueno = leer(CLAVE_DUENO);
  // No ha pasado a esta cuenta: el iPhone deja APNs para no entregar lo de la anterior.
  if (!r.ok && (!dueno || dueno !== usuarioDe(await cabecerasDeSesion()))) await quitarPushNativo();
  return r;
}

/** Sube cuando ella sale o apaga los avisos: un alta que ya iba en camino no vuelve a registrar el iPhone. */
let turno = 0;

/**
 * El iPhone solo está en APNs cuando la fila del servidor es de quien está dentro. Si no consta que ya lo sea, sale
 * de APNs, la fila cambia de cuenta y solo entonces vuelve a registrarse: un alta lenta, colgada o fallida deja el
 * aparato sin avisos, nunca con los de otra persona.
 */
async function intentarRegistro(studioId: string): Promise<Resultado> {
  try {
    const inicio = turno;
    const cabeceras = await cabecerasDeSesion();
    const usuario = usuarioDe(cabeceras);
    const sigue = async () => turno === inicio && usuarioDe(await cabecerasDeSesion()) === usuario;
    let r: Resultado;
    try {
      r = await pasosDeRegistro(studioId, cabeceras, sigue);
    } catch {
      r = SIN_REGISTRO;
    }
    // Termine como termine (bien, mal o sin respuesta), si ya salió, apagó o entró otra, el alta pudo cambiar la fila por
    // detrás de quien está ahora: se suelta y no consta como de nadie, para que la siguiente vaya por el camino seguro.
    if (await sigue()) return r;
    escribir(CLAVE_DUENO, null);
    escribir(CLAVE_RENOVADO, null);
    await quitarPushNativo();
    return { ok: false, motivo: 'error', detalle: 'ha cambiado la sesión' };
  } catch {
    return SIN_REGISTRO;
  }
}

const SIN_REGISTRO: Resultado = { ok: false, motivo: 'error', detalle: 'No se ha podido registrar este iPhone. Inténtalo de nuevo.' };

async function pasosDeRegistro(
  studioId: string, cabeceras: Record<string, string>, sigue: () => Promise<boolean>,
): Promise<Resultado> {
  const usuario = usuarioDe(cabeceras);
  const propia = !!usuario && leer(CLAVE_DUENO) === usuario;
  let guardado: string | null = null;
  if (!propia) {
    let token = leer(CLAVE_ENDPOINT)?.split('/').pop() || null;
    if (!token) {
      // Sin token conocido (primera vez o reinstalada) hay que pedirlo a Apple; se suelta antes de ir a la red.
      const t = await registrarPushNativo();
      if ('error' in t) return fallo(t.error);
      token = t.token;
    }
    await quitarPushNativo();
    // Desde aquí el servidor puede cambiar la fila aunque no nos llegue la respuesta: no consta como de nadie.
    escribir(CLAVE_DUENO, null);
    const alta = await guardarEnServidor(studioId, token, cabeceras, sigue);
    if (!alta.ok) return alta;
    guardado = token;
  }
  if (!(await sigue())) return SIN_REGISTRO; // quien llama lo suelta
  const t = await registrarPushNativo();
  if ('error' in t) return fallo(t.error);
  if (!(await sigue())) return SIN_REGISTRO;
  // El plugin lo entrega en mayúsculas y el servidor lo guarda en minúsculas.
  if (t.token.toLowerCase() !== guardado?.toLowerCase()) {
    const alta = await guardarEnServidor(studioId, t.token, cabeceras, sigue);
    if (!alta.ok) return alta;
  }
  escribir(CLAVE_RENOVADO, String(Date.now()));
  return { ok: true };
}

const fallo = (error: string): Resultado => ({ ok: false, motivo: error === 'permiso-denegado' ? 'denied' : 'error', detalle: error });

async function guardarEnServidor(
  studioId: string, token: string, cabeceras: Record<string, string>, sigue: () => Promise<boolean>,
): Promise<Resultado> {
  const nativo = await datosRegistroToken(token);
  if (!nativo) return { ok: false, motivo: 'error', detalle: 'sin identificador de la app' };
  const res = await fetch('/api/notifications/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...cabeceras },
    body: JSON.stringify({ studioId, nativo, userAgent: agente }),
  });
  const datos = (await res.json().catch(() => null)) as { endpoint?: string } | null;
  if (!res.ok || !datos?.endpoint) return { ok: false, motivo: 'error', detalle: `el servidor respondió ${res.status}` };
  escribir(CLAVE_ENDPOINT, datos.endpoint);
  // Una respuesta que llega tarde no apunta como dueña a quien ya no está.
  if (await sigue()) escribir(CLAVE_DUENO, usuarioDe(cabeceras));
  return { ok: true };
}

/**
 * Ha entrado `usuario` y el registro de este iPhone no consta como suyo (de otra cuenta, o anterior a
 * apuntar el dueño): sale de APNs, que funciona sin red. Al abrir la app de su estudio se registra de nuevo.
 */
export async function cortarPushNativoAjeno(usuario: string, esperaMs = ESPERA_BAJA_MS): Promise<void> {
  // Con plazo: un alta colgada no puede dejar entregando lo de la otra cuenta.
  let plazo: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([altaEnCurso, new Promise<void>((ok) => { plazo = setTimeout(ok, esperaMs); })]);
  clearTimeout(plazo);
  if (!leer(CLAVE_ENDPOINT) || leer(CLAVE_DUENO) === usuario) return;
  escribir(CLAVE_RENOVADO, null);
  await quitarPushNativo();
}

/** Si los apagó en este iPhone, nada los enciende solo: solo ella, a mano. */
export const avisosNativosApagados = () => leer(CLAVE_APAGADOS) === '1';

/** `sinRespuesta`: hay un registro y no se ha podido preguntar por él. `suscrita: false` no significa entonces «apagados». */
export async function contextoPushNativo(studioId?: string): Promise<ContextoPush & { sinRespuesta: boolean }> {
  const inicio = turno;
  const permiso = await permisoPushNativo();
  let suscrita = false;
  let sinRespuesta = false;
  const endpoint = leer(CLAVE_ENDPOINT);
  if (permiso === 'granted' && endpoint && !avisosNativosApagados()) {
    try {
      const res = await fetch(`/api/notifications/subscribe?endpoint=${encodeURIComponent(endpoint)}`, { headers: await cabecerasDeSesion() });
      const d = (await res.json().catch(() => null)) as { registrada?: boolean } | null;
      // El permiso de iOS no prueba que exista un registro válido en el servidor.
      suscrita = res.ok && d?.registrada === true;
      sinRespuesta = !res.ok;
      // Si mientras contestaba ha salido, los ha apagado o ha empezado el kiosco, no se vuelve a registrar.
      if (res.ok && !suscrita && studioId && turno === inicio) suscrita = (await registrar(studioId)).ok;
    } catch {
      suscrita = false;
      sinRespuesta = true;
    }
  }
  // Dentro de la app no hay «instálala» ni clave VAPID que falte: es la app.
  return { permiso, esIOS: true, esStandalone: true, hayClave: true, suscrita, sinRespuesta };
}

export function activarPushNativo(studioId: string): Promise<Resultado> {
  escribir(CLAVE_APAGADOS, null);
  return registrar(studioId);
}

async function borrarEnServidor(endpoint: string): Promise<boolean> {
  try {
    const res = await fetch('/api/notifications/subscribe', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', ...(await cabecerasDeSesion()) },
      body: JSON.stringify({ endpoint }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Ella apaga los avisos de este dispositivo (el permiso de iOS no se retira desde aquí). Primero sale de APNs, que
 * funciona sin red: si después falla el servidor, aquí ya no llega nada y la fila la retira él cuando Apple la rechace.
 */
export async function desactivarPushNativo(): Promise<boolean> {
  escribir(CLAVE_APAGADOS, '1');
  turno++;
  const fuera = await quitarPushNativo();
  const endpoint = leer(CLAVE_ENDPOINT);
  if (!endpoint) return true;
  const ok = await borrarEnServidor(endpoint);
  // Sin la marca local, la renovación diaria no lo vuelve a encender.
  if (ok) escribir(CLAVE_ENDPOINT, null);
  return ok || fuera;
}

/** Cerrar sesión no espera más que esto a la red. */
const ESPERA_BAJA_MS = 5000;

/**
 * Al cerrar sesión: este aparato (y solo este) deja de recibir los avisos de esa cuenta. Primero se
 * quita de APNs en el propio iPhone, que funciona sin red; después se borra su fila en el servidor.
 * Se recuerda que aquí estaban activados, como en la web: quien entre después los recupera sin que
 * se le vuelva a preguntar. Tras reinstalar no se conoce el token anterior y no se borra ninguna
 * fila: esa la retira el servidor cuando Apple la rechaza.
 */
export async function soltarPushNativo(esperaMs = ESPERA_BAJA_MS): Promise<void> {
  turno++;
  escribir(CLAVE_RENOVADO, null);
  await quitarPushNativo();
  const endpoint = leer(CLAVE_ENDPOINT);
  if (!endpoint) return;
  let plazo: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    borrarEnServidor(endpoint).then((borrada) => { if (borrada) escribir(CLAVE_DUENO, null); }),
    new Promise<void>((ok) => { plazo = setTimeout(ok, esperaMs); }),
  ]);
  clearTimeout(plazo);
}

/**
 * Con el permiso de iOS concedido, registra este iPhone si aún no lo está (aceptar
 * el diálogo, por sí solo, no lo registraba) y después renueva el token como mucho
 * una vez al día. Nunca pregunta, y respeta si ella los apagó.
 */
export async function renovarPushNativo(studioId: string): Promise<void> {
  const inicio = turno;
  if (avisosNativosApagados() || (await permisoPushNativo()) !== 'granted') return;
  const auth = await cabecerasDeSesion();
  if (!auth.Authorization) return;
  const dueno = leer(CLAVE_DUENO);
  // Otra cuenta, o sin dueño apuntado: se registra ya, no mañana.
  if (leer(CLAVE_ENDPOINT) && dueno && dueno === usuarioDe(auth)) {
    const ultima = Number(leer(CLAVE_RENOVADO) ?? 'NaN');
    if (!tocaRenovarPush(Number.isFinite(ultima) ? ultima : null, Date.now())) return;
  }
  if (turno !== inicio) return; // ha salido, los ha apagado o ha empezado el kiosco mientras se miraba
  await registrar(studioId).catch(() => undefined);
}
