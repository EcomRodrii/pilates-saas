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

let escrito: Record<string, unknown>[] = [];
const version = 'v1';
const escribe = (fila: Record<string, unknown>) => { escrito.push(fila); return { data: [{ actualizado_en: 'v2' }], error: null }; };
Object.assign(globalThis, {
  adminBio: {
    from: (tabla: string) => {
      assert.equal(tabla, 'studio_bio');
      return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
        insert: (fila: Record<string, unknown>) => ({ select: async () => escribe(fila) }),
        update: (fila: Record<string, unknown>) => ({ eq: (_: string, studio: string) => ({ eq: (__: string, v: string) => ({
          select: async () => (v === version ? escribe({ studio_id: studio, ...fila }) : { data: [], error: null }),
        }) }) }),
      };
    },
    storage: { from: () => ({ list: async () => ({ data: [], error: null }), remove: async () => ({ error: null }) }) },
  },
});
const sesion = (rol: string | null) => Object.assign(globalThis, { sesionBio: rol ? { userId: 'u', studioId: 'studio-1', rol } : null });

const { PUT } = await import('../../app/api/bio/route.ts');
const { POST } = await import('../../app/api/bio/publicar/route.ts');
const { NextRequest } = await import('next/server');

const pedir = (metodo: typeof PUT, cuerpo: unknown = { doc: { bloques: [], studio_id: 'studio-2' }, version: null }) =>
  metodo(new NextRequest('http://tentare.prueba/api/bio?estudio=studio-2', { method: metodo === PUT ? 'PUT' : 'POST', body: JSON.stringify(cuerpo) }));

beforeEach(() => { escrito = []; process.env.BIO_ESTUDIO = 'estudios:studio-1'; sesion('PROPIETARIO'); });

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
  assert.equal(escrito.length, 0);
});

test('solo propietaria y gerencia', async () => {
  for (const rol of ['INSTRUCTOR', 'RECEPCION']) {
    sesion(rol);
    assert.equal((await pedir(PUT)).status, 403);
    assert.equal((await pedir(POST)).status, 403);
  }
  assert.equal(escrito.length, 0);
  sesion('MANAGER');
  assert.equal((await pedir(PUT)).status, 200);
});

test('guardar borrador no toca lo publicado; publicar sí; el estudio sale de la sesión', async () => {
  assert.equal((await pedir(PUT)).status, 200);
  assert.equal(escrito[0]!.studio_id, 'studio-1');
  assert.ok(!('publicado' in escrito[0]!));
  assert.equal((await pedir(POST)).status, 200);
  assert.equal(escrito[1]!.studio_id, 'studio-1');
  assert.deepEqual(escrito[1]!.publicado, escrito[1]!.borrador);
});

test('un cuerpo que no es un documento no se guarda', async () => {
  assert.equal((await pedir(PUT, { texto: 'x' })).status, 400);
  assert.equal(escrito.length, 0);
});

test('no se guarda encima de una versión más nueva', async () => {
  assert.equal((await pedir(PUT, { doc: { bloques: [] }, version: 'vieja' })).status, 409);
  assert.equal(escrito.length, 0);
  assert.equal((await pedir(PUT, { doc: { bloques: [] }, version })).status, 200);
});

test('no se guarda un documento que cita un archivo que ya no está', async () => {
  const foto = 'https://supabase.prueba/storage/v1/object/public/bio-media/studio-1/borrada.jpg';
  assert.equal((await pedir(POST, { doc: { bloques: [{ id: 'g', tipo: 'carrusel', fotos: [foto] }] }, version: null })).status, 409);
  assert.equal(escrito.length, 0);
});
