// Lo que hace el barrido de plantillas contra una base y un Meta falsos: a quién toca, qué se envía y qué no.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';

type Fila = Record<string, unknown> & { studio_id: string; config: Record<string, string> };
type Remota = { name: string; language: string; status: string; category: string };
let filas: Fila[] = [];
let paginas: Remota[][] = [];
let meta: string[] = [];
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
