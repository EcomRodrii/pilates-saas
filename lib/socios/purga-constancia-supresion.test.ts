// Si el borrado de la constancia de envíos falla, la supresión no se da por terminada: queda anotada, se reintenta
// y solo se cierra cuando la base confirma el borrado. Rutas reales; se intercepta `fetch` (base y acceso).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';

process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'https://example.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'dummy-anon-key-for-ci';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'dummy-service-role-key-for-ci';

const USUARIA = '11111111-1111-4111-8111-111111111111';
const ESTUDIO = 'estudio-prueba';
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const TOKEN = [b64({ alg: 'HS256', typ: 'JWT' }), b64({ sub: USUARIA, role: 'authenticated', aud: 'authenticated', aal: 'aal1', session_id: 'sesion-1', email: 'duena@estudio-prueba.es', exp: Math.floor(Date.now() / 1000) + 3600 }), 'firma'].join('.');

type Pendiente = { tercero: string; ref: string };
let pendientes: Pendiente[] = [];
// Lo demás que la ruta haya guardado en la fila de la supresión.
let fila: Record<string, unknown> = {};
let suprimida = false;
let fallaPurga = false;
let fallaAnotar = false;
let fallaLeerAnotado = false;
let cerrada = false;
let cliente: string | null = null;
let ejecutadaEn = '2026-01-01T00:00:00Z';
// Lo que «otra petición» hace justo antes de que esta purgue o guarde.
let alPurgar: (() => Promise<void> | void) | null = null;
let alGuardar: ((lista: Pendiente[]) => void) | null = null;
const listas: Pendiente[][] = [];
const hechos: string[] = [];

const responder = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });
const fallo = () => responder({ message: 'fallo simulado' }, 500);
const solicitud = () => ({ id: 'sol-1', socio_id: 'socia-1', tipo: 'supresion', estado: cerrada ? 'resuelta' : 'pendiente', solicitada_en: '2027-01-01T00:00:00Z', plazo_hasta: '2027-02-01', resuelta_en: null, nota: null });

globalThis.fetch = (async (entrada: unknown, init: RequestInit = {}) => {
  const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
  const metodo = init.method ?? 'GET';
  if (url.pathname.startsWith('/auth/v1/user')) return responder({ id: USUARIA, email: 'duena@estudio-prueba.es', role: 'authenticated', aud: 'authenticated', factors: [] });
  if (url.pathname.startsWith('/auth/')) return responder({ keys: [] });
  if (url.pathname.startsWith('/storage/')) return responder([]);
  if (url.pathname.startsWith('/rest/v1/rpc/')) { if (url.pathname.includes('anonimizar')) suprimida = true; return responder({}); }
  const tabla = url.pathname.replace('/rest/v1/', '');
  const objeto = new Headers(init.headers).get('accept')?.includes('pgrst.object');
  const uno = (filas: unknown[]) => responder(objeto ? filas[0] ?? null : filas);
  if (tabla === 'webhook_events' && metodo === 'DELETE') {
    const otra = alPurgar; alPurgar = null;
    await otra?.();
    if (fallaPurga) return fallo();
    hechos.push('purga'); return responder([]);
  }
  if (tabla === 'supresiones' && metodo === 'PATCH') {
    if (fallaAnotar) return fallo();
    const cambio = JSON.parse(String(init.body));
    alGuardar?.(cambio.terceros_pendientes);
    // El guardado es condicional: si la fila ya no es la versión leída, no toca ninguna. En el doble la versión
    // es la propia lista.
    const leida = url.searchParams.get('xmin');
    if (leida && leida !== `eq.${JSON.stringify(pendientes)}`) return responder([]);
    pendientes = cambio.terceros_pendientes;
    listas.push(pendientes);
    fila = { ...fila, ...cambio };
    hechos.push(pendientes.some(p => p.tercero === 'constancia_envios') ? 'anotada' : 'limpia');
    return responder([{ socio_id: 'socia-1' }]);
  }
  if (tabla === 'supresiones') {
    if (fallaLeerAnotado) return fallo();
    const leida = { ...fila, studio_id: ESTUDIO, socio_id: 'socia-1', terceros_pendientes: pendientes, ejecutada_en: ejecutadaEn, xmin: JSON.stringify(pendientes) };
    const filtro = url.searchParams.get('terceros_pendientes')?.startsWith('cs.');
    const porMarca = url.searchParams.get('terceros_revisados_en') === 'is.null';
    const casa = porMarca
      ? !fila.terceros_revisados_en && pendientes.some(p => p.tercero === 'stripe_customer' && p.ref === '')
      : pendientes.some(p => p.tercero === 'constancia_envios');
    return uno(filtro && !casa ? [] : [leida]);
  }
  if (tabla === 'solicitudes_derechos') {
    if (metodo === 'PATCH') cerrada = true;
    return uno([solicitud()]);
  }
  if (tabla === 'studios') return uno(url.searchParams.get('exigir_doble_factor') ? [] : [{ id: ESTUDIO, nombre: 'Estudio de prueba' }]);
  if (tabla === 'socios') return uno(url.searchParams.get('stripe_customer_id') ? [] : [{ id: 'socia-1', studio_id: ESTUDIO, borrado_en: suprimida ? '2027-01-01T00:00:00Z' : null, auth_user_id: null, stripe_customer_id: suprimida ? null : cliente }]);
  return uno([]);
}) as typeof fetch;

const { POST } = await import('../../app/api/socios/eliminar/route.ts');
const { PATCH } = await import('../../app/api/socios/solicitudes-derechos/route.ts');
const { reintentarPurgasConstancia } = await import('./purga-constancia-supresion.ts');
const { getSupabaseAdmin } = await import('../db/supabase-admin.ts');

const peticion = (cuerpo: unknown) => new NextRequest('http://x/api', { method: 'POST', headers: { authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(cuerpo) });
const eliminar = async () => { const r = await POST(peticion({ socioId: 'socia-1' })); return { status: r.status, cuerpo: await r.json() }; };
const resolver = async () => (await PATCH(peticion({ id: 'sol-1', accion: 'resolver' }))).status;
const resolverConConstancia = async () => (await PATCH(peticion({ id: 'sol-1', accion: 'resolver', constancia: true, nota: 'He revisado el panel de Stripe y no he podido comprobarlo todo.' }))).status;
const constancia = () => pendientes.filter(p => p.tercero === 'constancia_envios').length;
function reiniciar() { pendientes = []; fila = {}; suprimida = false; fallaPurga = false; fallaAnotar = false; fallaLeerAnotado = false; cerrada = false; cliente = null; ejecutadaEn = '2026-01-01T00:00:00Z'; alPurgar = null; alGuardar = null; listas.length = 0; hechos.length = 0; }

test('purga fallida: queda anotada, no es completa, no se cierra; al reintentar se cierra', async () => {
  reiniciar(); fallaPurga = true;
  const primera = await eliminar();
  assert.equal(primera.status, 200);
  assert.equal(primera.cuerpo.completa, false);
  assert.equal(constancia(), 1);
  assert.equal(await resolver(), 409);
  assert.equal(cerrada, false);

  // Repetir con la purga aún rota no la da por buena ni la duplica.
  assert.equal((await eliminar()).cuerpo.completa, false);
  assert.equal(constancia(), 1);

  fallaPurga = false;
  const segunda = await eliminar();
  assert.equal(segunda.cuerpo.completa, true);
  assert.equal(constancia(), 0);
  assert.equal(await resolver(), 200);
});

test('se anota antes de purgar y se limpia solo después', async () => {
  reiniciar();
  assert.equal((await eliminar()).cuerpo.completa, true);
  assert.deepEqual(hechos, ['anotada', 'purga', 'limpia']);
});

test('sin poder anotar el pendiente no responde como hecha', async () => {
  reiniciar(); fallaPurga = true; fallaAnotar = true;
  assert.notEqual((await eliminar()).cuerpo.completa, true);
});

test('sin poder leer lo anotado no se pisa', async () => {
  reiniciar(); suprimida = true; pendientes = [{ tercero: 'constancia_envios', ref: 'socia-1' }]; fallaLeerAnotado = true;
  assert.equal((await eliminar()).status, 500);
  assert.equal(constancia(), 1);
  assert.deepEqual(hechos, []);
});

test('barrido: si no queda nada más tras una pasada completa, queda comprobada y se puede cerrar', async () => {
  reiniciar(); fallaPurga = true;
  await eliminar();
  assert.equal(await resolver(), 409);
  fallaPurga = false; pendientes = pendientes.filter(p => p.tercero === 'constancia_envios');
  await reintentarPurgasConstancia(getSupabaseAdmin()!);
  assert.equal(constancia(), 0);
  assert.ok(fila.terceros_verificados_en);
  assert.equal(await resolver(), 200);
});

test('barrido: con el borrado roto sigue pendiente; al confirmarse quita solo la constancia', async () => {
  reiniciar(); pendientes = [{ tercero: 'constancia_envios', ref: 'socia-1' }, { tercero: 'stripe_customer', ref: 'cus_x' }];
  const admin = getSupabaseAdmin()!;
  fallaPurga = true;
  assert.deepEqual(await reintentarPurgasConstancia(admin), { cerradas: 0, siguen: 1 });
  assert.equal(constancia(), 1);
  fallaPurga = false;
  assert.deepEqual(await reintentarPurgasConstancia(admin), { cerradas: 1, siguen: 0 });
  assert.deepEqual(pendientes, [{ tercero: 'stripe_customer', ref: 'cus_x' }]);
  assert.deepEqual(await reintentarPurgasConstancia(admin), { cerradas: 0, siguen: 0 });
});

test('sin anotación y con la purga rota, la solicitud tampoco se cierra', async () => {
  reiniciar(); fallaPurga = true; fallaAnotar = true;
  await eliminar();
  assert.deepEqual(pendientes, []);
  assert.equal(await resolver(), 409);
  assert.equal(cerrada, false);
});

test('el primer apunte lleva también sus terceros: otra petición no los pierde', async () => {
  reiniciar(); cliente = 'cus_prueba';
  delete process.env.STRIPE_SECRET_KEY;
  await eliminar();
  assert.deepEqual(listas[0].map(p => p.tercero), ['stripe_customer', 'constancia_envios']);
  assert.deepEqual(pendientes.map(p => p.ref), ['cus_prueba']);
});

test('A/B: B leyó la lista vacía y A falla en Stripe mientras; B no borra lo de A ni da la supresión por hecha', async () => {
  reiniciar(); suprimida = true;
  delete process.env.STRIPE_SECRET_KEY;
  let deA: { cuerpo: { completa?: boolean } } | undefined;
  // B ya ha leído []: antes de que guarde, A (la primera supresión) corre entera y se le queda el cliente sin borrar.
  alPurgar = async () => { suprimida = false; cliente = 'cus_prueba'; deA = await eliminar(); };
  const deB = await eliminar();
  assert.equal(deA?.cuerpo.completa, false);
  assert.equal(deB.cuerpo.completa, false);
  assert.deepEqual(pendientes.map(p => p.ref), ['cus_prueba']);
});

test('si la lista cambia entre leer y guardar, se relee y se conserva lo ajeno', async () => {
  reiniciar(); suprimida = true;
  const ajeno = { tercero: 'cuenta_acceso', ref: 'cuenta-de-otra-peticion' };
  let guardados = 0;
  alGuardar = () => { if (++guardados === 2) pendientes = [...pendientes, ajeno]; };
  const r = await eliminar();
  assert.equal(r.cuerpo.completa, false);
  assert.deepEqual(pendientes, [ajeno]);
});

test('si nunca se consigue guardar, no se certifica ni se dice registrado', async () => {
  reiniciar(); suprimida = true;
  let n = 0;
  alGuardar = () => { pendientes = [{ tercero: 'cuenta_acceso', ref: `cambia-${n++}` }]; };
  const r = await eliminar();
  assert.equal(r.cuerpo.completa, false);
  assert.equal(r.cuerpo.anotado, false);
  assert.match(r.cuerpo.aviso, /no se ha podido registrar/);
});

test('doble fallo (purga y anotación): no se cierra ni con constancia, y el barrido lo recoge por la marca de la base', async () => {
  reiniciar(); suprimida = true; fallaPurga = true; fallaAnotar = true;
  pendientes = [{ tercero: 'stripe_customer', ref: '' }];
  const r = await eliminar();
  assert.equal(r.cuerpo.completa, false);
  assert.equal(r.cuerpo.anotado, false);
  assert.equal(await resolver(), 409);
  assert.equal(await resolverConConstancia(), 409);
  assert.equal(cerrada, false);
  assert.equal(constancia(), 0);
  fallaAnotar = false;
  assert.deepEqual(await reintentarPurgasConstancia(getSupabaseAdmin()!), { cerradas: 0, siguen: 1 });
  assert.equal(constancia(), 1);
  fallaPurga = false;
  assert.deepEqual(await reintentarPurgasConstancia(getSupabaseAdmin()!), { cerradas: 1, siguen: 0 });
  assert.equal(constancia(), 0);
  assert.equal(fila.terceros_verificados_en ?? null, null);
});

test('con un cliente de Stripe por borrar no se cierra a mano, ni dejando constancia', async () => {
  reiniciar(); suprimida = true;
  pendientes = [{ tercero: 'stripe_customer', ref: 'cus_prueba', motivo: 'No se pudo borrar en Stripe' } as Pendiente];
  fila = { terceros_revisados_en: '2026-01-02T00:00:00Z' };
  assert.equal(await resolver(), 409);
  assert.equal(await resolverConConstancia(), 409);
  assert.equal(cerrada, false);
});
