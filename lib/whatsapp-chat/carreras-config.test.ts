// La config de WhatsApp la escriben el alta con Meta, la sincronización de plantillas y la propietaria, a la vez. Con una tabla
// `integraciones` falsa en memoria se cuela un cambio ENTRE la lectura y la escritura, y no puede perderse ni deshacerse.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

registerHooks({
  resolve(spec, ctx, next) {
    if (spec !== '@/lib/auth-server') return next(spec, ctx);
    const codigo = "export const verificarSesionStaff = async () => ({ studioId: 'est-a', rol: 'PROPIETARIO' });";
    return { url: `data:text/javascript,${encodeURIComponent(codigo)}`, shortCircuit: true };
  },
});

type Fila = Record<string, unknown> & { config: Record<string, string> };
let fila: Fila | null = null;
/** Lo que hace «otra petición» justo después de la siguiente lectura. */
let alLeer: (() => void) | null = null;
let version = 0;
const fetchReal = globalThis.fetch;
const VARIABLES = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'INTEGRACIONES_CLAVE_CIFRADO'];
const previas = Object.fromEntries(VARIABLES.map((v) => [v, process.env[v]]));

const otraPeticion = (cambios: Record<string, unknown>) => { fila = { ...fila!, ...cambios, actualizado_en: `otra-${++version}` } as Fila; };
const conectada = (config: Record<string, string> = {}): Fila => ({
  id: 'intg-1', studio_id: 'est-a', tipo: 'WHATSAPP', activo: true, actualizado_en: 'v0',
  config: { token: 'viejo', phoneId: '222', wabaId: '111', ...config },
});

let admin: typeof import('../db/supabase-data-admin.ts');
let cifrado: typeof import('../integraciones/config-cifrada.ts');
let claves: typeof import('../integraciones/cifrado-credenciales.ts');
let PUT: (req: never) => Promise<Response>;
let Peticion: new (url: string, init: RequestInit) => unknown;

before(async () => {
  Object.assign(process.env, {
    NEXT_PUBLIC_SUPABASE_URL: 'https://prueba.invalid', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'servicio',
    INTEGRACIONES_CLAVE_CIFRADO: Buffer.alloc(32, 7).toString('base64'),
  });
  globalThis.fetch = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
    assert.equal(url.hostname, 'prueba.invalid', 'esta prueba no sale a la red');
    const metodo = init?.method ?? 'GET';
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
    const casa = (f: Fila) => [...url.searchParams].every(([k, v]) => {
      if (v.startsWith('eq.')) return String(f[k]) === v.slice(3);
      return v === 'is.null' ? f[k] == null : true;
    });
    if (metodo === 'GET') {
      const r = fila && casa(fila) ? [structuredClone(fila)] : [];
      const gancho = alLeer; alLeer = null; gancho?.();
      return json(r);
    }
    const cuerpo = JSON.parse(String(init?.body)) as Fila;
    if (metodo === 'PATCH') {
      if (!fila || !casa(fila)) return json([]);
      fila = { ...fila, ...cuerpo };
      return json([fila]);
    }
    if (fila && !url.searchParams.has('on_conflict')) return json({ code: '23505', message: 'duplicada' }, 409);
    fila = { ...fila, ...cuerpo };
    return json([fila], 201);
  }) as typeof fetch;
  admin = await import('../db/supabase-data-admin.ts');
  cifrado = await import('../integraciones/config-cifrada.ts');
  claves = await import('../integraciones/cifrado-credenciales.ts');
  Peticion = (await import('next/server.js')).NextRequest as never;
  ({ PUT } = (await import('../../app/api/integrations/config/route.ts')) as never);
});
after(() => {
  globalThis.fetch = fetchReal;
  for (const v of VARIABLES) if (previas[v] === undefined) delete process.env[v]; else process.env[v] = previas[v];
});
beforeEach(() => { fila = conectada(); alLeer = null; });

const guardada = () => cifrado.descifrarConfigIntegracion('est-a', 'WHATSAPP', fila!.config, claves.clavesDelEntorno()).config;
const desconectar = () => otraPeticion({ activo: false, config: {} });
const reconectar = () => otraPeticion({ config: { token: 'nuevo', phoneId: '222', wabaId: '111' } });
const guardarPreferencias = () => PUT(new Peticion('https://prueba.invalid/api/integrations/config', {
  method: 'PUT', body: JSON.stringify({ tipo: 'WHATSAPP', activo: true, config: { phoneId: '222', wabaId: '111', chatReservas: 'true' } }),
}) as never);

test('plantillas: una desconexión entre la lectura y la escritura no se deshace', async () => {
  alLeer = desconectar;
  assert.equal(await admin.dbActualizarConfigWhatsapp('est-a', 'viejo', { plantillaAprobada: 'true' }), false);
  assert.equal(fila!.activo, false);
  assert.deepEqual(fila!.config, {});
});

test('plantillas: tras una reconexión no vuelve el token anterior', async () => {
  alLeer = reconectar;
  await admin.dbActualizarConfigWhatsapp('est-a', 'viejo', { plantillaAprobada: 'true' });
  assert.equal(guardada().token, 'nuevo');
});

test('plantillas: un texto guardado entre medias se conserva y el cambio entra al reintentar', async () => {
  alLeer = () => otraPeticion({ config: { ...fila!.config, textoHueco: 'mío' } });
  assert.equal(await admin.dbActualizarConfigWhatsapp('est-a', 'viejo', { plantillaAprobada: 'true' }), true);
  assert.equal(guardada().textoHueco, 'mío');
  assert.equal(guardada().plantillaAprobada, 'true');
});

test('preferencias: desconectar mientras se guardan no reactiva ni recupera el token', async () => {
  alLeer = desconectar;
  assert.equal((await guardarPreferencias()).status, 409);
  assert.equal(fila!.activo, false);
  assert.deepEqual(fila!.config, {});
});

test('preferencias: renovar mientras se guardan deja el token nuevo', async () => {
  alLeer = reconectar;
  assert.equal((await guardarPreferencias()).status, 200);
  assert.equal(guardada().token, 'nuevo');
  assert.equal(guardada().chatReservas, 'true');
});

test('I094: un texto nuevo guardado queda en cola aunque todo estuviera revisado', async () => {
  fila = conectada({ mensajesAutomaticos: 'true', plantillasRevisarEn: '2999-01-01', plantillasFallos: '3', textoSustitucion: '' });
  const r = await PUT(new Peticion('https://prueba.invalid/api/integrations/config', {
    method: 'PUT', body: JSON.stringify({ tipo: 'WHATSAPP', activo: true, config: { textoRecordatorio: 'Hola, te esperamos en {estudio} para {clase} el {fecha} a las {hora} en {sala}. ¡Hasta pronto!' } }),
  }) as never);
  assert.equal(r.status, 200);
  assert.equal(guardada().plantillasRevisarEn, '');
  assert.equal(guardada().plantillasFallos, '');
});

test('alta: lo guardado entre la lectura y la escritura del callback no se pierde', async () => {
  alLeer = () => otraPeticion({ config: { ...fila!.config, registrado: '222' } });
  const r = await admin.dbGuardarConexionWhatsappEmbeddedSignup('est-a', {
    token: 'nuevo', phoneNumberId: '222', wabaId: '111', businessId: null, displayPhoneNumber: null, verifiedName: null,
  });
  assert.equal(r.ok, true);
  assert.equal(guardada().registrado, '222');
});

test('dos callbacks a la vez: solo uno se queda con el registro del número', async () => {
  const reclamar = () => admin.dbActualizarConfigWhatsapp('est-a', 'viejo', (c) => (c.registrado === '222' ? null : { registrado: '222' }));
  const r = await Promise.all([reclamar(), reclamar()]);
  assert.deepEqual(r.sort(), [false, true]);
});

test('I103: desconectar borra la conexión pero no el historial de registros', async () => {
  const historial = JSON.stringify({ 222: [Date.now()] });
  fila = conectada({ registroHistorial: historial });
  const r = await PUT(new Peticion('https://prueba.invalid/api/integrations/config', {
    method: 'PUT', body: JSON.stringify({ tipo: 'WHATSAPP', activo: false, config: {} }),
  }) as never);
  assert.equal(r.status, 200);
  assert.deepEqual(guardada(), { registroHistorial: historial });
});

// I106: el cajón devuelve TODO lo guardado (menos el token). Tras un alta con Meta son muchas claves: el horario tiene que caber.
test('I106: tras un alta con Meta, con todos los ajustes, el horario de silencio se guarda y sobrevive a reconectar', async () => {
  const { CLAVES_DEL_SERVIDOR, PLANTILLAS } = await import('../whatsapp-plantillas.ts');
  const delServidor = Object.fromEntries(CLAVES_DEL_SERVIDOR.map((c) => [c, '']));
  const delAlta = { phoneId: '222', wabaId: '111', businessId: '1', displayPhoneNumber: '+34', verifiedName: 'x', coexistencia: 'si' };
  const preferencias = {
    ...Object.fromEntries(PLANTILLAS.map((p) => [p.claveTexto, ''])),
    chatReservas: 'true', reservasMenu: 'false', topeServicio: '1000', saludoNuevas: 'Hola',
    silencio: '', silencioDesde: '21', silencioHasta: '9',
  };
  fila = conectada({ ...delServidor, ...delAlta, conectadoEn: '1' });
  const r = await PUT(new Peticion('https://prueba.invalid/api/integrations/config', {
    method: 'PUT', body: JSON.stringify({ tipo: 'WHATSAPP', activo: true, config: { ...delServidor, ...delAlta, ...preferencias } }),
  }) as never);
  assert.equal(r.status, 200, await r.clone().text());
  assert.equal(guardada().silencioDesde, '21');
  await admin.dbGuardarConexionWhatsappEmbeddedSignup('est-a', {
    token: 't2', phoneNumberId: '222', wabaId: '111', businessId: null, displayPhoneNumber: null, verifiedName: null,
  });
  assert.equal(guardada().silencioDesde, '21');
});
