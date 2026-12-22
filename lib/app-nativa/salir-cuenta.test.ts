import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const falso = (codigo: string) => `data:text/javascript,${encodeURIComponent(codigo)}`;
const DOBLES: Record<string, string> = {
  '@/lib/db/supabase-portal': falso(`export const supabasePortal = { auth: { signOut: async (o) => { globalThis.pasos.push('cerrar-' + o.scope); } } };`),
  '@/lib/student/push': falso(`export const soltarPushDeLaCuenta = async () => { globalThis.pasos.push('soltar-avisos'); if (globalThis.falla) throw new Error('red'); };`),
  '@/lib/app-nativa/mis-estudios': falso(`export const CLAVE_ULTIMO_ESTUDIO = 'ultimo';`),
};
registerHooks({ resolve: (e, c, sig) => (DOBLES[e] ? { url: DOBLES[e], shortCircuit: true } : sig(e, c)) });

const pasos: string[] = [];
const g = Object.assign(globalThis, {
  pasos,
  falla: false,
  localStorage: { removeItem: () => void pasos.push('olvidar-estudio') },
  window: { location: { replace: (u: string) => void pasos.push(`ir-${u}`) } },
});

const { salirDeLaCuenta } = await import('./salir-cuenta.ts');

for (const falla of [false, true]) {
  test(`cerrar sesión suelta los avisos antes de cerrar, solo en este dispositivo${falla ? ', y no se bloquea si falla' : ''}`, async () => {
    pasos.length = 0;
    g.falla = falla;
    await salirDeLaCuenta();
    assert.deepEqual(pasos, ['soltar-avisos', 'cerrar-local', 'olvidar-estudio', 'ir-/app']);
  });
}
