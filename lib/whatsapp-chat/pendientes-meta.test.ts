// Meta no contesta, o el alta se corta a medias: el recordatorio no se pierde y el número no se da por activado ni se registra dos veces.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';

type Fila = Record<string, unknown> & { config: Record<string, string> };
let fila: Fila;
let reclamos: string[] = [];
let meta: string[] = [];
let estado: string | null | undefined = 'PENDING'; // null = Meta no contesta; undefined = contesta sin `status`
let enLaApp: boolean | undefined = false;
let registroFalla: number | null = null; // código de error de Meta
let antesDePatch: (() => boolean) | null = null; // true = esa escritura no casa (otro escribió antes)
let plantillas: unknown[] | null = null;
const fetchReal = globalThis.fetch;
const VARIABLES = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'INTEGRACIONES_CLAVE_CIFRADO', 'NEXT_PUBLIC_WHATSAPP_ALTA_ESTUDIOS', 'META_APP_SECRET'];
const previas = Object.fromEntries(VARIABLES.map((v) => [v, process.env[v]]));

let registro: typeof import('../whatsapp-registro-servidor.ts');
let recordatorio: typeof import('../notificaciones/recordatorio-clase.ts');
let admin: typeof import('../db/supabase-admin.ts');

const conectada = (config: Record<string, string> = {}): Fila => ({
  id: 'i1', studio_id: 'est-a', tipo: 'WHATSAPP', activo: true, actualizado_en: 'v0',
  config: { token: 'token-ficticio', phoneId: '222', wabaId: '111', coexistencia: 'no', registroPendiente: '222|0', ...config },
});
const registros = () => meta.filter((m) => m === 'POST register').length;

before(async () => {
  Object.assign(process.env, {
    NEXT_PUBLIC_SUPABASE_URL: 'https://prueba.invalid', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'servicio',
    INTEGRACIONES_CLAVE_CIFRADO: Buffer.alloc(32, 7).toString('base64'), NEXT_PUBLIC_WHATSAPP_ALTA_ESTUDIOS: '1', META_APP_SECRET: 'secreto-ficticio',
  });
  globalThis.fetch = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
    const metodo = init?.method ?? 'GET';
    const ultimo = url.pathname.split('/').pop()!;
    if (url.hostname === 'graph.facebook.com') {
      meta.push(`${metodo} ${ultimo}`);
      if (ultimo === 'register') {
        if (registroFalla !== null) return json({ error: { message: 'no', code: registroFalla } }, 400);
        estado = 'CONNECTED';
        return json({ success: true });
      }
      if (ultimo === 'messages') return json({ messages: [{ id: 'm1' }] });
      if (ultimo === 'message_templates') return plantillas ? json({ data: plantillas }) : json({}, 503);
      return estado === null ? json({}, 503) : json({ platform_type: estado === 'CONNECTED' ? 'CLOUD_API' : 'NOT_APPLICABLE', status: estado, is_on_biz_app: enLaApp });
    }
    assert.equal(url.hostname, 'prueba.invalid', 'esta prueba no sale a la red');
    if (ultimo === 'recordatorio_envios') {
      if (metodo === 'POST') reclamos.push(JSON.parse(String(init?.body)).canal);
      return json([], 201);
    }
    const casa = [...url.searchParams].every(([k, v]) => !v.startsWith('eq.') || String(fila[k]) === v.slice(3));
    if (metodo === 'PATCH' && antesDePatch?.()) return json([]);
    if (metodo === 'PATCH' && casa) Object.assign(fila, JSON.parse(String(init?.body)));
    return json(casa ? [structuredClone(fila)] : []);
  }) as typeof fetch;
  registro = await import('../whatsapp-registro-servidor.ts');
  recordatorio = await import('../notificaciones/recordatorio-clase.ts');
  admin = await import('../db/supabase-admin.ts');
});
after(() => {
  globalThis.fetch = fetchReal;
  for (const v of VARIABLES) if (previas[v] === undefined) delete process.env[v]; else process.env[v] = previas[v];
});
beforeEach(() => { fila = conectada(); meta = []; reclamos = []; estado = 'PENDING'; enLaApp = false; registroFalla = null; antesDePatch = null; plantillas = null; });

const enviar = (registroPendiente = false) => recordatorio.enviarWhatsAppRecordatorio(admin.getSupabaseAdmin()!, {
  sesionId: 's', socioId: 'c', telefono: '600000000',
  data: { claseNombre: 'Reformer', fecha: 'lunes', hora: '10:00', sala: '', instructor: '', estudioNombre: 'E', zoomJoinUrl: null },
  whatsapp: {
    token: 'token-ficticio', phoneId: '222', plantillaRecordatorio: true, registroPendiente,
    plantilla: () => ({ nombre: 'recordatorio_clase', idioma: 'es', verificar: { wabaId: '111', categoria: 'UTILITY' } }),
  } as never,
});

test('I096: si Meta no contesta no se reclama ni se envía; cuando vuelve, sale una vez', async (t) => {
  assert.equal(await enviar(), 'pendiente');
  assert.deepEqual(reclamos, []);
  assert.equal(meta.includes('POST messages'), false);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 120_000 });
  plantillas = [{ name: 'recordatorio_clase', language: 'es', status: 'APPROVED', category: 'UTILITY' }];
  assert.deepEqual(await enviar(), { ok: true });
  assert.deepEqual(reclamos, ['WHATSAPP']);
});

test('I097: con el número sin activar el recordatorio espera', async () => {
  assert.equal(await enviar(true), 'pendiente');
  assert.deepEqual([reclamos, meta], [[], []]);
});

test('I097/I102: cortado tras registrar: con estado CONNECTED se confirma sin registrar otra vez', async () => {
  fila = conectada({ registroPendiente: '222|0' });
  estado = 'CONNECTED';
  assert.equal(await registro.asegurarRegistro('est-a'), 'confirmado');
  assert.equal(registros(), 0);
});

test('I102: CLOUD_API no basta; sin estado, o con uno que no sea PENDING, ni se registra ni se da por activado', async () => {
  for (const valor of [undefined, 'FLAGGED', 'DISCONNECTED', 'RESTRICTED', null]) {
    fila = conectada(); estado = valor;
    assert.equal(await registro.asegurarRegistro('est-a', { alConectar: true }), 'pendiente', String(valor));
    assert.equal(fila.config.registroPendiente, '222|0', String(valor));
  }
  assert.equal(registros(), 0);
});

test('I100: si Meta contesta que el número está en la app del móvil, no se registra', async () => {
  for (const [local, meta_] of [['no', true], ['no', undefined]] as const) {
    fila = conectada({ coexistencia: local }); enLaApp = meta_;
    assert.equal(await registro.asegurarRegistro('est-a', { alConectar: true }), 'pendiente');
  }
  fila = conectada({ registroDiscrepancia: 'true' }); enLaApp = false;
  assert.equal(await registro.asegurarRegistro('est-a', { alConectar: true }), 'pendiente');
  assert.equal(registros(), 0);
});

test('I097: reservado por otro y aún vigente: no se registra', async () => {
  fila = conectada({ registroPendiente: `222|${Date.now() + 60_000}` });
  assert.equal(await registro.asegurarRegistro('est-a'), 'pendiente');
  assert.equal(registros(), 0);
});

test('I101: si la reserva no llega a escribirse, no se registra', async () => {
  antesDePatch = () => true;
  assert.equal(await registro.asegurarRegistro('est-a', { alConectar: true }), 'pendiente');
  assert.equal(registros(), 0);
});

test('I101: desconectado mientras se reservaba: no se registra', async () => {
  antesDePatch = () => { antesDePatch = null; fila = { ...fila, activo: false, actualizado_en: 'otra', config: {} }; return true; };
  assert.equal(await registro.asegurarRegistro('est-a', { alConectar: true }), 'pendiente');
  assert.equal(registros(), 0);
});

test('I097: interrumpido con la reserva caducada: registra una vez; dos a la vez, una sola', async () => {
  fila = conectada({ registroPendiente: '222|1' });
  const r = await Promise.all([registro.asegurarRegistro('est-a'), registro.asegurarRegistro('est-a')]);
  assert.equal(registros(), 1);
  assert.ok(r.includes('confirmado'));
  assert.equal(fila.config.registrado, '222');
});

test('I097: si falla, queda pendiente; el barrido para a los 3 intentos', async () => {
  registroFalla = 133004;
  for (let i = 0; i < 5; i++) {
    await registro.asegurarRegistro('est-a');
    fila.config.registroPendiente = '222|0';
  }
  assert.equal(registros(), 3);
  assert.equal(fila.config.registrado ?? '', '');
});

test('I103: nunca más de 10 registros por número en 72 h, tampoco volviendo a conectar', async () => {
  registroFalla = 133004;
  for (let i = 0; i < 14; i++) {
    await registro.asegurarRegistro('est-a', { alConectar: true });
    fila.config.registroIntentos = '';
  }
  assert.equal(registros(), 10);
  fila = conectada(); meta = []; registroFalla = 133016;
  await registro.asegurarRegistro('est-a', { alConectar: true });
  await registro.asegurarRegistro('est-a', { alConectar: true });
  assert.equal(registros(), 1, 'con el límite que dice Meta se para');
  const { conHistorial } = await import('../whatsapp-registro.ts');
  assert.deepEqual(JSON.parse(conHistorial({ registroHistorial: '{"111":[1]}' }, '222', [2])), { 111: [1], 222: [2] });
});

test('I104: PIN incorrecto o permiso caducado paran los intentos', async () => {
  for (const [codigo, motivo] of [[133005, 'pin'], [190, 'permiso']] as const) {
    fila = conectada(); meta = []; registroFalla = codigo;
    await registro.asegurarRegistro('est-a', { alConectar: true });
    await registro.asegurarRegistro('est-a');
    await registro.asegurarRegistro('est-a', { alConectar: true });
    assert.equal(registros(), 1, motivo);
    assert.equal(fila.config.registroBloqueado, motivo);
  }
});

test('I097: en coexistencia no se toca; sin saberlo, se comprueba y nunca se registra', async () => {
  fila = conectada({ coexistencia: 'si' });
  assert.equal(await registro.asegurarRegistro('est-a', { alConectar: true }), 'no-aplica');
  assert.deepEqual(meta, []);
  fila = conectada({ coexistencia: 'desconocida' });
  assert.equal(await registro.asegurarRegistro('est-a', { alConectar: true }), 'pendiente');
  assert.equal(registros(), 0);
});

test('I100: el alta guarda el número como pendiente y, con discrepancia, no se registra nunca', async () => {
  const guardar = (await import('../db/supabase-data-admin.ts')).dbGuardarConexionWhatsappEmbeddedSignup;
  fila = conectada({ registroPendiente: '' });
  const datos = { token: 'token-ficticio', phoneNumberId: '222', wabaId: '111', businessId: null, displayPhoneNumber: null, verifiedName: null };
  assert.equal((await guardar('est-a', { ...datos, coexistencia: 'desconocida', discrepancia: true })).ok, true);
  assert.equal(await registro.asegurarRegistro('est-a', { alConectar: true }), 'pendiente');
  assert.equal(registros(), 0);
});

test('I105: el texto dice por qué está pendiente', async () => {
  const { textoPendiente } = await import('../whatsapp-registro.ts');
  assert.match(textoPendiente({ registroBloqueado: 'pin' }), /PIN/);
  assert.match(textoPendiente({ registroBloqueado: 'permiso' }), /caducado/);
  assert.match(textoPendiente({ phoneId: '222', registroHistorial: JSON.stringify({ 222: Array(10).fill(Date.now()) }) }), /72 horas/);
});

test('I108: volver a conectar reinicia los fallos de plantillas y no el límite de registros', async () => {
  const guardar = (await import('../db/supabase-data-admin.ts')).dbGuardarConexionWhatsappEmbeddedSignup;
  const historial = JSON.stringify({ 222: [Date.now()] });
  fila = conectada({ plantillasFallos: '6', plantillasRevisarEn: '2999-01-01', registroHistorial: historial });
  await guardar('est-a', { token: 'nuevo', phoneNumberId: '222', wabaId: '111', businessId: null, displayPhoneNumber: null, verifiedName: null, coexistencia: 'no' });
  const { descifrarConfigIntegracion } = await import('../integraciones/config-cifrada.ts');
  const { clavesDelEntorno } = await import('../integraciones/cifrado-credenciales.ts');
  const c = descifrarConfigIntegracion('est-a', 'WHATSAPP', fila.config, clavesDelEntorno()).config;
  assert.deepEqual([c.plantillasFallos, c.plantillasRevisarEn, c.registroHistorial], ['', '', historial]);
});
