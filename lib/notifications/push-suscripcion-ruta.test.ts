import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// La ruta de verdad sobre una tabla de mentira que aplica los filtros que se le pidan.
const falso = (codigo: string) => `data:text/javascript,${encodeURIComponent(codigo)}`;
const DOBLES: Record<string, string> = {
  '@/lib/auth-server': falso(`export const verificarUsuarioSupabase = async () => globalThis.quien; export const verificarSesionStaff = async () => null;`),
  '@/lib/db/supabase-admin': falso(`export const getSupabaseAdmin = () => globalThis.admin;`),
  '@/lib/db/supabase-data-admin': falso(`export const socioAutenticado = async () => null;`),
  '@/lib/app-nativa/app-de-cadena': falso(`export const estudioDeLaApp = async () => null;`),
};
registerHooks({ resolve: (e, c, sig) => (DOBLES[e] ? { url: DOBLES[e], shortCircuit: true } : sig(e, c)) });

type Fila = Record<string, unknown>;
let filas: Fila[] = [];
const consulta = (accion: 'select' | 'delete') => {
  const filtros: [string, unknown][] = [];
  const casan = () => filas.filter((f) => filtros.every(([k, v]) => f[k] === v));
  const q = {
    eq(k: string, v: unknown) { filtros.push([k, v]); return q; },
    maybeSingle: async () => ({ data: casan()[0] ?? null, error: null }),
    then(ok: (r: { error: null }) => void) {
      if (accion === 'delete') { const fuera = new Set(casan()); filas = filas.filter((f) => !fuera.has(f)); }
      ok({ error: null });
    },
  };
  return q;
};
Object.assign(globalThis, { quien: { userId: 'bea' }, admin: { from: () => ({ select: () => consulta('select'), delete: () => consulta('delete') }) } });

const { NextRequest } = await import('next/server');
const ruta = await import('../../app/api/notifications/subscribe/route.ts');
const deAna = { id: '1', user_id: 'ana', endpoint: 'https://push.test/x' };

test('otra cuenta no borra la suscripción de Ana aunque conozca su dirección', async () => {
  filas = [{ ...deAna }];
  await ruta.DELETE(new NextRequest('https://t.test/api/notifications/subscribe', { method: 'DELETE', body: JSON.stringify({ endpoint: deAna.endpoint }) }));
  assert.equal(filas.length, 1);
});

test('ni se entera de que existe', async () => {
  filas = [{ ...deAna }];
  const r = await ruta.GET(new NextRequest(`https://t.test/api/notifications/subscribe?endpoint=${encodeURIComponent(deAna.endpoint)}`));
  assert.equal((await r.json() as { registrada: boolean }).registrada, false);
});

test('su dueña sí la borra', async () => {
  filas = [{ ...deAna, user_id: 'bea' }];
  await ruta.DELETE(new NextRequest('https://t.test/api/notifications/subscribe', { method: 'DELETE', body: JSON.stringify({ endpoint: deAna.endpoint }) }));
  assert.equal(filas.length, 0);
});
