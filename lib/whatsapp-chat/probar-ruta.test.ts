// «Probar conexión» con la ruta de verdad y `fetch` interceptado (Meta y Supabase falsos): no dice que funciona sin que Meta
// dé el número por conectado, y lo que solo se arregla reconectando lo dice.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { MENSAJE_FUERA_DEL_MOVIL, MENSAJE_SIN_CONEXION, MENSAJE_SIN_PERMISO, problemaDeConexion } from '../whatsapp-coexistencia.ts';

registerHooks({
  resolve(spec, ctx, next) {
    if (spec !== '@/lib/auth-server') return next(spec, ctx);
    const codigo = "export const verificarSesionStaff = async () => ({ studioId: 'est-a', rol: 'PROPIETARIO' });";
    return { url: `data:text/javascript,${encodeURIComponent(codigo)}`, shortCircuit: true };
  },
});

const VARIABLES = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'INTEGRACIONES_CLAVE_CIFRADO'];
const previas = Object.fromEntries(VARIABLES.map((v) => [v, process.env[v]]));
const fetchReal = globalThis.fetch;
let config: Record<string, string>;
let escrituras: Record<string, unknown>[] = [];
let lecturasDeEstado = 0;
let rellenos: string[] = [];
let activo = true;
let columna: string | null = null;
/** El número ya está apuntado en otra conexión: el índice único rechaza el relleno. */
let numeroDeOtro = false;
let estado: () => Response;
let POST: (req: never) => Promise<Response>;
let Peticion: new (url: string, init: RequestInit) => unknown;

const porMeta = (extra: Record<string, string> = {}) => ({ token: 'token-ficticio', phoneId: '222', wabaId: '111', conectadoEn: '1', coexistencia: 'no', ...extra });
const meta = (cuerpo: unknown, status = 200) => () => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });

before(async () => {
  Object.assign(process.env, {
    NEXT_PUBLIC_SUPABASE_URL: 'https://prueba.invalid', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'servicio',
    INTEGRACIONES_CLAVE_CIFRADO: Buffer.alloc(32, 7).toString('base64'),
  });
  globalThis.fetch = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
    const metodo = init?.method ?? 'GET';
    if (url.hostname === 'graph.facebook.com') {
      if (url.searchParams.get('fields')?.startsWith('status')) { lecturasDeEstado++; return estado(); }
      return meta({ id: '222', verified_name: 'Estudio ficticio' })();
    }
    assert.equal(url.hostname, 'prueba.invalid', 'esta prueba no sale a la red');
    if (metodo === 'PATCH') {
      const cuerpo = JSON.parse(String(init?.body)) as Record<string, unknown>;
      escrituras.push(cuerpo);
      if ('phone_number_id' in cuerpo && numeroDeOtro) {
        return meta({ code: '23505', message: 'duplicate key value violates unique constraint' }, 409)();
      }
      if ('phone_number_id' in cuerpo) {
        const casa = [...url.searchParams].every(([k, v]) => v === (
          k === 'studio_id' ? 'eq.est-a' : k === 'tipo' ? 'eq.WHATSAPP' : k === 'activo' ? `eq.${activo}`
          : k === 'config->>phoneId' ? `eq.${config.phoneId}` : k === 'phone_number_id' && columna === null ? 'is.null' : ''));
        if (casa) { columna = String(cuerpo.phone_number_id); rellenos.push(columna); }
      }
    }
    return meta([{ activo, id: 'intg-1', actualizado_en: 'v0', config }])();
  }) as typeof fetch;
  Peticion = (await import('next/server.js')).NextRequest as never;
  ({ POST } = (await import('../../app/api/integrations/whatsapp/probar/route.ts')) as never);
});
beforeEach(() => { escrituras = []; lecturasDeEstado = 0; rellenos = []; activo = true; columna = null; numeroDeOtro = false; });
after(() => {
  globalThis.fetch = fetchReal;
  for (const v of VARIABLES) if (previas[v] === undefined) delete process.env[v]; else process.env[v] = previas[v];
});

const probar = async () => {
  const res = await POST(new Peticion('https://prueba.invalid/api/integrations/whatsapp/probar', { method: 'POST' }) as never);
  return (await res.json()) as { ok: boolean; error?: string; reconectar?: boolean };
};
const salud = (error: string) => ({ estado: 'FALLANDO' as const, error, desde: null });

test('Meta lo da por conectado: funciona', async () => {
  config = porMeta(); estado = meta({ status: 'CONNECTED', is_on_biz_app: false });
  assert.equal((await probar()).ok, true);
});

for (const [caso, respuesta, mensaje] of [
  ['acceso retirado', meta({ error: { code: 131005 } }, 403), MENSAJE_SIN_PERMISO],
  ['token caducado', meta({ error: { code: 190 } }, 401), MENSAJE_SIN_PERMISO],
  ['número sin conexión', meta({ status: 'DISCONNECTED' }), MENSAJE_SIN_CONEXION],
  ['salió del móvil', meta({ status: 'CONNECTED', is_on_biz_app: false }), MENSAJE_FUERA_DEL_MOVIL],
] as const) {
  test(`${caso}: no dice que funciona, pide volver a conectar y no borra nada`, async () => {
    config = porMeta(mensaje === MENSAJE_FUERA_DEL_MOVIL ? { coexistencia: 'si' } : {}); estado = respuesta;
    const r = await probar();
    assert.deepEqual([r.ok, r.error, r.reconectar], [false, mensaje, true]);
    assert.ok(escrituras.some((e) => e.ultimo_error === mensaje));
    assert.ok(escrituras.every((e) => !('config' in e) && !('activo' in e)));
    assert.equal(problemaDeConexion(config, salud(mensaje))?.reconectar, true);
  });
}

test('límite de peticiones de Meta: no se sabe, y no manda reconectar', async () => {
  config = porMeta(); estado = meta({ error: { code: 130429 } }, 400);
  const r = await probar();
  assert.equal(r.ok, false);
  assert.ok(!r.reconectar);
  assert.match(r.error!, /No se ha podido comprobar/);
});

test('número limitado por Meta: no funciona, pero reconectar no lo arregla', async () => {
  config = porMeta(); estado = meta({ status: 'RATE_LIMITED' });
  const r = await probar();
  assert.deepEqual([r.ok, r.reconectar], [false, false]);
  assert.match(r.error!, /limitado/);
});

test('conexión pegada a mano (anterior): sigue como antes, sin mirar el estado', async () => {
  config = { token: 'token-ficticio', phoneId: '222' }; estado = meta({ status: 'DISCONNECTED' });
  assert.equal((await probar()).ok, true);
  assert.equal(lecturasDeEstado, 0);
});

test('PIN de dos pasos: el aviso trae el botón de volver a conectar', () => {
  const c = porMeta({ registroPendiente: '222|0', registroBloqueado: 'pin' });
  assert.equal(problemaDeConexion(c, { estado: 'SIN_PROBAR', error: null, desde: null })?.reconectar, true);
});

test('conexión anterior sin la columna del número: probarla la rellena, solo si está vacía y solo la de su estudio', async () => {
  config = { token: 'token-ficticio', phoneId: '222' }; estado = meta({ status: 'CONNECTED' });
  assert.equal((await probar()).ok, true);
  assert.deepEqual(rellenos, ['222']);
});

test('si la prueba falla no se apunta el número', async () => {
  config = porMeta(); estado = meta({ status: 'DISCONNECTED' });
  assert.equal((await probar()).ok, false);
  assert.deepEqual(rellenos, []);
});

for (const [caso, cambia] of [
  ['la desconectan', () => { activo = false; config = {}; }],
  ['cambian de número', () => { config = { ...config, phoneId: '333' }; }],
] as const) {
  test(`mientras se prueba ${caso}: no se apunta el número que ya no es`, async () => {
    config = porMeta(); estado = () => { cambia(); return meta({ status: 'CONNECTED' })(); };
    await probar();
    assert.deepEqual(rellenos, []);
  });
}

test('un número ya anotado no se reasigna', async () => {
  config = porMeta(); columna = '999'; estado = meta({ status: 'CONNECTED' });
  assert.equal((await probar()).ok, true);
  assert.deepEqual([rellenos, columna], [[], '999']);
});

test('alta por Meta anterior (sin fecha de conexión) desconectada: no dice que funciona', async () => {
  config = { token: 'token-ficticio', phoneId: '222', wabaId: '111' }; estado = meta({ status: 'DISCONNECTED' });
  const r = await probar();
  assert.deepEqual([r.ok, r.error, r.reconectar], [false, MENSAJE_SIN_CONEXION, true]);
  assert.equal(problemaDeConexion(config, salud(MENSAJE_SIN_CONEXION))?.reconectar, true);
});

for (const [caso, cuerpo] of [['sin estado', {}], ['UNKNOWN', { status: 'UNKNOWN' }], ['estado nuevo de Meta', { status: 'ALGO_NUEVO' }]] as const) {
  test(`${caso}: no se sabe; ni funciona ni manda reconectar`, async () => {
    config = porMeta(); estado = meta(cuerpo);
    const r = await probar();
    assert.deepEqual([r.ok, r.reconectar], [false, false]);
    assert.match(r.error!, /No se ha podido comprobar/);
    assert.deepEqual(rellenos, []);
  });
}

test('número ya apuntado en otra conexión: responde, pero avisa de que no habrá seguimiento de envíos y no lo reasigna', async () => {
  config = porMeta(); estado = meta({ status: 'CONNECTED', is_on_biz_app: false }); numeroDeOtro = true;
  const r = await probar() as { ok: boolean; aviso?: string };
  assert.deepEqual([r.ok, columna], [true, null]);
  assert.match(r.aviso!, /no podremos saber si tus mensajes llegan/);
  assert.doesNotMatch(r.aviso!, /est-/);
});

test('permiso retirado: una salud en verde por un aviso rezagado no lo tapa; probar con éxito lo quita', async () => {
  const marcada = porMeta({ permisoRetirado: '2026-12-26T00:00:00.000Z' });
  const enVerde = { estado: 'FUNCIONANDO' as const, error: null, desde: null };
  assert.equal(problemaDeConexion(marcada, enVerde as never)?.etiqueta, 'Sin permiso');
  config = marcada; estado = meta({ status: 'CONNECTED', is_on_biz_app: false });
  assert.equal((await probar()).ok, true);
  assert.ok(escrituras.some((e) => 'config' in e && (e.config as Record<string, string>).permisoRetirado === ''));
});

test('permiso recuperado en coexistencia con la sincronización sin pedir: la marca se quita aunque la prueba avise de eso', async () => {
  config = porMeta({ coexistencia: 'si', permisoRetirado: '2026-12-26T00:00:00.000Z' }); estado = meta({ status: 'CONNECTED', is_on_biz_app: true });
  const r = await probar() as { ok: boolean; permisoRecuperado?: boolean };
  assert.deepEqual([r.ok, r.permisoRecuperado], [false, true]);
  assert.ok(escrituras.some((e) => 'config' in e && (e.config as Record<string, string>).permisoRetirado === ''));
});

