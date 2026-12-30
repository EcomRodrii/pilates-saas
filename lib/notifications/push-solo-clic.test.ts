import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { contextoPushSinAlta, reapuntarPushPanel } from './push-client.ts';

// Nadie pasa a recibir avisos sin haberlo pulsado: mirar el estado o reanudar no da de alta un navegador ya suscrito.
const guardado = new Map<string, string>();
const sub = { endpoint: 'https://push.test/1', toJSON: () => ({ endpoint: 'https://push.test/1' }) };
const reg = { scope: 'https://t.test/', pushManager: { getSubscription: async () => sub } };
let registrada = false;
const pedidas: string[] = [];
const Notification = { permission: 'granted' };
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: 'Android', platform: 'Linux', maxTouchPoints: 5, serviceWorker: { getRegistration: async () => reg } } });
Object.assign(globalThis, {
  window: { PushManager: {}, Notification, matchMedia: () => ({ matches: false }) },
  Notification,
  localStorage: { getItem: (k: string) => guardado.get(k) ?? null, setItem: (k: string, v: string) => { guardado.set(k, v); }, removeItem: (k: string) => { guardado.delete(k); } },
  fetch: async (_url: string, init?: { method?: string }) => {
    pedidas.push(init?.method ?? 'GET');
    return new Response(JSON.stringify({ registrada }), { status: 200 });
  },
});
const jwt = `x.${Buffer.from(JSON.stringify({ sub: 'u-1', session_id: 's-1' })).toString('base64url')}.y`;
const cabeceras = async () => ({ Authorization: `Bearer ${jwt}` });

test('abrir Ajustes o Avisos solo pregunta: una suscripción sin apuntar sale apagada y no se da de alta', async () => {
  pedidas.length = 0;
  registrada = false;
  assert.equal((await contextoPushSinAlta(cabeceras)).suscrita, false);
  assert.deepEqual(pedidas, ['GET']);
  registrada = true;
  assert.equal((await contextoPushSinAlta(cabeceras)).suscrita, true);
});

test('reanudar (salir del kiosco) no apunta a quien no los tenía en este dispositivo', async () => {
  pedidas.length = 0;
  registrada = false;
  await reapuntarPushPanel('centro', cabeceras);
  assert.deepEqual(pedidas, []);
});

test('Manager usa esas dos, no la que apunta sola', () => {
  const fuente = readFileSync(new URL('../gestion/avisos-dispositivo.ts', import.meta.url), 'utf8');
  assert.match(fuente, /contexto: \(\) => contextoPushSinAlta\(cabeceras\)/);
  assert.doesNotMatch(fuente, /contextoPushPanel/);
});

test('«Tipos de aviso» también solo pregunta', () => {
  const fuente = readFileSync(new URL('../../components/notifications/notification-preferences.tsx', import.meta.url), 'utf8');
  assert.match(fuente, /contextoPushSinAlta\(getHeaders\)/);
  assert.doesNotMatch(fuente, /contextoPushPanel|confirmarSuscripcion/);
});
