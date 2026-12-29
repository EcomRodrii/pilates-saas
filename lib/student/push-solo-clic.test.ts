import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// Ninguna alumna pasa a recibir avisos sin haberlo pulsado: ni al pintar una pantalla ni al abrir la app.
const falso = (codigo: string) => `data:text/javascript,${encodeURIComponent(codigo)}`;
const jwt = (sub: string) => `x.${Buffer.from(JSON.stringify({ sub, session_id: `s-${sub}` })).toString('base64url')}.y`;
const DOBLES: Record<string, string> = {
  '@/lib/student/api-publica': falso(`export const portalAuthHeader = async () => ({ Authorization: 'Bearer ' + globalThis.token });`),
  '@/lib/db/supabase-portal': falso(`export const supabasePortal = {};`),
  '@/lib/nativo/puente': falso(`export const esAppNativa = () => false;`),
  '@/lib/student/push-nativo': falso(`export const activarPushNativo = 0, contextoPushNativo = 0, desactivarPushNativo = 0, renovarPushNativo = 0, cortarPushNativoAjeno = 0, soltarPushNativo = 0;`),
  '@/lib/student/sw-registro': falso(`export const scopeDe = (s) => '/portal/' + s + '/'; export const registroDelEstudio = async () => globalThis.reg;`),
};
registerHooks({ resolve: (e, c, sig) => (DOBLES[e] ? { url: DOBLES[e], shortCircuit: true } : sig(e, c)) });

const guardado = new Map<string, string>();
let anuladas = 0;
let registrada: boolean | 'sin-red' = false;
let pedidas: string[] = [];
const sub = { endpoint: 'https://push.test/1', toJSON: () => ({ endpoint: 'https://push.test/1' }), unsubscribe: async () => { anuladas++; return true; } };
const reg = { scope: 'https://t.test/portal/centro/', pushManager: { getSubscription: async () => sub } };
const Notification = { permission: 'granted' };
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: 'Android', platform: 'Linux', maxTouchPoints: 5, serviceWorker: { getRegistrations: async () => [reg] } } });
Object.assign(globalThis, {
  reg, token: jwt('ana'),
  window: { PushManager: {}, Notification, matchMedia: () => ({ matches: false }) },
  Notification,
  localStorage: { getItem: (k: string) => guardado.get(k) ?? null, setItem: (k: string, v: string) => void guardado.set(k, v), removeItem: (k: string) => void guardado.delete(k) },
  fetch: async (_url: string, init?: { method?: string }) => {
    pedidas.push(init?.method ?? 'GET');
    if (registrada === 'sin-red') throw new TypeError('sin red');
    return Response.json({ registrada });
  },
});
process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = 'clave';

const { contextoPushStudent, renovarSuscripcionPush } = await import('./push.ts');
const DUENO = 'tentare:push-dueno:/portal/centro/';
const empezar = (r: boolean | 'sin-red', permiso = 'granted') => { guardado.clear(); anuladas = 0; pedidas = []; registrada = r; Notification.permission = permiso; };
const altas = () => pedidas.filter((m) => m === 'POST').length;

test('permiso denegado: ni se pregunta ni se apunta', async () => {
  empezar(true, 'denied');
  assert.equal((await contextoPushStudent('centro', 'e1')).suscrita, false);
  await renovarSuscripcionPush('e1', 'centro');
  assert.deepEqual(pedidas, []);
});

test('suscrita en el servidor: sale encendida y se renueva', async () => {
  empezar(true);
  assert.equal((await contextoPushStudent('centro', 'e1')).suscrita, true);
  assert.equal(altas(), 0);
  await renovarSuscripcionPush('e1', 'centro');
  assert.equal(altas(), 1);
});

test('no registrada: sale apagada y ni la pantalla ni abrir la app la apuntan', async () => {
  empezar(false);
  guardado.set(DUENO, '');
  assert.equal((await contextoPushStudent('centro', 'e1')).suscrita, false);
  await renovarSuscripcionPush('e1', 'centro');
  assert.equal(altas(), 0);
  assert.equal(anuladas, 0);
});

test('sin dueño apuntado y el servidor dice que no es suya: se anula en el navegador (puede ser de otra cuenta)', async () => {
  empezar(false);
  await renovarSuscripcionPush('e1', 'centro');
  assert.equal(altas(), 0);
  assert.equal(anuladas, 1);
});

test('sin red: sale apagada y no se apunta ni se anula nada', async () => {
  empezar('sin-red');
  assert.equal((await contextoPushStudent('centro', 'e1')).suscrita, false);
  await renovarSuscripcionPush('e1', 'centro');
  assert.equal(altas(), 0);
  assert.equal(anuladas, 0);
});

test('quien salió con los avisos puestos los recupera al volver; otra cuenta, no', async () => {
  empezar(false);
  guardado.set(DUENO, '');
  guardado.set('tentare:push-soltada:/portal/centro/', 'ana');
  Object.assign(globalThis, { token: jwt('eva') });
  await renovarSuscripcionPush('e1', 'centro');
  assert.equal(altas(), 0);
  Object.assign(globalThis, { token: jwt('ana') });
  await renovarSuscripcionPush('e1', 'centro');
  assert.equal(altas(), 1);
});

test('los apagó ella: aunque el navegador siga suscrito, abrir la app no los enciende', async () => {
  empezar(true);
  guardado.set('tentare:avisos-apagados:centro', '1');
  await renovarSuscripcionPush('e1', 'centro');
  assert.equal(altas(), 0);
});

test('con los avisos apagados, lo que quedó de otra cuenta se anula igual', async () => {
  empezar(true);
  guardado.set('tentare:avisos-apagados:centro', '1');
  guardado.set(DUENO, 'otra');
  Object.assign(globalThis, { token: jwt('luz') });
  await renovarSuscripcionPush('e1', 'centro');
  assert.equal(anuladas, 1);
  assert.equal(altas(), 0);
});

test('sin poder saber quién ha entrado, no se apunta nada', async () => {
  empezar(false);
  Object.assign(globalThis, { token: 'ilegible' });
  await renovarSuscripcionPush('e1', 'centro');
  assert.equal(altas(), 0);
});
