// Coexistencia con Meta y Supabase simulados: desconexión desde el móvil, descarte de contactos e historial, y las dos
// sincronizaciones. Las cargas siguen los ejemplos de la documentación de Meta, con datos ficticios.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';

const VARIABLES = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'META_APP_SECRET', 'INTEGRACIONES_CLAVE_CIFRADO', 'WHATSAPP_COEX_SYNC', 'WHATSAPP_RESERVAS_ACTIVO'];
const previas = Object.fromEntries(VARIABLES.map((v) => [v, process.env[v]]));
const fetchReal = globalThis.fetch;
type Fila = { id: string; studio_id: string; tipo: string; activo: boolean; actualizado_en: string; config: Record<string, string> };
let filas: Fila[] = [];
let peticiones: string[] = [];
let sincronizaciones: string[] = [];
let respuestaSync: () => Response;
let fallaEscritura = false;
let fallaLectura = false;
let estadoDeNumero: (phoneId: string) => Response;
let POST: (req: never) => Promise<Response>;
let Peticion: new (url: string, init: RequestInit) => unknown;

const conexion = (studio: string, waba: string, extra: Record<string, string> = {}): Fila => ({
  id: `intg-${studio}`, studio_id: studio, tipo: 'WHATSAPP', activo: true, actualizado_en: 'v0',
  config: { token: `token-ficticio-${studio}`, phoneId: `99${waba}`, wabaId: waba, ...extra },
});
const enCoexistencia = () => ({ coexistencia: 'si', conectadoEn: String(Date.now() - 60_000) });
const descifrada = async (f: Fila) => {
  const { descifrarConfigIntegracion } = await import('../integraciones/config-cifrada.ts');
  const { clavesDelEntorno } = await import('../integraciones/cifrado-credenciales.ts');
  return descifrarConfigIntegracion(f.studio_id, 'WHATSAPP', f.config, clavesDelEntorno()).config;
};

function webhook(field: string, value: unknown, entry: Record<string, unknown> = { id: '111', time: Math.floor(Date.now() / 1000) }) {
  const raw = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ ...entry, changes: [{ field, value }] }] });
  const firma = `sha256=${createHmac('sha256', 'secreto-de-prueba').update(raw).digest('hex')}`;
  return POST(new Peticion('https://prueba.invalid/api/webhooks/whatsapp', { method: 'POST', body: raw, headers: { 'x-hub-signature-256': firma } }) as never);
}
const quitado = (waba: string) => ({ event: 'PARTNER_REMOVED', waba_info: { waba_id: waba }, disconnection_info: { reason: 'PRIMARY_INACTIVITY', initiated_by: 'SYSTEM' } });

before(async () => {
  Object.assign(process.env, {
    NEXT_PUBLIC_SUPABASE_URL: 'https://prueba.invalid', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'servicio',
    META_APP_SECRET: 'secreto-de-prueba', INTEGRACIONES_CLAVE_CIFRADO: Buffer.alloc(32, 7).toString('base64'),
  });
  globalThis.fetch = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
    const metodo = init?.method ?? 'GET';
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
    if (url.hostname === 'graph.facebook.com') {
      if (metodo === 'GET') return estadoDeNumero(url.pathname.split('/').pop()!);
      assert.ok(url.pathname.endsWith('/smb_app_data'), url.pathname);
      sincronizaciones.push((JSON.parse(String(init?.body)) as { sync_type: string }).sync_type);
      return respuestaSync();
    }
    assert.equal(url.hostname, 'prueba.invalid', 'esta prueba no sale a la red');
    peticiones.push(`${metodo} ${url.pathname} ${String(init?.body ?? '')}`);
    if (!url.pathname.endsWith('/integraciones')) return json([]);
    if (fallaLectura && metodo === 'GET' && url.searchParams.get('select')?.startsWith('id,')) return json({ message: 'caída' }, 500);
    const casan = filas.filter((f) => [...url.searchParams].every(([k, v]) => {
      if (k === 'select') return true;
      if (k === 'config->>desconectadoMeta') return v === 'is.null' && f.config.desconectadoMeta === undefined;
      const valor = k === 'config->>wabaId' ? f.config.wabaId : (f as unknown as Record<string, unknown>)[k];
      return `eq.${String(valor)}` === v;
    }));
    if (metodo === 'PATCH') {
      if (fallaEscritura) return json({ message: 'caída' }, 500);
      for (const f of casan) Object.assign(f, JSON.parse(String(init?.body)));
    }
    return json(structuredClone(casan));
  }) as typeof fetch;
  Peticion = (await import('next/server.js')).NextRequest as never;
  ({ POST } = (await import('../../app/api/webhooks/whatsapp/route.ts')) as never);
});
beforeEach(() => {
  peticiones = []; sincronizaciones = []; fallaEscritura = false; fallaLectura = false;
  estadoDeNumero = () => Response.json({ error: { code: 100, error_subcode: 33 } }, { status: 400 });
  delete process.env.WHATSAPP_COEX_SYNC;
  respuestaSync = () => Response.json({ messaging_product: 'whatsapp', request_id: 'req-1' });
});
after(() => {
  globalThis.fetch = fetchReal;
  for (const v of VARIABLES) if (previas[v] === undefined) delete process.env[v]; else process.env[v] = previas[v];
});

test('contactos e historial: 200 sin leer ni escribir nada en la base de datos', async () => {
  filas = [conexion('est-a', '111', enCoexistencia())];
  const metadata = { phone_number_id: '99111' };
  assert.equal((await webhook('history', { metadata, history: [{ threads: [{ id: '34600000000' }] }] })).status, 200);
  assert.equal((await webhook('smb_app_state_sync', { metadata, state_sync: [{ contact: { full_name: 'Ficticia' } }] })).status, 200);
  assert.deepEqual(peticiones, []);
});

test('desconexión desde el móvil: apaga los envíos de ESA conexión y repetirlo no cambia nada', async () => {
  filas = [conexion('est-a', '111', enCoexistencia()), conexion('est-b', '222', enCoexistencia())];
  assert.equal((await webhook('account_update', quitado('111'), { id: '555', time: Math.floor(Date.now() / 1000) })).status, 200);
  const { whatsappDelEstudio } = await import('../whatsapp-estudio.ts');
  assert.equal(whatsappDelEstudio({ activo: true, config: await descifrada(filas[0]) }), null);
  assert.ok(whatsappDelEstudio({ activo: true, config: await descifrada(filas[1]) }));
  const escrituras = () => peticiones.filter((p) => p.startsWith('PATCH')).length;
  const antes = escrituras();
  await webhook('account_update', quitado('111'), { id: '555', time: Math.floor(Date.now() / 1000) });
  assert.equal(escrituras(), antes);
});

test('ACCOUNT_OFFBOARDED (la cuenta va en la entrada) desconecta; ACCOUNT_RECONNECTED no reactiva', async () => {
  filas = [conexion('est-a', '111', enCoexistencia())];
  await webhook('account_update', { event: 'ACCOUNT_OFFBOARDED' });
  await webhook('account_update', { event: 'ACCOUNT_RECONNECTED' });
  assert.equal((await descifrada(filas[0])).desconectadoMeta, 'ACCOUNT_OFFBOARDED');
});

test('no toca conexiones anteriores ni a mano, ni avisos viejos tras volver a conectar', async () => {
  filas = [conexion('est-manual', '111'), conexion('est-sin-marca', '111', { coexistencia: 'si' })];
  await webhook('account_update', quitado('111'));
  // Sin móvil en uso, el aviso propio de coexistencia no le toca (la retirada de acceso, sí: prueba de abajo).
  filas.push(conexion('est-sin-movil', '444', { coexistencia: 'no', conectadoEn: '1' }));
  await webhook('account_update', { event: 'ACCOUNT_OFFBOARDED' }, { id: '444', time: Math.floor(Date.now() / 1000) });
  filas.push(conexion('est-reconectada', '333', enCoexistencia()));
  await webhook('account_update', quitado('333'), { id: '555', time: Math.floor(Date.now() / 1000) - 3600 });
  assert.deepEqual(peticiones.filter((p) => p.startsWith('PATCH')), []);
});

test('desconectado: un estado rezagado no vuelve a anotar salud correcta', async () => {
  filas = [conexion('est-a', '111', { ...enCoexistencia(), desconectadoMeta: 'CHANGE_NUMBER' })];
  (filas[0] as unknown as Record<string, unknown>).phone_number_id = '99111';
  await webhook('messages', { metadata: { phone_number_id: '99111' }, statuses: [{ id: 'wamid.1', status: 'delivered' }] });
  assert.deepEqual(peticiones.filter((p) => p.startsWith('PATCH') && p.includes('ultimo_ok_en')), []);
});

test('si no se puede escribir, 503 para que Meta lo repita', async () => {
  filas = [conexion('est-a', '111', enCoexistencia())];
  fallaEscritura = true;
  assert.equal((await webhook('account_update', quitado('111'))).status, 503);
});

test('sincronización apagada de serie: ni una llamada', async () => {
  filas = [conexion('est-a', '111', enCoexistencia())];
  const { sincronizarCoexistencia } = await import('../whatsapp-coexistencia-servidor.ts');
  await sincronizarCoexistencia('est-a');
  assert.deepEqual(sincronizaciones, []);
});

test('autorizada: pide contactos e historial UNA vez y solo del estudio de la lista', async () => {
  process.env.WHATSAPP_COEX_SYNC = 'estudios:est-a';
  filas = [conexion('est-a', '111', enCoexistencia()), conexion('est-b', '222', enCoexistencia())];
  const { sincronizarCoexistencia } = await import('../whatsapp-coexistencia-servidor.ts');
  await Promise.all([sincronizarCoexistencia('est-a'), sincronizarCoexistencia('est-a')]);
  await sincronizarCoexistencia('est-a');
  await sincronizarCoexistencia('est-b');
  assert.deepEqual(sincronizaciones.sort(), ['history', 'smb_app_state_sync']);
  assert.equal((await descifrada(filas[0])).sincHistorial, 'pedida:req-1');
});

test('error de Meta se reintenta; red caída o 500, no; pasado el plazo, tampoco', async () => {
  process.env.WHATSAPP_COEX_SYNC = '1';
  const { sincronizarCoexistencia } = await import('../whatsapp-coexistencia-servidor.ts');
  filas = [conexion('est-a', '111', enCoexistencia())];
  respuestaSync = () => Response.json({ error: { code: 4 } }, { status: 400 });
  await sincronizarCoexistencia('est-a'); await sincronizarCoexistencia('est-a');
  assert.equal(sincronizaciones.length, 4);
  sincronizaciones = []; filas = [conexion('est-a', '111', enCoexistencia())];
  respuestaSync = () => new Response('', { status: 500 });
  await sincronizarCoexistencia('est-a'); await sincronizarCoexistencia('est-a');
  assert.equal(sincronizaciones.length, 2);
  sincronizaciones = []; filas = [conexion('est-a', '111', { coexistencia: 'si', conectadoEn: String(Date.now() - 25 * 3_600_000) })];
  await sincronizarCoexistencia('est-a');
  assert.deepEqual(sincronizaciones, []);
});

test('el estado que se enseña: desconectado, sin terminar o nada', async () => {
  const { estadoCoexistencia } = await import('../whatsapp-coexistencia.ts');
  assert.equal(estadoCoexistencia({ desconectadoMeta: 'CHANGE_NUMBER' })?.etiqueta, 'Desconectado');
  assert.equal(estadoCoexistencia(enCoexistencia())?.etiqueta, 'Sin terminar');
  assert.equal(estadoCoexistencia({ ...enCoexistencia(), sincContactos: 'pedida:1', sincHistorial: 'pedida:2' }), null);
  assert.equal(estadoCoexistencia({ coexistencia: 'si' }), null);
});

test('token caducado al enviar: dice que hay que volver a conectar', async () => {
  const { enviarWhatsAppTexto } = await import('../whatsapp.ts');
  const simulado = globalThis.fetch;
  globalThis.fetch = (async () => Response.json({ error: { code: 190, message: 'Error validating access token' } }, { status: 401 })) as typeof fetch;
  try {
    const r = await enviarWhatsAppTexto({ token: 't', phoneId: '1' }, '600000000', 'hola');
    assert.match(r.ok ? '' : r.error, /Vuelve a conectar/);
  } finally { globalThis.fetch = simulado; }
});

test('si no se puede LEER la conexión (base caída o sin clave), 503: no se da por recibido', async () => {
  filas = [conexion('est-a', '111', enCoexistencia())];
  fallaLectura = true;
  assert.equal((await webhook('account_update', quitado('111'))).status, 503);
  fallaLectura = false;
  const clave = process.env.INTEGRACIONES_CLAVE_CIFRADO;
  delete process.env.INTEGRACIONES_CLAVE_CIFRADO;
  try {
    assert.equal((await webhook('account_update', quitado('111'))).status, 503);
  } finally { process.env.INTEGRACIONES_CLAVE_CIFRADO = clave; }
  assert.equal((await webhook('account_update', quitado('111'))).status, 200);
  assert.equal((await descifrada(filas[0])).desconectadoMeta, 'PRIMARY_INACTIVITY');
});

test('PARTNER_REMOVED alcanza a todas las sedes de la cuenta dadas de alta por Meta, con o sin móvil, y a nadie más', async () => {
  filas = [
    conexion('est-sede-1', '111', enCoexistencia()),
    conexion('est-sede-2', '111', { coexistencia: 'no', conectadoEn: String(Date.now() - 60_000) }),
    conexion('est-manual', '111'), conexion('est-otra-cuenta', '222', enCoexistencia()),
  ];
  await webhook('account_update', quitado('111'));
  const marcas = await Promise.all(filas.map(async (f) => !!(await descifrada(f)).desconectadoMeta));
  assert.deepEqual(marcas, [true, true, false, false]);
});

test('un envío que iba de camino no tapa la desconexión: la salud correcta no se escribe', async () => {
  const { registrarSaludIntegracion } = await import('../integraciones/registrar-salud.ts');
  const { getSupabaseAdmin } = await import('../db/supabase-admin.ts');
  filas = [conexion('est-a', '111', { ...enCoexistencia(), desconectadoMeta: 'CHANGE_NUMBER' }), conexion('est-b', '222', enCoexistencia())];
  await registrarSaludIntegracion(getSupabaseAdmin()!, 'est-a', 'WHATSAPP', { ok: true });
  await registrarSaludIntegracion(getSupabaseAdmin()!, 'est-b', 'WHATSAPP', { ok: true });
  const salud = filas.map((f) => !!(f as unknown as Record<string, unknown>).ultimo_ok_en);
  assert.deepEqual(salud, [false, true]);
});

test('fila y cajón dicen lo mismo aunque el último envío saliera bien', async () => {
  const { problemaDeConexion, MENSAJE_SIN_PERMISO } = await import('../whatsapp-coexistencia.ts');
  const { resumenWhatsapp } = await import('../configuracion/resumenes.ts');
  const bien = { estado: 'FUNCIONA' as const, desde: new Date().toISOString() };
  const caducado = { estado: 'FALLANDO' as const, desde: bien.desde, error: MENSAJE_SIN_PERMISO };
  const lista = { ...enCoexistencia(), wabaId: '111', sincContactos: 'pedida:1', sincHistorial: 'pedida:2' };
  const casos: [Record<string, string>, typeof bien | typeof caducado, string | null, boolean?][] = [
    [lista, bien, null],
    [{ ...lista, desconectadoMeta: 'CHANGE_NUMBER' }, bien, 'Desconectado', true],
    [{ ...lista, sincHistorial: '' }, bien, 'Sin terminar', false],
    [{ ...lista, sincHistorial: '', conectadoEn: String(Date.now() - 25 * 3_600_000) }, bien, 'Sin terminar', false],
    [{ wabaId: '111', registroPendiente: '99|0' }, bien, 'Sin terminar', false],
    [lista, caducado, 'Sin permiso', true],
  ];
  for (const [config, salud, etiqueta, reconectar] of casos) {
    const problema = problemaDeConexion(config, salud);
    assert.equal(problema?.etiqueta ?? null, etiqueta);
    assert.equal(problema?.reconectar, reconectar);
    assert.equal(resumenWhatsapp(salud, problema).estado?.etiqueta, etiqueta ?? 'Conectado');
  }
});

test('dos sedes con números distintos en la misma cuenta: solo cae la que Meta ya no da por conectada', async () => {
  const sedes = () => [conexion('est-a', '111', enCoexistencia()), { ...conexion('est-b', '111', enCoexistencia()), config: { ...conexion('est-b', '111', enCoexistencia()).config, phoneId: '99222' } }];
  const marcas = async () => Promise.all(filas.map(async (f) => !!(await descifrada(f)).desconectadoMeta));
  filas = sedes();
  estadoDeNumero = (id) => (id === '99222' ? Response.json({ status: 'CONNECTED', is_on_biz_app: true }) : Response.json({ status: 'DISCONNECTED', is_on_biz_app: false }));
  assert.equal((await webhook('account_update', quitado('111'))).status, 200);
  assert.deepEqual(await marcas(), [true, false]);
  filas = sedes();
  estadoDeNumero = () => new Response('', { status: 500 });
  assert.equal((await webhook('account_update', quitado('111'))).status, 503);
  assert.deepEqual(await marcas(), [false, false]);
});

const dosSedes = () => [conexion('est-a', '111', enCoexistencia()), { ...conexion('est-b', '111', enCoexistencia()), config: { ...conexion('est-b', '111', enCoexistencia()).config, phoneId: '99222' } }];
const marcadas = async () => Promise.all(filas.map(async (f) => !!(await descifrada(f)).desconectadoMeta));
const conectadoEnMeta = () => Response.json({ status: 'CONNECTED', is_on_biz_app: true });
const sinAccesoEnMeta = () => Response.json({ error: { code: 100, error_subcode: 33 } }, { status: 400 });

test('aviso repetido: la sede sana no cae por haber quedado como única sin marcar', async () => {
  filas = dosSedes();
  estadoDeNumero = (id) => (id === '99222' ? conectadoEnMeta() : sinAccesoEnMeta());
  for (let vez = 0; vez < 3; vez++) assert.equal((await webhook('account_update', quitado('111'))).status, 200);
  assert.deepEqual(await marcadas(), [true, false]);
});

test('límite de Meta (HTTP 400) no es una revocación: 503, y el reintento remata solo la que toca', async () => {
  filas = dosSedes();
  estadoDeNumero = (id) => (id === '99222' ? Response.json({ error: { code: 130429 } }, { status: 400 }) : sinAccesoEnMeta());
  assert.equal((await webhook('account_update', quitado('111'))).status, 503);
  assert.deepEqual(await marcadas(), [true, false], 'la revocación confirmada ya queda guardada');
  estadoDeNumero = (id) => (id === '99222' ? conectadoEnMeta() : sinAccesoEnMeta());
  assert.equal((await webhook('account_update', quitado('111'))).status, 200);
  assert.deepEqual(await marcadas(), [true, false]);
});

test('una sede que no se puede leer no deja a la desconectada enviando', async () => {
  filas = dosSedes();
  filas[1].config = { wabaId: '111' };
  estadoDeNumero = () => sinAccesoEnMeta();
  assert.equal((await webhook('account_update', quitado('111'))).status, 503);
  assert.equal(!!(await descifrada(filas[0])).desconectadoMeta, true);
});

test('sede dada de alta sin coexistencia que Meta da por conectada: no cae por no estar en ningún móvil', async () => {
  filas = dosSedes();
  filas[1] = { ...conexion('est-b', '111', { conectadoEn: '1' }) };
  filas[1].config = { ...filas[1].config, phoneId: '99222' };
  estadoDeNumero = (id) => (id === '99222' ? Response.json({ status: 'CONNECTED', is_on_biz_app: false }) : sinAccesoEnMeta());
  assert.equal((await webhook('account_update', quitado('111'))).status, 200);
  assert.deepEqual(await marcadas(), [true, false]);
});

test('la otra sede ya se desconectó en Tentare: la que queda no cae sin preguntar', async () => {
  filas = dosSedes().slice(1);
  estadoDeNumero = conectadoEnMeta;
  assert.equal((await webhook('account_update', quitado('111'))).status, 200);
  assert.deepEqual(await marcadas(), [false]);
});
