import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// El circuito real de push-nativo.ts; solo se imitan el iPhone (puente) y la sesión.
const falso = (codigo: string) => `data:text/javascript,${encodeURIComponent(codigo)}`;
const DOBLES: Record<string, string> = {
  '@/lib/nativo/puente': falso(`export const permisoPushNativo = async () => 'granted';
    export const quitarPushNativo = async () => { globalThis.pasos.push('quitar-en-iphone'); };
    export const registrarPushNativo = async () => ({ token: 'abc' });
    export const datosRegistroToken = async (token) => ({ token, plataforma: 'ios', bundleId: 'app.tentare' });`),
  '@/lib/student/api-publica': falso(`export const portalAuthHeader = async () => ({ Authorization: 'Bearer a.eyJzdWIiOiJ5byJ9.c' });`),
  '@/lib/student/push-estado': new URL('./push-estado.ts', import.meta.url).href,
};
registerHooks({ resolve: (e, c, sig) => (DOBLES[e] ? { url: DOBLES[e], shortCircuit: true } : sig(e, c)) });

const guardado = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => guardado.get(k) ?? null,
    setItem: (k: string, v: string) => void guardado.set(k, v),
    removeItem: (k: string) => void guardado.delete(k),
  },
});

let altas = 0;
const pasos: string[] = [];
Object.assign(globalThis, { pasos });
const bajas: string[] = [];
let bajaSinRed: 'lanza' | 'cuelga' | null = null;
let bajaFalla = false;
globalThis.fetch = async (_url, o) => {
  if (o?.method === 'POST') { altas++; return Response.json({ endpoint: 'apns://app.tentare/abc' }); }
  if (o?.method === 'DELETE') {
    pasos.push('borrar-en-servidor');
    bajas.push((JSON.parse(String(o.body)) as { endpoint: string }).endpoint);
    if (bajaSinRed === 'lanza') throw new TypeError('sin red');
    if (bajaSinRed === 'cuelga') return new Promise<Response>(() => {});
  }
  if (o?.method === 'DELETE') return new Response('{}', { status: bajaFalla ? 500 : 200 });
  return Response.json({ registrada: false });
};

const push = await import('./push-nativo.ts');
const empezar = () => { guardado.clear(); altas = 0; bajaFalla = false; bajaSinRed = null; pasos.length = 0; bajas.length = 0; };

test('con el permiso concedido y sin registro, el iPhone se registra', async () => {
  empezar();
  await push.renovarPushNativo('estudio');
  assert.equal(altas, 1);
});

for (const falla of [false, true]) {
  test(`apagados en Tentare no se vuelve a registrar${falla ? ', aunque el servidor fallara al borrar' : ''}`, async () => {
    empezar();
    await push.activarPushNativo('estudio');
    bajaFalla = falla;
    await push.desactivarPushNativo();
    altas = 0;
    await push.renovarPushNativo('estudio');
    const contexto = await push.contextoPushNativo('estudio');
    assert.equal(altas, 0);
    assert.equal(contexto.suscrita, false);
    assert.equal(push.avisosNativosApagados(), true);
  });
}

test('activarlos otra vez a mano sí registra', async () => {
  empezar();
  await push.desactivarPushNativo();
  await push.activarPushNativo('estudio');
  assert.equal(altas, 1);
  assert.equal(push.avisosNativosApagados(), false);
});

test('al salir: se quita en el iPhone y se borra SOLO el registro de este aparato', async () => {
  empezar();
  await push.activarPushNativo('estudio');
  await push.soltarPushNativo();
  assert.deepEqual(pasos, ['quitar-en-iphone', 'borrar-en-servidor']);
  assert.deepEqual(bajas, ['apns://app.tentare/abc']);
  altas = 0;
  await push.renovarPushNativo('estudio');
  assert.equal(altas, 1, 'quien entra después lo recupera');
});

for (const fallo of ['lanza', 'cuelga'] as const) {
  test(`al salir sin red (la petición ${fallo}): el iPhone deja de recibir igual y cerrar sesión no se queda esperando`, async () => {
    empezar();
    await push.activarPushNativo('estudio');
    bajaSinRed = fallo;
    await push.soltarPushNativo(10);
    assert.equal(pasos[0], 'quitar-en-iphone');
  });
}

test('tras reinstalar no hay registro guardado: se quita en el iPhone y no se borra ninguna fila', async () => {
  empezar();
  await push.soltarPushNativo();
  assert.deepEqual(pasos, ['quitar-en-iphone']);
  assert.deepEqual(bajas, []);
});

test('si entra OTRA cuenta, el iPhone pasa a ella ya, sin esperar a la renovación diaria', async () => {
  empezar();
  guardado.set('tentare:push-nativo:endpoint', 'apns://app.tentare/abc');
  guardado.set('tentare:push-nativo:dueno', 'anterior');
  guardado.set('tentare:push-nativo:renovado', String(Date.now()));
  await push.renovarPushNativo('estudio');
  assert.equal(altas, 1);
});

test('salir sin red y entrar otra cuenta cuya alta falla: el iPhone deja APNs', async () => {
  empezar();
  guardado.set('tentare:push-nativo:endpoint', 'apns://app.tentare/abc');
  guardado.set('tentare:push-nativo:dueno', 'anterior');
  bajaSinRed = 'lanza';
  await push.soltarPushNativo(10);
  assert.equal(guardado.get('tentare:push-nativo:dueno'), 'anterior');
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response('{}', { status: 403 });
  pasos.length = 0;
  await push.renovarPushNativo('estudio');
  globalThis.fetch = original;
  assert.deepEqual(pasos, ['quitar-en-iphone']);
});

test('entra otra cuenta sin abrir ningún estudio: el iPhone sale de APNs; la misma cuenta, no', async () => {
  for (const [dueno, esperado] of [['anterior', ['quitar-en-iphone']], [null, ['quitar-en-iphone']], ['yo', []]] as const) {
    empezar();
    guardado.set('tentare:push-nativo:endpoint', 'apns://app.tentare/abc');
    if (dueno) guardado.set('tentare:push-nativo:dueno', dueno);
    pasos.length = 0;
    await push.cortarPushNativoAjeno('yo');
    assert.deepEqual(pasos, esperado, String(dueno));
  }
});

test('iPhone registrado antes (sin dueño) con alta fallida: sale de APNs sin esperar a mañana', async () => {
  empezar();
  guardado.set('tentare:push-nativo:endpoint', 'apns://app.tentare/abc');
  guardado.set('tentare:push-nativo:renovado', String(Date.now()));
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response('{}', { status: 403 });
  pasos.length = 0;
  await push.renovarPushNativo('estudio');
  globalThis.fetch = original;
  assert.deepEqual(pasos, ['quitar-en-iphone']);
});

test('un corte que coincide con el alta de la cuenta nueva no la deja fuera de APNs', async () => {
  empezar();
  guardado.set('tentare:push-nativo:endpoint', 'apns://app.tentare/abc');
  guardado.set('tentare:push-nativo:dueno', 'anterior');
  pasos.length = 0;
  // El corte llega con el alta a medias (el servidor aún no ha contestado).
  const original = globalThis.fetch;
  let contestar = () => {};
  const esperando = new Promise<void>((ok) => { contestar = ok; });
  let enElServidor = () => {};
  const llego = new Promise<void>((ok) => { enElServidor = ok; });
  globalThis.fetch = async (u, o) => { if (o?.method === 'POST') { enElServidor(); await esperando; } return original(u, o); };
  const alta = push.renovarPushNativo('estudio');
  await llego;
  const corte = push.cortarPushNativoAjeno('yo');
  contestar();
  await Promise.all([alta, corte]);
  globalThis.fetch = original;
  assert.deepEqual(pasos, []);
});

test('un alta colgada no retiene el corte de la cuenta anterior', async () => {
  empezar();
  guardado.set('tentare:push-nativo:endpoint', 'apns://app.tentare/abc');
  guardado.set('tentare:push-nativo:dueno', 'anterior');
  const original = globalThis.fetch;
  let enElServidor = () => {};
  const llego = new Promise<void>((ok) => { enElServidor = ok; });
  globalThis.fetch = async (u, o) => { if (o?.method === 'POST') { enElServidor(); return new Promise<Response>(() => {}); } return original(u, o); };
  void push.renovarPushNativo('estudio');
  await llego;
  pasos.length = 0;
  await push.cortarPushNativoAjeno('yo', 10);
  globalThis.fetch = original;
  assert.deepEqual(pasos, ['quitar-en-iphone']);
});
