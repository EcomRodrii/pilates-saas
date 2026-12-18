import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// El circuito real de push-nativo.ts; solo se imitan el iPhone (puente) y la sesión.
const falso = (codigo: string) => `data:text/javascript,${encodeURIComponent(codigo)}`;
const DOBLES: Record<string, string> = {
  '@/lib/nativo/puente': falso(`export const permisoPushNativo = async () => 'granted';
    export const registrarPushNativo = async () => ({ token: 'abc' });
    export const datosRegistroToken = async (token) => ({ token, plataforma: 'ios', bundleId: 'app.tentare' });`),
  '@/lib/student/api-publica': falso(`export const portalAuthHeader = async () => ({ Authorization: 'Bearer x' });`),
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
let bajaFalla = false;
globalThis.fetch = async (_url, o) => {
  if (o?.method === 'POST') { altas++; return Response.json({ endpoint: 'apns://app.tentare/abc' }); }
  if (o?.method === 'DELETE') return new Response('{}', { status: bajaFalla ? 500 : 200 });
  return Response.json({ registrada: false });
};

const push = await import('./push-nativo.ts');
const empezar = () => { guardado.clear(); altas = 0; bajaFalla = false; };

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
