import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// Quién puede registrar un iPhone con la app Tentare Manager: solo el equipo de ese estudio. La ruta de verdad, con la
// sesión y la base de datos de mentira.
const falso = (codigo: string) => `data:text/javascript,${encodeURIComponent(codigo)}`;
const DOBLES: Record<string, string> = {
  '@/lib/auth-server': falso(`export const verificarUsuarioSupabase = async () => ({ userId: 'u-1' }); export const verificarSesionStaff = async () => globalThis.equipo;`),
  '@/lib/db/supabase-admin': falso(`export const getSupabaseAdmin = () => globalThis.admin;`),
  '@/lib/db/supabase-data-admin': falso(`export const socioAutenticado = async () => globalThis.clienta;`),
  '@/lib/app-nativa/app-de-cadena': falso(`export const estudioDeLaApp = async (_a, id) => ({ studioId: id });`),
};
registerHooks({ resolve: (e, c, sig) => (DOBLES[e] ? { url: DOBLES[e], shortCircuit: true } : sig(e, c)) });

const guardadas: { studio_id: string; endpoint: string }[] = [];
const consulta: Record<string, unknown> = new Proxy({}, {
  get: (_t, k) => (k === 'then' ? (ok: (r: unknown) => void) => ok({ error: null }) : k === 'maybeSingle' ? async () => ({ data: null, error: null }) : () => consulta),
});
const mundo = globalThis as unknown as { admin: unknown; equipo: { studioId: string } | null; clienta: { id: string } | null };
let retiradas = 0;
mundo.admin = { from: () => ({ select: () => consulta, delete: () => { retiradas++; return consulta; }, upsert: async (f: (typeof guardadas)[number]) => { guardadas.push(f); return { error: null }; } }) };

const { NextRequest } = await import('next/server');
const ruta = await import('../../app/api/notifications/subscribe/route.ts');
const registrar = async (bundleId: string, equipo: string | null, clienta: boolean) => {
  guardadas.length = 0;
  retiradas = 0;
  mundo.equipo = equipo ? { studioId: equipo } : null;
  mundo.clienta = clienta ? { id: 'so-1' } : null;
  const r = await ruta.POST(new NextRequest('https://t.test/api/notifications/subscribe', {
    method: 'POST',
    body: JSON.stringify({ studioId: 'centro', nativo: { token: 'a'.repeat(64), plataforma: 'ios', bundleId }, userAgent: 'TentareManager iOS' }),
  }));
  return { estado: r.status, guardadas: guardadas.length };
};

test('el equipo del estudio registra su iPhone', async () => {
  assert.deepEqual(await registrar('app.tentare.manager', 'centro', false), { estado: 200, guardadas: 1 });
});

test('una clienta no, aunque lo sea de ese estudio; ni el equipo de otro', async () => {
  assert.deepEqual(await registrar('app.tentare.manager', null, true), { estado: 403, guardadas: 0 });
  assert.deepEqual(await registrar('app.tentare.manager', 'otro', true), { estado: 403, guardadas: 0 });
});

test('la app de las alumnas sigue igual, y la de un estudio sin app también', async () => {
  assert.deepEqual(await registrar('app.tentare', null, true), { estado: 200, guardadas: 1 });
  assert.deepEqual(await registrar('app.tentare.marta', 'centro', false), { estado: 403, guardadas: 0 });
});

test('registrar el iPad no retira el iPhone de la misma persona; en la app de las alumnas se retiran los abandonados', async () => {
  await registrar('app.tentare.manager', 'centro', false);
  assert.equal(retiradas, 0);
  await registrar('app.tentare', null, true);
  assert.equal(retiradas, 1);
});
