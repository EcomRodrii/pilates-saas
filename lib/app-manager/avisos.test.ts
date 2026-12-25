import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// Quedarse sin sesión en la app Manager: el iPhone deja de recibir avisos y la salida no se retiene.
const falso = (codigo: string) => `data:text/javascript,${encodeURIComponent(codigo)}`;
const DOBLES: Record<string, string> = {
  '@/lib/student/push-nativo': falso(`export const usarSesionDelEquipo = () => {};
    export const soltarPushNativo = async (ms) => { globalThis.sueltos.push(ms); if (globalThis.colgado) await new Promise(() => {}); };`),
};
registerHooks({ resolve: (e, c, sig) => (DOBLES[e] ? { url: DOBLES[e], shortCircuit: true } : sig(e, c)) });

const mundo = globalThis as unknown as { sueltos: number[]; colgado?: boolean };
mundo.sueltos = [];
const conAgente = (userAgent: string) => Object.defineProperty(globalThis, 'navigator', { value: { userAgent }, configurable: true });
const { callarSinSesion } = await import('./avisos.ts');

test('en la app sale de APNs sin esperar al servidor; en la web no hace nada', async () => {
  conAgente('Mozilla/5.0 Safari');
  await callarSinSesion();
  assert.deepEqual(mundo.sueltos, []);
  conAgente('Mozilla/5.0 TentareApp TentareManager');
  await callarSinSesion();
  assert.deepEqual(mundo.sueltos, [0]);
});

test('si el iPhone no contesta, se sigue igualmente', async () => {
  conAgente('TentareManager');
  mundo.colgado = true;
  const antes = Date.now();
  await callarSinSesion();
  assert.ok(Date.now() - antes < 4000);
});
