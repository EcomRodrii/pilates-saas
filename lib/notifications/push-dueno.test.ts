import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reconciliarPush, duenoDe, anotarDueno, anularSinSesion, sesionDe } from './push-dueno.ts';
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

test('otra cuenta en la app: se anulan las de todos los estudios, no la del panel, y sin hablar con el servidor', async () => {
  const { panel, ana, bea } = montar();
  await reconciliarPush('alumna', 'nueva');
  assert.deepEqual([panel.viva, ana.viva, bea.viva], [true, false, false]);
  assert.deepEqual(bajas, []);
});

test('la misma cuenta, o una soltada ya en el servidor, se dejan', async () => {
  const { ana, bea } = montar();
  anotarDueno(bea, '');
  await reconciliarPush('alumna', 'vieja');
  await reconciliarPush('alumna', 'nueva', async () => false);
  assert.deepEqual([ana.viva, bea.viva], [false, true]);
});

test('sin dueño apuntado en el panel manda el servidor: ajena se anula, sin respuesta no se toca', async () => {
  for (const [respuesta, viva] of [[false, false], [null, true], [true, true]] as const) {
    const { panel } = montar();
    guardado.clear();
    await reconciliarPush('panel', 'nueva', async () => respuesta);
    assert.equal(panel.viva, viva, String(respuesta));
    assert.equal(duenoDe(panel), respuesta ? 'nueva' : null);
  }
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
  await reconciliarPush('panel', 'nueva', async () => { anotarDueno(panel, 'nueva'); return false; });
  assert.equal(panel.viva, true);
});

// La propietaria dejó avisos del panel; en el mismo navegador entra una clienta.
const conPanel = () => { const r = montar(); anotarDueno(r.panel, 'propietaria'); return r; };
const sigue = (v: boolean | null) => async () => v;

test('panel caducado o cerrado y entra otra persona en clientes: se anulan sus avisos del panel', async () => {
  for (const sesion of [null, 'tercera']) {
    const { panel, ana } = conPanel();
    await anularSinSesion('panel', 'clienta', async () => sesion, sigue(false));
    assert.deepEqual([panel.viva, ana.viva], [false, true], String(sesion));
  }
});

test('con la sesión del panel viva, o sin poder saberlo (sin red), se quedan', async () => {
  for (const sesion of ['propietaria', undefined]) {
    const { panel } = conPanel();
    await anularSinSesion('panel', 'clienta', async () => sesion, sigue(false));
    assert.equal(panel.viva, true, String(sesion));
  }
});

test('sin dueño apuntado: solo se anula sin sesión en la otra app y si el servidor dice que no es suya', async () => {
  for (const [sesion, respuesta, viva] of [[null, false, false], [null, true, true], [null, null, true], ['alguien', false, true]] as const) {
    const { panel } = montar();
    guardado.clear();
    await anularSinSesion('panel', 'clienta', async () => sesion, sigue(respuesta));
    assert.equal(panel.viva, viva, `${sesion} ${respuesta}`);
  }
});

test('el error al leer la sesión es «no se sabe», no «nadie»', async () => {
  const auth = (error: unknown, id?: string) => ({ getSession: async () => ({ data: { session: id ? { user: { id } } : null }, error }) });
  assert.equal(await sesionDe(auth(new Error('sin red')))(), undefined);
  assert.equal(await sesionDe(auth(null))(), null);
  assert.equal(await sesionDe(auth(null, 'x'))(), 'x');
});

test('sin «Recordar», no ver la sesión de clientes desde otra pestaña no es «nadie»', async () => {
  const nadie = { getSession: async () => ({ data: { session: null }, error: null }) };
  assert.equal(await sesionDe(nadie, () => false)(), undefined);
});
