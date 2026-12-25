import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reconciliarPush, duenoDe, anotarDueno, entraAhora } from './push-dueno.ts';
import { soltarDispositivoEnServidor } from './push-client.ts';

// Un navegador de mentira con un registro por app; las reglas son las de verdad.
const guardado = new Map<string, string>();
type Reg = { scope: string; viva: boolean; pushManager: { getSubscription(): Promise<unknown> } };
const registro = (ruta: string): Reg => {
  const reg: Reg = {
    scope: `https://tentare.test${ruta}`, viva: true,
    pushManager: { getSubscription: async () => (reg.viva ? { endpoint: `https://push.test${ruta}`, unsubscribe: async () => { reg.viva = false; return true; } } : null) },
  };
  return reg;
};
let regs: Reg[] = [];
const bajas: string[] = [];
let servidor: 'ok' | 'sin-red' | 500 = 'ok';
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { serviceWorker: { getRegistrations: async () => regs } } });
Object.assign(globalThis, {
  window: { PushManager: class {}, Notification: class {} }, PushManager: class {}, Notification: class {},
  localStorage: {
    getItem: (k: string) => guardado.get(k) ?? null,
    setItem: (k: string, v: string) => void guardado.set(k, v),
    removeItem: (k: string) => void guardado.delete(k),
  },
});
globalThis.fetch = async (_u, o) => {
  if (servidor === 'sin-red') throw new TypeError('sin red');
  bajas.push((JSON.parse(String(o!.body)) as { endpoint: string }).endpoint);
  return new Response('{}', { status: servidor === 'ok' ? 200 : servidor });
};
const token = (sub: string) => async () => ({ Authorization: `Bearer a.${Buffer.from(JSON.stringify({ sub })).toString('base64url')}.c` });

const montar = () => {
  guardado.clear(); bajas.length = 0; servidor = 'ok';
  regs = [registro('/'), registro('/portal/ana/'), registro('/portal/bea/')];
  regs.forEach((r) => anotarDueno(r, 'vieja'));
  return { panel: regs[0], ana: regs[1], bea: regs[2] };
};

const nadie = async () => false;

test('otra cuenta entra: fuera las de las dos apps, aunque la anterior siga con sesión, sin hablar con el servidor', async () => {
  const { panel, ana, bea } = montar();
  anotarDueno(panel, 'propietaria');
  await reconciliarPush('nueva', nadie);
  assert.deepEqual([panel.viva, ana.viva, bea.viva], [false, false, false]);
  assert.deepEqual(bajas, []);
});

test('la misma identidad (sus roles y estudios) o una soltada ya en el servidor, se dejan', async () => {
  const { panel, ana, bea } = montar();
  anotarDueno(bea, '');
  await reconciliarPush('vieja', nadie);
  assert.deepEqual([panel.viva, ana.viva, bea.viva], [true, true, true]);
  await reconciliarPush('nueva', nadie);
  assert.equal(bea.viva, true);
});

test('sin dueño apuntado solo la salva un «es tuya» del servidor: sin respuesta también se anula', async () => {
  for (const respuesta of [false, null, true]) {
    const { panel } = montar();
    guardado.clear();
    await reconciliarPush('nueva', async () => respuesta);
    assert.equal(panel.viva, respuesta === true, String(respuesta));
    assert.equal(duenoDe(panel), respuesta ? 'nueva' : null);
  }
});

test('la que se va a reasignar a continuación no se anula', async () => {
  const { ana, bea } = montar();
  guardado.clear();
  await reconciliarPush('nueva', nadie, 'https://push.test/portal/ana/');
  assert.deepEqual([ana.viva, bea.viva], [true, false]);
});

test('cerrar sesión con servidor: borra las filas y conserva la suscripción como soltada', async () => {
  const { ana } = montar();
  await soltarDispositivoEnServidor(token('vieja'), 'alumna');
  assert.equal(bajas.length, 3);
  assert.equal(ana.viva, true);
  assert.equal(duenoDe(ana), '');
});

test('cerrar sesión sin red o con error: se anula en el navegador', async () => {
  for (const fallo of ['sin-red', 500] as const) {
    const { panel, ana, bea } = montar();
    servidor = fallo;
    await soltarDispositivoEnServidor(token('vieja'), 'alumna');
    assert.deepEqual([ana.viva, bea.viva, panel.viva], [false, false, false], String(fallo));
  }
});

test('cerrar la app de la alumna no toca el panel de OTRA cuenta, ni sin red', async () => {
  const { panel, ana } = montar();
  anotarDueno(panel, 'propietaria');
  servidor = 'sin-red';
  await soltarDispositivoEnServidor(token('vieja'), 'alumna');
  assert.deepEqual([panel.viva, ana.viva], [true, false]);
  assert.equal(duenoDe(panel), 'propietaria');
});

test('con la sesión ya muerta (sin token) se anulan las de esa app', async () => {
  const { panel, ana } = montar();
  await soltarDispositivoEnServidor(async () => ({}), 'alumna');
  assert.deepEqual([panel.viva, ana.viva], [true, false]);
});

test('un alta que llega mientras se pregunta al servidor no se anula', async () => {
  const { panel } = montar();
  guardado.clear();
  await reconciliarPush('nueva', async () => { anotarDueno(panel, 'nueva'); return false; });
  assert.equal(panel.viva, true);
});

const sesion = (sub: string, id: string) => ({ Authorization: `Bearer a.${Buffer.from(JSON.stringify({ sub, session_id: id })).toString('base64url')}.c` });

test('volver el foco no es entrar; otra cuenta, o la misma iniciando sesión de nuevo, sí', () => {
  assert.deepEqual(
    [sesion('a', '1'), sesion('a', '1'), sesion('b', '2'), sesion('b', '3')].map((h) => entraAhora('panel', h)),
    [true, false, true, true],
  );
  assert.equal(entraAhora('alumna', sesion('b', '3')), true);
});

test('cerrar sesión no depende de un trozo sin descargar (sin red, `import()` falla)', () => {
  for (const f of ['lib/auth-context.tsx', 'lib/widget/usar-auth-widget.ts', 'lib/widget/usar-datos-widget.ts']) {
    const codigo = readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
    const salida = codigo.match(/(async function signOut\(\)|const logout = )[\s\S]*?\.auth\.signOut\(/)?.[0];
    assert.ok(salida, f);
    assert.doesNotMatch(salida.replace(/\/\/.*$/gm, ''), /import\(/, f);
  }
  for (const f of ['lib/use-socia-session.ts', 'app/app/(global)/cuenta/contrasena/page.tsx']) {
    assert.doesNotMatch(readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8'), /import\('@\/lib\/student\/push'\)/, f);
  }
});
