import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { NextRequest, NextResponse } from 'next/server.js';

// Ejecuta las rutas de Next con su validación real y dobles solo para sesión,
// base de datos y transporte. Ningún test manda avisos ni toca producción.
const require = createRequire(import.meta.url);
const consultas: { tabla: string; pasos: unknown[][] }[] = [];
let resultados: unknown[] = [];
let autorizada = true;
let activa = true;
let emisiones = 0;
let moderadora = false;
const admin = { rpc(funcion: string, args: unknown) {
  consultas.push({ tabla: funcion, pasos: [['rpc', args]] });
  const resolver = () => Promise.resolve(resultados.shift() ?? { data: null, error: null });
  return { single: resolver, then: (ok: (r: unknown) => void, no: (e: unknown) => void) => resolver().then(ok, no) };
}, from(tabla: string) {
  const pasos: unknown[][] = [];
  consultas.push({ tabla, pasos });
  const q: Record<string, unknown> = {};
  for (const metodo of ['select', 'update', 'eq', 'or', 'limit', 'neq', 'is', 'not', 'order', 'gt', 'upsert', 'delete', 'in']) q[metodo] = (...args: unknown[]) => { pasos.push([metodo, ...args]); return q; };
  const resolver = () => Promise.resolve(resultados.shift() ?? { data: null, error: null });
  q.single = resolver; q.maybeSingle = resolver;
  q.then = (ok: (r: unknown) => void, no: (e: unknown) => void) => resolver().then(ok, no);
  return q;
} };
const dobles = {
  exigirPermiso: async (_r: unknown, permiso: string) => moderadora && permiso === 'app.moderate' ? { admin: { userId: 'operadora-real' } } : { error: NextResponse.json({ error: 'No autorizado' }, { status: 403 }) },
  registrar: async () => {},
  sesionDeAlumna: async () => autorizada ? { admin, socioId: 'socia-yo', userId: 'cuenta-yo' } : { fallo: NextResponse.json({ error: 'No autorizado' }, { status: 401 }) },
  nombreUsuarioDe: async () => 'Auto123', amigasActivas: async () => activa, AMIGAS_APAGADAS: 'Apagadas',
  verificarUsuarioSupabase: async () => autorizada ? { userId: 'cuenta-yo' } : null,
  verificarSesionStaff: async () => null, socioAutenticado: async () => 'socia-yo', getSupabaseAdmin: () => admin,
  enforceRateLimit: async () => null,
  errorPeticion: (error: string, status = 400) => NextResponse.json({ error }, { status }),
  errorInterno: () => NextResponse.json({ error: 'Error interno' }, { status: 500 }),
  emitirAmigaAvisa: async () => { emisiones++; return true; }, emitirAmigaSolicitud: async () => {}, emitirAmigaResponde: async () => {},
};
Object.assign(globalThis, { __socialEndpointDobles: dobles });

async function ruta(archivo: string) {
  const simuladas = new Set(['@/lib/social/amigas-servidor', '@/lib/rate-limit', '@/lib/errores-servidor', '@/lib/notifications/emit', '@/lib/auth-server', '@/lib/db/supabase-admin', '@/lib/db/supabase-data-admin', '@/lib/interno/auth', '@/lib/interno/auditoria']);
  const r = await build({
    entryPoints: [archivo], bundle: true, write: false, platform: 'node', format: 'cjs', packages: 'external',
    plugins: [{ name: 'fronteras', setup(b) {
      b.onResolve({ filter: /^@\// }, (a) => simuladas.has(a.path) ? { path: a.path, namespace: 'doble' } : undefined);
      b.onLoad({ filter: /.*/, namespace: 'doble' }, () => ({ contents: Object.keys(dobles).map((k) => `export const ${k} = globalThis.__socialEndpointDobles.${k};`).join('\n') }));
    } }],
  });
  const m = { exports: {} };
  new Function('require', 'module', 'exports', r.outputFiles[0].text)(require, m, m.exports);
  return m.exports as { POST: (r: NextRequest) => Promise<Response>; GET: (r: NextRequest) => Promise<Response> };
}
const nombre = await ruta('app/api/public/social/nombre-usuario/route.ts');
const amigas = await ruta('app/api/public/social/amigas/route.ts');
const req = (body: unknown) => new NextRequest('http://localhost/api/public/social/amigas', { method: 'POST', body: JSON.stringify(body) });
function reiniciar() { consultas.length = 0; resultados = []; autorizada = true; activa = true; emisiones = 0; moderadora = false; }

test('editar usuario exige sesión y nunca usa la identidad que llegue en el cuerpo', async () => {
  reiniciar(); autorizada = false;
  assert.equal((await nombre.POST(req({ studioId: 'estudio', nombre: 'Ana123' }))).status, 401);
  assert.equal(consultas.length, 0);
  autorizada = true;
  resultados = [{ data: { nombre: 'Ana123', elegido: true, cambios: 1 }, error: null }];
  assert.equal((await nombre.POST(req({ studioId: 'estudio', nombre: 'Ana123', auth_user_id: 'otra' }))).status, 200);
  assert.equal(consultas[0].tabla, 'cambiar_nombre_usuario');
  assert.deepEqual(consultas[0].pasos[0], ['rpc', { p_auth_user_id: 'cuenta-yo', p_nombre: 'ana123' }]);
});

test('usuario inválido, ocupado y límite agotado devuelven errores accionables', async () => {
  reiniciar();
  assert.equal((await nombre.POST(req({ studioId: 'estudio', nombre: 'con espacios' }))).status, 400);
  for (const code of ['23505', 'P0001']) {
    resultados = [{ error: { code, message: 'USERNAME_CHANGE_LIMIT' } }];
    assert.equal((await nombre.POST(req({ studioId: 'estudio', nombre: 'Ana123' }))).status, 409);
  }
});

test('invitar exige amistad aceptada y plaza de la remitente en esa clase de ese estudio', async () => {
  reiniciar();
  const b = { studioId: 'estudio', accion: 'avisar', amigaSocioId: 'socia-amiga', sesionId: 'clase' };
  resultados = [{ data: [], error: null }];
  assert.equal((await amigas.POST(req(b))).status, 403);
  const relacion = { data: [{ id: 'rel', estado: 'aceptada', solicitante_id: 'socia-yo', destinataria_id: 'socia-amiga' }], error: null };
  const clase = { data: { inicio: '2099-01-01T10:00:00Z', cancelada: false }, error: null };
  resultados = [relacion, clase, { data: null, error: null }];
  assert.equal((await amigas.POST(req(b))).status, 409);
  assert.equal(emisiones, 0);
  resultados = [relacion, clase, { data: { id: 'reserva' }, error: null }];
  assert.equal((await amigas.POST(req(b))).status, 200);
  assert.equal(emisiones, 1);
  const reserva = consultas.find((c) => c.tabla === 'reservas');
  for (const [k, v] of [['studio_id', 'estudio'], ['socio_id', 'socia-yo'], ['sesion_id', 'clase']]) {
    assert.ok(reserva?.pasos.some((p) => p[0] === 'eq' && p[1] === k && p[2] === v));
  }
  // Con plaza en la clase: confirmada, o ya marcada como que ha venido. Nunca en espera, pendiente ni cancelada.
  const estados = reserva?.pasos.find((p) => p[0] === 'in' && p[1] === 'estado')?.[2];
  assert.deepEqual([...(estados as string[])].sort(), ['ASISTIDA', 'CONFIRMADA']);
});


test('si no se pueden leer las preferencias, no se inventan los defaults encendidos', async () => {
  const preferencias = await ruta('app/api/notifications/preferences/route.ts');
  reiniciar();
  resultados = [{ data: null, error: { code: 'fallo-lectura' } }];
  assert.equal((await preferencias.GET(new NextRequest('http://localhost/api/notifications/preferences'))).status, 500);
  resultados = [{ data: [], error: null }];
  const r = await preferencias.GET(new NextRequest('http://localhost/api/notifications/preferences'));
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { prefs: {} });
});

test('un despliegue sin migración mantiene el perfil legible y la edición cerrada', async () => {
  reiniciar();
  resultados = [{ data: null, error: { code: '42703' } }, { data: { nombre: 'Legado123' }, error: null }];
  const r = await nombre.GET(new NextRequest('http://localhost/api/public/social/nombre-usuario?studioId=estudio'));
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { nombre: 'Legado123', edicionDisponible: false });
  resultados = [{ error: { code: 'PGRST202' } }];
  assert.equal((await nombre.POST(req({ studioId: 'estudio', nombre: 'ana123' }))).status, 503);
  assert.ok(!consultas.some(c => c.pasos.some(p => p[0] === 'update')));
});

test('la política denegada devuelve un mensaje genérico, sin filtrar el catálogo', async () => {
  reiniciar();
  resultados = [{ error: { code: 'P0001', message: 'USERNAME_POLICY_DENIED' } }];
  const r = await nombre.POST(req({ studioId: 'estudio', nombre: 'admin' }));
  assert.equal(r.status, 400);
  assert.deepEqual(await r.json(), { error: 'Elige otro nombre de usuario.' });
  assert.equal((await nombre.POST(req({ studioId: 'estudio', nombre: '@ana123' }))).status, 400);
});

test('la moderación exige permiso interno y obtiene el actor de la sesión, nunca del cuerpo', async () => {
  const rutaModeracion = await ruta('app/api/interno/nombres-usuario/route.ts');
  reiniciar();
  const b = { accion: 'revisar', cuenta: '12345678-1234-1234-1234-123456789012', motivo: 'Revisión humana justificada', p_actor: 'atacante' };
  assert.equal((await rutaModeracion.POST(req(b))).status, 403);
  assert.equal(consultas.length, 0);
  moderadora = true;
  resultados = [{ data: null, error: null }];
  assert.equal((await rutaModeracion.POST(req(b))).status, 200);
  assert.equal(consultas[0].tabla, 'moderar_nombre_usuario');
  assert.deepEqual(consultas[0].pasos[0][1], {
    p_actor: 'operadora-real', p_accion: 'revisar', p_motivo: b.motivo, p_cuenta: b.cuenta,
    p_nombre: null, p_tipo: null, p_modo: 'exacto', p_studio: null, p_activo: true,
  });
  assert.equal((await rutaModeracion.POST(req({ ...b, motivo: 'no' }))).status, 400);
});

test('una excepción que conserva el derecho gratuito lo comunica solo a su propia cuenta', async () => {
  reiniciar();
  resultados = [
    { data: { nombre: 'Legado482', elegido: true, cambios: 2, estado: 'exception' }, error: null },
    { data: { cambio_gratuito: true }, error: null },
  ];
  const r = await nombre.GET(new NextRequest('http://localhost/api/public/social/nombre-usuario?studioId=estudio'));
  assert.equal((await r.json()).cambioGratuito,true);
  assert.equal(consultas[1].tabla,'nombres_usuario_revision');
  assert.ok(consultas[1].pasos.some(p => p[0] === 'eq' && p[1] === 'auth_user_id' && p[2] === 'cuenta-yo'));
});

const bloquear = await ruta('app/api/public/social/companeras/[id]/bloquear/route.ts');
const aceptar = await ruta('app/api/public/social/companeras/[id]/aceptar/route.ts');
const conId = { params: Promise.resolve({ id: 'comp-1' }) };
type ConParams = (r: NextRequest, c: typeof conId) => Promise<Response>;

test('bloquear nunca reescribe un bloqueo que ya existe (la bloqueada no puede quedárselo)', async () => {
  reiniciar();
  resultados = [{ data: { id: 'comp-1', solicitante_id: 'socia-yo', destinataria_id: 'otra', estado: 'bloqueada', bloqueada_por: 'otra' }, error: null }];
  assert.equal((await (bloquear.POST as unknown as ConParams)(req({ studioId: 'estudio' }), conId)).status, 200);
  const escritura = consultas.find((c) => c.pasos.some((p) => p[0] === 'update'));
  assert.ok(escritura?.pasos.some((p) => p[0] === 'neq' && p[1] === 'estado' && p[2] === 'bloqueada'), 'la escritura se condiciona en la base de datos');
});

test('aceptar solo escribe sobre una solicitud que sigue pendiente', async () => {
  reiniciar();
  resultados = [{ data: { id: 'comp-1', solicitante_id: 'otra', destinataria_id: 'socia-yo', estado: 'pendiente' }, error: null }];
  await (aceptar.POST as unknown as ConParams)(req({ studioId: 'estudio' }), conId);
  const escritura = consultas.find((c) => c.pasos.some((p) => p[0] === 'update'));
  assert.ok(escritura?.pasos.some((p) => p[0] === 'eq' && p[1] === 'estado' && p[2] === 'pendiente'));
});
