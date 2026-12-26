// Lo que hace el barrido de plantillas contra una base y un Meta falsos: a quién toca, qué se envía y qué no.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';

type Fila = Record<string, unknown> & { studio_id: string; config: Record<string, string> };
type Remota = { name: string; language: string; status: string; category: string };
let filas: Fila[] = [];
let paginas: Remota[][] = [];
let meta: string[] = [];
let sinPermisoAhora = false;
const fetchReal = globalThis.fetch;
const VARIABLES = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'INTEGRACIONES_CLAVE_CIFRADO', 'NEXT_PUBLIC_WHATSAPP_ALTA_ESTUDIOS'];
const previas = Object.fromEntries(VARIABLES.map((v) => [v, process.env[v]]));

let servidor: typeof import('../whatsapp-plantillas-servidor.ts');
let whatsapp: typeof import('../whatsapp.ts');

const fila = (studio_id: string, config: Record<string, string>): Fila => ({
  id: studio_id, studio_id, tipo: 'WHATSAPP', activo: true, actualizado_en: 'v0',
  config: { token: 'token-ficticio', phoneId: '222', wabaId: '111', ...config },
});

before(async () => {
  Object.assign(process.env, {
    NEXT_PUBLIC_SUPABASE_URL: 'https://prueba.invalid', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'servicio',
    INTEGRACIONES_CLAVE_CIFRADO: Buffer.alloc(32, 7).toString('base64'), NEXT_PUBLIC_WHATSAPP_ALTA_ESTUDIOS: '1',
  });
  globalThis.fetch = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
    const metodo = init?.method ?? 'GET';
    if (url.hostname === 'graph.facebook.com') {
      meta.push(`${metodo} ${url.pathname.split('/').pop()}`);
      if (metodo === 'POST') return json(url.pathname.endsWith('/messages') ? { messages: [{ id: 'm1' }] } : { id: 't1' });
      const i = Number(url.searchParams.get('pagina') ?? 0);
      const nombre = url.searchParams.get('name');
      const next = !nombre && paginas[i + 1] ? `https://graph.facebook.com/v0/111/message_templates?pagina=${i + 1}` : undefined;
      return json({ data: nombre ? paginas.flat().filter((r) => r.name === nombre) : paginas[i] ?? [], paging: { next } });
    }
    assert.equal(url.hostname, 'prueba.invalid', 'esta prueba no sale a la red');
    const filtros = [...url.searchParams].filter(([k, v]) => k !== 'select' && v.startsWith('eq.'));
    const casan = filas.filter((f) => filtros.every(([k, v]) => String(f[k]) === v.slice(3)));
    if (metodo === 'PATCH') casan.forEach((f) => Object.assign(f, JSON.parse(String(init?.body))));
    return json(structuredClone(casan));
  }) as typeof fetch;
  servidor = await import('../whatsapp-plantillas-servidor.ts');
  whatsapp = await import('../whatsapp.ts');
});
after(() => {
  globalThis.fetch = fetchReal;
  for (const v of VARIABLES) if (previas[v] === undefined) delete process.env[v]; else process.env[v] = previas[v];
});
beforeEach(() => { meta = []; paginas = [[]]; filas = []; });

test('I092: el barrido no toca conexiones manuales ni las de Meta que no lo han activado', async () => {
  filas = [fila('manual', { wabaId: '' }), fila('antigua', {})];
  const antes = structuredClone(filas);
  await servidor.sincronizarPlantillasPendientes();
  assert.deepEqual(meta, []);
  assert.deepEqual(filas, antes);
});

test('I092/I094: activada y con un texto en cola se crea aunque lo demás esté aprobado', async () => {
  const estados = JSON.stringify({ recordatorio: 'APROBADA', sustitucion: 'APROBADA' });
  filas = [fila('nueva', { mensajesAutomaticos: 'true', estadoPlantillas: estados, plantillasRevisarEn: '' })];
  await servidor.sincronizarPlantillasPendientes();
  assert.equal(meta.filter((m) => m === 'POST message_templates').length, 2);
  assert.ok(filas[0].config.plantillasRevisarEn > new Date().toISOString());
  meta = [];
  await servidor.sincronizarPlantillasPendientes();
  assert.deepEqual(meta, [], 'hasta que toque, no se vuelve a preguntar');
});

test('I095: la plantilla que está en la segunda página no se vuelve a crear', async () => {
  paginas = [
    Array.from({ length: 200 }, (_, i) => ({ name: `otra_${i}`, language: 'es', status: 'APPROVED', category: 'MARKETING' })),
    ['recordatorio_clase', 'sustitucion_urgente'].map((name, i) => ({ name, language: 'es', status: 'APPROVED', category: i ? 'MARKETING' : 'UTILITY' })),
  ];
  filas = [fila('nueva', { mensajesAutomaticos: 'true' })];
  await servidor.sincronizarPlantillasPendientes();
  assert.equal(meta.filter((m) => m.startsWith('POST')).length, 0);
  assert.equal(filas[0].config.plantillaAprobada, 'true');
});

test('I093: justo antes de enviar se pregunta la categoría; reclasificada, no sale nada', async () => {
  paginas = [[{ name: 'recordatorio_clase', language: 'es', status: 'APPROVED', category: 'MARKETING' }]];
  const plantilla = { nombre: 'recordatorio_clase', idioma: 'es', verificar: { wabaId: '111', categoria: 'UTILITY' } };
  const r = await whatsapp.enviarWhatsAppPlantilla({ token: 'token-ficticio', phoneId: '222' }, '600000000', plantilla, ['a']);
  assert.equal(r.ok, false);
  assert.deepEqual(meta, ['GET message_templates']);
  paginas = [[{ name: 'recordatorio_clase', language: 'es', status: 'APPROVED', category: 'UTILITY' }]];
  meta = [];
  assert.equal((await whatsapp.enviarWhatsAppPlantilla({ token: 'token-ficticio', phoneId: '222' }, '600000000', plantilla, ['a'])).ok, true);
  assert.deepEqual(meta, ['GET message_templates', 'POST messages']);
});

/** Meta a medida para un caso: `responde` contesta a lo que toca y lo demás sigue igual. */
async function conMeta(responde: (url: URL, metodo: string) => Response | null, caso: () => Promise<void>) {
  const antes = globalThis.fetch;
  globalThis.fetch = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
    const r = url.hostname === 'graph.facebook.com' ? responde(url, init?.method ?? 'GET') : null;
    return r ?? antes(entrada, init);
  }) as typeof fetch;
  try { await caso(); } finally { globalThis.fetch = antes; }
}
const fallo = (status: number, code: number) => new Response(JSON.stringify({ error: { code, message: 'no' } }), { status, headers: { 'content-type': 'application/json' } });
const activada = (extra: Record<string, string> = {}) => fila('nueva', { mensajesAutomaticos: 'true', ...extra });

test('I098: no poder leer en Meta no gasta intentos de creación, por muchas veces que se abra la pantalla', async () => {
  filas = [activada()];
  await conMeta((_u, m) => (m === 'GET' ? fallo(500, 1) : null), async () => {
    for (let i = 0; i < 8; i++) await servidor.sincronizarPlantillas('nueva');
  });
  meta = [];
  await servidor.sincronizarPlantillas('nueva');
  assert.equal(meta.filter((m) => m === 'POST message_templates').length, 2);
});

test('I098: seis creaciones fallidas cuando tocaba paran, se dice, y «Volver a intentar» las reanuda', async () => {
  filas = [activada()];
  let creaciones = 0;
  await conMeta((_u, m) => (m === 'POST' ? (creaciones++, fallo(400, 100)) : null), async () => {
    for (let i = 0; i < 3; i++) await servidor.sincronizarPlantillas('nueva');
    assert.equal(filas[0].config.plantillasCreacionFallos, '1', 'reabrir antes de que toque no gasta intentos');
    for (let i = 0; i < 6; i++) { filas[0].config.plantillasRevisarEn = ''; await servidor.sincronizarPlantillas('nueva'); }
    creaciones = 0;
    const parada = await servidor.sincronizarPlantillas('nueva');
    assert.deepEqual([creaciones, parada.ok && parada.detenida], [0, true]);
    await servidor.sincronizarPlantillas('nueva', { reintentar: true });
    assert.equal(creaciones, 2);
  });
});

test('I114: la revisión periódica anota que Meta retiró el acceso, sin que nadie pruebe', async () => {
  filas = [activada()];
  await conMeta((_u, m) => (m === 'GET' ? fallo(403, 200) : null), async () => { await servidor.sincronizarPlantillasPendientes(); });
  assert.match(String((filas[0] as Record<string, unknown>).ultimo_error), /Vuelve a conectar|volver a conectar/i);
});

test('abrir la pantalla antes de que toque no crea ni aplaza la revisión automática', async () => {
  const despues = new Date(Date.now() + 3_600_000).toISOString();
  filas = [activada({ plantillasRevisarEn: despues, plantillasFallos: '2' })];
  await servidor.sincronizarPlantillas('nueva');
  assert.equal(meta.filter((m) => m.startsWith('POST')).length, 0);
  assert.deepEqual([filas[0].config.plantillasRevisarEn, filas[0].config.plantillasFallos], [despues, '2']);
});

test('una sede sin permiso no contagia su respuesta a otra de la misma cuenta', async () => {
  const p = { nombre: 'recordatorio_clase', idioma: 'es' };
  const v = { wabaId: 'cuenta-comun', categoria: 'UTILITY' };
  paginas = [[{ name: p.nombre, language: 'es', status: 'APPROVED', category: 'UTILITY' }]];
  await conMeta((u, m) => (m === 'GET' && u.pathname.includes('cuenta-comun') && sinPermisoAhora ? fallo(403, 200) : null), async () => {
    sinPermisoAhora = true;
    assert.equal(await whatsapp.comprobarPlantilla('token-sin-permiso', v, p), 'sin-permiso');
    sinPermisoAhora = false;
    assert.equal(await whatsapp.comprobarPlantilla('token-sano', v, p), 'si');
  });
});

