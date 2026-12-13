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
const admin = { from(tabla: string) {
  const pasos: unknown[][] = [];
  consultas.push({ tabla, pasos });
  const q: Record<string, unknown> = {};
  for (const metodo of ['select', 'update', 'eq', 'or', 'limit', 'neq', 'is']) q[metodo] = (...args: unknown[]) => { pasos.push([metodo, ...args]); return q; };
  const resolver = () => Promise.resolve(resultados.shift() ?? { data: null, error: null });
  q.single = resolver; q.maybeSingle = resolver;
  q.then = (ok: (r: unknown) => void, no: (e: unknown) => void) => resolver().then(ok, no);
  return q;
} };
const dobles = {
  sesionDeAlumna: async () => autorizada ? { admin, socioId: 'socia-yo', userId: 'cuenta-yo' } : { fallo: NextResponse.json({ error: 'No autorizado' }, { status: 401 }) },
  nombreUsuarioDe: async () => 'Auto123', amigasActivas: async () => activa, AMIGAS_APAGADAS: 'Apagadas',
  verificarUsuarioSupabase: async () => autorizada ? { userId: 'cuenta-yo' } : null,
  verificarSesionStaff: async () => null, socioAutenticado: async () => 'socia-yo', getSupabaseAdmin: () => admin,
  enforceRateLimit: async () => null,
  errorPeticion: (error: string, status = 400) => NextResponse.json({ error }, { status }),
  errorInterno: () => NextResponse.json({ error: 'Error interno' }, { status: 500 }),
  emitirAmigaAvisa: async () => { emisiones++; return true; }, emitirAmigaSolicitud: async () => {},
};
Object.assign(globalThis, { __socialEndpointDobles: dobles });

async function ruta(archivo: string) {
  const simuladas = new Set(['@/lib/social/amigas-servidor', '@/lib/rate-limit', '@/lib/errores-servidor', '@/lib/notifications/emit', '@/lib/auth-server', '@/lib/db/supabase-admin', '@/lib/db/supabase-data-admin']);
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
function reiniciar() { consultas.length = 0; resultados = []; autorizada = true; activa = true; emisiones = 0; }

test('editar usuario exige sesión y nunca usa la identidad que llegue en el cuerpo', async () => {
  reiniciar(); autorizada = false;
  assert.equal((await nombre.POST(req({ studioId: 'estudio', nombre: 'Ana123' }))).status, 401);
  assert.equal(consultas.length, 0);
  autorizada = true;
  resultados = [{ data: { nombre: 'Ana123', elegido: true, cambios: 1 }, error: null }];
  assert.equal((await nombre.POST(req({ studioId: 'estudio', nombre: '@Ana123', auth_user_id: 'otra' }))).status, 200);
  assert.ok(consultas[0].pasos.some((p) => p[0] === 'eq' && p[1] === 'auth_user_id' && p[2] === 'cuenta-yo'));
  assert.deepEqual(consultas[0].pasos.find((p) => p[0] === 'update'), ['update', { nombre: 'Ana123' }]);
});

test('usuario inválido, ocupado y límite agotado devuelven errores accionables', async () => {
  reiniciar();
  assert.equal((await nombre.POST(req({ studioId: 'estudio', nombre: 'con espacios' }))).status, 400);
  for (const code of ['23505', 'P0001']) {
    resultados = [{ error: { code, message: 'USERNAME_CHANGE_LIMIT' } }];
    assert.equal((await nombre.POST(req({ studioId: 'estudio', nombre: 'Ana123' }))).status, 409);
  }
});

test('invitar exige amistad aceptada y reserva confirmada de la remitente en ese estudio', async () => {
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
  for (const [k, v] of [['studio_id', 'estudio'], ['socio_id', 'socia-yo'], ['sesion_id', 'clase'], ['estado', 'CONFIRMADA']]) {
    assert.ok(reserva?.pasos.some((p) => p[0] === 'eq' && p[1] === k && p[2] === v));
  }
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
