// Meta no contesta, o el alta se corta a medias: el recordatorio no se pierde y el número no se da por activado ni se registra dos veces.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';

type Fila = Record<string, unknown> & { config: Record<string, string> };
let fila: Fila;
let reclamos: string[] = [];
let meta: string[] = [];
let plataforma: string | null = 'NOT_APPLICABLE'; // null = Meta no contesta
let registroFalla = false;
let plantillas: unknown[] | null = null;
const fetchReal = globalThis.fetch;
const VARIABLES = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'INTEGRACIONES_CLAVE_CIFRADO', 'NEXT_PUBLIC_WHATSAPP_ALTA_ESTUDIOS', 'META_APP_SECRET'];
const previas = Object.fromEntries(VARIABLES.map((v) => [v, process.env[v]]));

let registro: typeof import('../whatsapp-registro-servidor.ts');
let recordatorio: typeof import('../notificaciones/recordatorio-clase.ts');
let admin: typeof import('../db/supabase-admin.ts');

const conectada = (config: Record<string, string> = {}): Fila => ({
  id: 'i1', studio_id: 'est-a', tipo: 'WHATSAPP', activo: true, actualizado_en: 'v0',
  config: { token: 'token-ficticio', phoneId: '222', wabaId: '111', coexistencia: 'no', ...config },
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
      if (ultimo === 'register') return registroFalla ? json({ error: { message: 'no' } }, 400) : json({ success: true });
      if (ultimo === 'messages') return json({ messages: [{ id: 'm1' }] });
      if (ultimo === 'message_templates') return plantillas ? json({ data: plantillas }) : json({}, 503);
      return plataforma ? json({ platform_type: plataforma }) : json({}, 503);
    }
    assert.equal(url.hostname, 'prueba.invalid', 'esta prueba no sale a la red');
    if (ultimo === 'recordatorio_envios') {
      if (metodo === 'POST') reclamos.push(JSON.parse(String(init?.body)).canal);
      return json([], 201);
    }
    const casa = [...url.searchParams].every(([k, v]) => !v.startsWith('eq.') || String(fila[k]) === v.slice(3));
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
beforeEach(() => { fila = conectada(); meta = []; reclamos = []; plataforma = 'NOT_APPLICABLE'; registroFalla = false; plantillas = null; });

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

test('I097: cortado tras registrar en Meta y antes de guardarlo: se confirma sin registrar otra vez', async () => {
  fila = conectada({ registroPendiente: '222|0' });
  plataforma = 'CLOUD_API';
  assert.equal(await registro.asegurarRegistro('est-a'), 'confirmado');
  assert.equal(registros(), 0);
});

test('I097: reservado por otro y aún vigente, o Meta sin contestar: no se registra ni se da por hecho', async () => {
  fila = conectada({ registroPendiente: `222|${Date.now() + 60_000}` });
  assert.equal(await registro.asegurarRegistro('est-a'), 'pendiente');
  fila = conectada(); plataforma = null;
  assert.equal(await registro.asegurarRegistro('est-a', { alConectar: true }), 'pendiente');
  assert.equal(registros(), 0);
  assert.equal(fila.config.registroPendiente, '222|0');
});

test('I097: interrumpido con la reserva caducada: registra una vez; dos a la vez, una sola', async () => {
  fila = conectada({ registroPendiente: '222|1' });
  const r = await Promise.all([registro.asegurarRegistro('est-a'), registro.asegurarRegistro('est-a')]);
  assert.equal(registros(), 1);
  assert.ok(r.includes('confirmado'));
  assert.equal(fila.config.registrado, '222');
});

test('I097: si el registro falla queda pendiente; el barrido para a los 3 intentos y conectar de nuevo sí prueba', async () => {
  registroFalla = true;
  for (let i = 0; i < 5; i++) {
    await registro.asegurarRegistro('est-a');
    fila.config.registroPendiente = '222|0';
  }
  assert.equal(registros(), 3);
  assert.equal(fila.config.registrado, '');
  registroFalla = false;
  assert.equal(await registro.asegurarRegistro('est-a', { alConectar: true }), 'confirmado');
});

test('I097: en coexistencia, o sin saberlo, no se toca', async () => {
  for (const coexistencia of ['si', 'desconocida']) {
    fila = conectada({ coexistencia });
    assert.equal(await registro.asegurarRegistro('est-a', { alConectar: true }), 'no-aplica');
  }
  assert.deepEqual(meta, []);
});
