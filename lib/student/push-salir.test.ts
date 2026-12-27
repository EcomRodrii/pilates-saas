import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';

// `soltarPushDeLaCuenta` de verdad; se imitan el iPhone, la sesión y la baja en el servidor.
const falso = (codigo: string) => `data:text/javascript,${encodeURIComponent(codigo)}`;
const DOBLES: Record<string, string> = {
  '@/lib/nativo/puente': falso(`export const esAppNativa = () => globalThis.nativa;`),
  '@/lib/student/api-publica': falso(`export const portalAuthHeader = async () => { globalThis.pasos?.push('cabecera-que-avisa'); return {}; };`),
  '@/lib/db/supabase-portal': falso(`export const supabasePortal = { auth: { getSession: async () => ({ data: { session: { access_token: 'a.eyJzdWIiOiJ5byJ9.c' } } }) } };`),
  '@/lib/notifications/push-client': falso(`export const confirmarSuscripcion = 0, esIOS = 0, esStandalone = 0, estadoPermiso = 0, pushSoportado = 0, suscripcionRegistradaEnServidor = 0, urlBase64ToUint8Array = 0, altaSeguida = 0, antesDelAlta = 0;
    export const soltarDispositivoEnServidor = (_h, _a, plazoMs) => { globalThis.plazoBaja = plazoMs; return globalThis.bajaWeb(); };`),
  '@/lib/student/push-estado': falso(`export const tocaRenovarPush = 0;`),
  '@/lib/student/push-nativo': falso(`export const activarPushNativo = 0, contextoPushNativo = 0, desactivarPushNativo = 0, renovarPushNativo = 0;
    export const cortarPushNativoAjeno = async (usuario) => { globalThis.pasos.push('cortar:' + usuario); };
    export const soltarPushNativo = async () => { globalThis.pasos.push('nativo'); };`),
};
registerHooks({ resolve: (e, c, sig) => (DOBLES[e] ? { url: DOBLES[e], shortCircuit: true } : sig(e, c)) });

const pasos: string[] = [];
const almacen: Record<string, unknown> = {};
Object.defineProperty(almacen, 'removeItem', { value: (k: string) => void delete almacen[k] });
const g = Object.assign(globalThis, {
  pasos, nativa: false, localStorage: almacen,
  bajaWeb: async (): Promise<void> => { pasos.push('web'); },
});

const { alEntrarEnClientes, soltarPushDeLaCuenta } = await import('./push.ts');

test('en la app de iOS va por el circuito nativo', async () => {
  pasos.length = 0; g.nativa = true;
  await soltarPushDeLaCuenta();
  assert.deepEqual(pasos, ['nativo']);
});

test('en la web se da de baja este navegador y se olvida la marca de renovación de todos los estudios', async () => {
  pasos.length = 0; g.nativa = false;
  Object.assign(almacen, { 'tentare:push-renovado:a': '1', 'tentare:push-renovado:b': '1', otra: '1' });
  await soltarPushDeLaCuenta();
  assert.deepEqual(pasos, ['web']);
  assert.deepEqual(Object.keys(almacen), ['otra']);
});

test('sin red (la baja no contesta) cerrar sesión no se queda esperando', async () => {
  g.nativa = false;
  g.bajaWeb = () => new Promise<void>(() => {});
  await soltarPushDeLaCuenta(10);
});

test('la entrada de la app («Salir», «Entrar con otra cuenta») suelta los avisos antes de cerrar', () => {
  const pagina = readFileSync(new URL('../../app/app/page.tsx', import.meta.url), 'utf8');
  const salir = pagina.slice(pagina.indexOf('const salir = async'));
  const suelta = salir.indexOf('soltarPushDeLaCuenta()');
  assert.ok(suelta > 0 && suelta < salir.indexOf('signOut('));
});

test('entrar no pide la cabecera que avisa de «otra cuenta»: en /reservar relanzaba la comprobación sin fin', async () => {
  pasos.length = 0; g.nativa = true;
  await alEntrarEnClientes();
  assert.deepEqual(pasos, ['cortar:yo']);
});

test('en la web la baja en el servidor tiene un plazo corto: quien sale sigue en pantalla mientras tanto', async () => {
  g.nativa = false; g.bajaWeb = async () => {};
  await soltarPushDeLaCuenta();
  assert.equal((globalThis as unknown as { plazoBaja: number }).plazoBaja, 1000);
});
