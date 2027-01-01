import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// Las rutas de /api/bio de verdad. Simulados: la sesión, la base y lo que solo existe dentro de Next.
const falso = (codigo: string) => `data:text/javascript,${encodeURIComponent(codigo)}`;
const DOBLES: Record<string, string> = {
  'server-only': falso(''),
  stripe: falso('export default class {}'),
  'next/cache': falso('export const unstable_cache = (f) => f;'),
  '@/lib/studio-seo': falso('export const getStudioSeo = async () => null;'),
  '@/lib/theme-data': falso('export const getThemePublicado = async () => ({});'),
  '@/lib/auth-server': falso('export const verificarSesionStaff = async () => globalThis.sesionBio;'),
  '@/lib/db/supabase-admin': falso('export const getSupabaseAdmin = () => globalThis.adminBio;'),
  '@/lib/errores-servidor': falso('export const errorInterno = () => new Response(null, { status: 500 });'),
};
registerHooks({ resolve: (e, c, sig) => (DOBLES[e] ? { url: DOBLES[e], shortCircuit: true } : sig(e, c)) });
process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://supabase.prueba';

const { almacenFalso, f } = await import('./almacen-falso.ts');
let base = almacenFalso({ fila: null });
// El cliente es siempre el mismo objeto; lo que hay detrás se renueva en cada prueba.
Object.assign(globalThis, { adminBio: { from: () => (base.admin as never as { from: () => unknown }).from(), get storage() { return base.admin.storage; } } });
const sesion = (rol: string | null) => Object.assign(globalThis, { sesionBio: rol ? { userId: 'u', studioId: 'studio-1', rol } : null });

const { PUT } = await import('../../app/api/bio/route.ts');
const { POST } = await import('../../app/api/bio/publicar/route.ts');
const { NextRequest } = await import('next/server');

const pedir = (metodo: typeof PUT, cuerpo: unknown = { doc: { bloques: [], studio_id: 'studio-2' }, version: null }) =>
  metodo(new NextRequest('http://tentare.prueba/api/bio?estudio=studio-2', { method: metodo === PUT ? 'PUT' : 'POST', body: JSON.stringify(cuerpo) }));

beforeEach(() => { base = almacenFalso({ fila: null }); process.env.BIO_ESTUDIO = 'estudios:studio-1'; sesion('PROPIETARIO'); });

test('sin sesión 401, apagada 404, y sin escribir', async () => {
  for (const ruta of [PUT, POST]) {
    sesion(null);
    assert.equal((await pedir(ruta)).status, 401);
    sesion('PROPIETARIO');
    process.env.BIO_ESTUDIO = 'estudios:studio-2';
    assert.equal((await pedir(ruta)).status, 404);
    process.env.BIO_ESTUDIO = '';
    assert.equal((await pedir(ruta)).status, 404);
  }
  assert.equal(base.estado.escrito.length, 0);
});

test('solo propietaria y gerencia', async () => {
  for (const rol of ['INSTRUCTOR', 'RECEPCION']) {
    sesion(rol);
    assert.equal((await pedir(PUT)).status, 403);
    assert.equal((await pedir(POST)).status, 403);
  }
  assert.equal(base.estado.escrito.length, 0);
  sesion('MANAGER');
  assert.equal((await pedir(PUT)).status, 200);
});

test('guardar borrador no toca lo publicado; publicar sí; el estudio sale de la sesión', async () => {
  const r = await (await pedir(PUT)).json();
  assert.equal(base.estado.escrito[0]!.studio_id, 'studio-1');
  assert.ok(!('publicado' in base.estado.escrito[0]!));
  assert.equal((await pedir(POST, { doc: { bloques: [] }, version: r.version })).status, 200);
  assert.equal(base.estado.escrito[1]!.studio_id, 'studio-1');
  assert.deepEqual(base.estado.escrito[1]!.publicado, base.estado.escrito[1]!.borrador);
});

test('un cuerpo que no es un documento no se guarda', async () => {
  assert.equal((await pedir(PUT, { texto: 'x' })).status, 400);
  assert.equal(base.estado.escrito.length, 0);
});

test('no se guarda encima de una versión más nueva', async () => {
  base = almacenFalso({ fila: { actualizado_en: 'v1' } });
  assert.equal((await pedir(PUT, { doc: { bloques: [] }, version: 'vieja' })).status, 409);
  assert.equal((await pedir(PUT, { doc: { bloques: [] }, version: null })).status, 409);
  assert.equal(base.estado.escrito.length, 0);
  assert.equal((await pedir(PUT, { doc: { bloques: [] }, version: 'v1' })).status, 200);
});

const conFotos = (...fotos: string[]) => ({ bloques: [{ id: 'g', tipo: 'carrusel', fotos }] });
const nombreDe = (n: string) => n.replace(/^.*__/, '');

test('no se guarda un documento que cita un archivo que ya no está', async () => {
  assert.equal((await pedir(POST, { doc: conFotos(f(1)), version: null })).status, 409);
  assert.equal(base.estado.escrito.length, 0);
});

test('el borrador no publica nada; publicar copia, y republicar retira la copia anterior', async () => {
  base.poner('bio-borrador', f(1));
  base.poner('bio-borrador', f(2));
  const r1 = await (await pedir(PUT, { doc: conFotos(f(1)), version: null })).json();
  assert.deepEqual(base.nombres('bio-media'), []);

  const r2 = await (await pedir(POST, { doc: conFotos(f(1)), version: r1.version })).json();
  const primera = base.nombres('bio-media');
  assert.deepEqual(primera.map(nombreDe), [f(1)]);
  assert.notEqual(primera[0], f(1));

  const r3 = await (await pedir(POST, { doc: conFotos(f(2)), version: r2.version })).json();
  assert.equal(r3.sinBorrar, false);
  assert.deepEqual(base.nombres('bio-media').map(nombreDe), [f(2)]);
  assert.deepEqual(base.nombres('bio-borrador'), [f(1), f(2)]);
});

test('sin escritura confirmada: el conflicto y la copia fallida no dejan copias; un error ambiguo no borra nada', async () => {
  base = almacenFalso({ fila: { actualizado_en: 'v1' } });
  base.poner('bio-borrador', f(1));
  assert.equal((await pedir(POST, { doc: conFotos(f(1)), version: 'vieja' })).status, 409);
  base.fallos.copiar = true;
  assert.equal((await pedir(POST, { doc: conFotos(f(1)), version: 'v1' })).status, 500);
  assert.deepEqual(base.nombres('bio-media'), []);
  base.fallos.copiar = false;
  base.fallos.escribir = { code: '500', message: 'corte' };
  assert.equal((await pedir(POST, { doc: conFotos(f(1)), version: 'v1' })).status, 500);
  assert.equal(base.nombres('bio-media').length, 1); // lo recoge la limpieza si la fila no lo cita
});

test('si no se puede retirar la copia anterior, se publica y se avisa', async () => {
  base.poner('bio-borrador', f(1));
  const r1 = await (await pedir(POST, { doc: conFotos(f(1)), version: null })).json();
  base.fallos.borrar = true;
  const r2 = await (await pedir(POST, { doc: conFotos(), version: r1.version })).json();
  assert.equal(r2.sinBorrar, true);
});

test('un archivo sin guardar que está a punto de caducar no se admite; uno ya guardado, sí', async () => {
  const viejo = new Date(Date.now() - 23.5 * 60 * 60_000).toISOString();
  base.poner('bio-borrador', f(1), viejo);
  assert.equal((await pedir(PUT, { doc: conFotos(f(1)), version: null })).status, 409);
  base = almacenFalso({ fila: { actualizado_en: 'v1', borrador: conFotos(f(1)) } });
  base.poner('bio-borrador', f(1), viejo);
  assert.equal((await pedir(PUT, { doc: conFotos(f(1)), version: 'v1' })).status, 200);
});
