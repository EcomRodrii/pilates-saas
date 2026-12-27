import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reconciliarPush, duenoDe, anotarDueno, entraAhora, soltarSinSesion } from './push-dueno.ts';
import { activarPush, reapuntarPushPanel, soltarDispositivoEnServidor } from './push-client.ts';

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

// ── Volver a entrar en el panel con la cuenta que cerró sesión aquí ─────────
type Navegador = { serviceWorker: { getRegistration?: () => Promise<unknown> } };
type ConPermiso = { permission?: string };
const altas = async (accion: () => Promise<void>, permiso = 'granted') => {
  const original = globalThis.fetch;
  const vistas: { metodo: string; estudio?: string }[] = [];
  (navigator as unknown as Navegador).serviceWorker.getRegistration = async () => regs[0];
  (Notification as unknown as ConPermiso).permission = permiso;
  globalThis.fetch = async (_u, o) => {
    vistas.push({ metodo: o?.method ?? 'GET', ...(o?.body ? { estudio: (JSON.parse(String(o.body)) as { studioId?: string }).studioId } : {}) });
    return new Response(JSON.stringify({ registrada: false }), { status: 200 });
  };
  try { await accion(); } finally { globalThis.fetch = original; }
  return vistas.filter((v) => v.metodo === 'POST').map((v) => v.estudio);
};
const conToJSON = (reg: Reg) => {
  const pedir = reg.pushManager.getSubscription;
  reg.pushManager.getSubscription = async () => { const s = await pedir(); return s ? { ...s as object, toJSON: () => s } : null; };
};

test('sale y vuelve a entrar la misma cuenta: sus avisos se apuntan solos, una vez', async () => {
  const { panel } = montar();
  conToJSON(panel);
  await soltarDispositivoEnServidor(token('vieja'));
  assert.equal(duenoDe(panel), '');
  assert.deepEqual(await altas(() => reapuntarPushPanel('estudio-1', token('vieja'))), ['estudio-1']);
  assert.equal(duenoDe(panel), 'vieja');
  assert.deepEqual(await altas(() => reapuntarPushPanel('estudio-1', token('vieja'))), []);
});

test('entra otra cuenta: no se le apuntan, y quien los tenía los recupera cuando vuelve', async () => {
  const { panel } = montar();
  conToJSON(panel);
  await soltarDispositivoEnServidor(token('vieja'));
  assert.deepEqual(await altas(() => reapuntarPushPanel('estudio-1', token('nueva'))), []);
  await soltarDispositivoEnServidor(token('nueva'));
  assert.deepEqual(await altas(() => reapuntarPushPanel('estudio-1', token('nueva'))), []);
  assert.deepEqual(await altas(() => reapuntarPushPanel('estudio-1', token('vieja'))), ['estudio-1']);
});

test('si otra cuenta los activa aquí, dejan de ser de la anterior', async () => {
  const { panel } = montar();
  conToJSON(panel);
  await soltarDispositivoEnServidor(token('vieja'));
  anotarDueno(panel, 'nueva');
  await soltarDispositivoEnServidor(token('nueva'));
  assert.deepEqual(await altas(() => reapuntarPushPanel('estudio-1', token('vieja'))), []);
});

test('sin permiso, o con los avisos apagados, no se vuelve a apuntar nada', async () => {
  const { panel } = montar();
  conToJSON(panel);
  await soltarDispositivoEnServidor(token('vieja'));
  assert.deepEqual(await altas(() => reapuntarPushPanel('estudio-1', token('vieja')), 'denied'), []);
  panel.viva = false;
  assert.deepEqual(await altas(() => reapuntarPushPanel('estudio-1', token('vieja'))), []);
});

test('los recupera el panel en el ordenador y en el móvil, y nunca de kiosco ni en la app', () => {
  const lee = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
  for (const f of ['components/layout/dashboard-shell.tsx', 'components/manager/recuperar-avisos.tsx']) assert.match(lee(f), /void recuperarAvisosDelPanel\(/, f);
  assert.match(lee('app/manager/(app)/layout.tsx'), /<ShellManager><RecuperarAvisos \/>/);
  const recuperar = lee('lib/gestion/avisos-dispositivo.ts').split('export async function recuperarAvisosDelPanel')[1];
  const [antes] = recuperar.split('reapuntarPushPanel(');
  assert.match(antes, /if \(enAppManager\(\)\) return;/);
  assert.match(antes, /if \(kioscoDe\(leerMarca\([^)]*CLAVE_KIOSCO\)\), usuarioDeLaSesion\(localStorage\)\)\) return;/);
});

test('con la sesión caducada y sin red, soltar los avisos no retiene la salida ni llega tarde', async () => {
  const { panel } = montar();
  let contestar = (c: Record<string, string>) => { void c; };
  const original = globalThis.fetch;
  let pedidas = 0;
  globalThis.fetch = async () => { pedidas += 1; return new Response('{}', { status: 200 }); };
  try {
    await soltarDispositivoEnServidor(() => new Promise((ok) => { contestar = ok; }), 'panel', 20);
    assert.equal(panel.viva, false); // anulada en el navegador, que no necesita red
    // Lo de quien salió llega cuando ya ha activado los suyos quien entra: no se tocan.
    panel.viva = true;
    contestar({ Authorization: 'Bearer x' });
    await new Promise((ok) => setTimeout(ok, 20));
    assert.equal(panel.viva, true);
    assert.equal(pedidas, 0);
  } finally { globalThis.fetch = original; }
});

// Cerrar sesión mientras se reapuntan: el alta no puede quedar viva en este dispositivo.
const carrera = async (cuando: 'antes-del-alta' | 'alta-en-vuelo' | 'alta-colgada') => {
  const { panel } = montar();
  conToJSON(panel);
  await soltarDispositivoEnServidor(token('vieja'));
  const original = globalThis.fetch;
  (navigator as unknown as Navegador).serviceWorker.getRegistration = async () => panel;
  (Notification as unknown as ConPermiso).permission = 'granted';
  let fila = false;
  let soltar = () => {};
  const retenida = new Promise<void>((ok) => { soltar = ok; });
  let llegado = () => {};
  const espera = new Promise<void>((ok) => { llegado = ok; });
  globalThis.fetch = async (_u, o) => {
    const metodo = o?.method ?? 'GET';
    if (metodo === 'DELETE') { fila = false; return new Response('{}'); }
    if ((metodo === 'GET') === (cuando === 'antes-del-alta')) { llegado(); await retenida; }
    if (metodo === 'POST') fila = true;
    return new Response(JSON.stringify({ registrada: false }));
  };
  try {
    const reapunte = reapuntarPushPanel('estudio-1', token('vieja'));
    await espera;
    const salida = soltarDispositivoEnServidor(token('vieja'), 'panel', 60);
    if (cuando !== 'alta-colgada') setTimeout(soltar, 10);
    await salida;
    if (cuando === 'alta-colgada') soltar();
    await reapunte;
  } finally { globalThis.fetch = original; }
  return { fila, viva: panel.viva };
};

test('salir antes de que se mande el alta: no se manda', async () => {
  assert.equal((await carrera('antes-del-alta')).fila, false);
});
test('salir con el alta en vuelo: se borra después de que llegue', async () => {
  assert.equal((await carrera('alta-en-vuelo')).fila, false);
});
test('salir con el alta colgada: se anula en el navegador, llegue o no', async () => {
  assert.equal((await carrera('alta-colgada')).viva, false);
});

// ── Dos pestañas: cada una tiene su copia del módulo y comparten el almacén del navegador ──
const enDosPestanas = async (entreTanto: (otra: typeof import('./push-client.ts'), cambiar: (sub: string) => void) => Promise<void>) => {
  const { panel } = montar();
  conToJSON(panel);
  await soltarDispositivoEnServidor(token('vieja'));
  const otra = await import(`./push-client.ts?otra=${Math.random()}`) as typeof import('./push-client.ts');
  const original = globalThis.fetch;
  (navigator as unknown as Navegador).serviceWorker.getRegistration = async () => panel;
  (Notification as unknown as ConPermiso).permission = 'granted';
  let quien = 'vieja';
  let fila: string | null = null;
  let soltar = () => {};
  const retenida = new Promise<void>((ok) => { soltar = ok; });
  let llegado = () => {};
  const espera = new Promise<void>((ok) => { llegado = ok; });
  globalThis.fetch = async (_u, o) => {
    if (o?.method === 'DELETE') { fila = null; return new Response('{}'); }
    if (o?.method === 'POST') { llegado(); await retenida; fila = 'vieja'; }
    return new Response(JSON.stringify({ registrada: false }));
  };
  try {
    const reapunte = reapuntarPushPanel('estudio-1', () => token(quien)());
    await espera;
    await entreTanto(otra, (s) => { quien = s; });
    soltar();
    await reapunte;
  } finally { globalThis.fetch = original; }
  // Llega algo a este navegador solo si el servidor tiene la fila Y la suscripción sigue viva.
  return { llegan: fila !== null && panel.viva, dueno: duenoDe(panel) };
};

test('dos pestañas: se cierra sesión en una mientras la otra reapunta, y no queda nada vivo', async () => {
  const r = await enDosPestanas((otra) => otra.soltarDispositivoEnServidor(token('vieja')));
  assert.equal(r.llegan, false);
});

test('dos pestañas: entra otra cuenta mientras se reapunta, y lo de la anterior ni llega ni se le apunta a ella', async () => {
  const r = await enDosPestanas(async (_otra, cambiar) => { cambiar('nueva'); await reconciliarPush('nueva', nadie); });
  assert.equal(r.llegan, false);
  assert.notEqual(r.dueno, 'nueva');
});

test('sesión revocada o caducada: fuera sus avisos en esa app; ni los de otra cuenta, otra sesión u otra app', async () => {
  const cerrada = { quien: 'vieja', sesion: 's1' };
  let r = montar();
  await soltarSinSesion('panel', cerrada);
  assert.deepEqual([r.panel.viva, r.ana.viva, r.bea.viva], [false, true, true]);
  r = montar();
  await soltarSinSesion('panel', { quien: 'otra', sesion: 's1' });
  assert.equal(r.panel.viva, true);
  r = montar();
  anotarDueno(r.panel, 'vieja', 's2');
  await soltarSinSesion('panel', cerrada);
  assert.equal(r.panel.viva, true, 'su otra sesión sigue valiendo');
  r = montar();
  await soltarDispositivoEnServidor(token('vieja'));
  await soltarSinSesion('panel', cerrada);
  assert.equal(r.panel.viva, true);
});

test('los dos clientes sueltan los avisos de la sesión que quitan', () => {
  for (const [f, ambito] of [['lib/db/supabase.ts', 'panel'], ['lib/db/supabase-portal.ts', 'alumna']]) {
    assert.match(readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8'), new RegExp(`alQuitarSesion\\([^\n]*soltarSinSesion\\('${ambito}'`), f);
  }
});

test('cerrar sesión con la activación a mano en vuelo: se borra después y no queda apuntada', async () => {
  const { panel } = montar();
  conToJSON(panel);
  process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = 'AAAA';
  const sw = (navigator as unknown as { serviceWorker: Record<string, unknown> }).serviceWorker;
  Object.assign(sw, { register: async () => panel, ready: Promise.resolve() });
  Object.assign(panel.pushManager, { subscribe: async () => { panel.viva = true; return { endpoint: 'https://push.test/', toJSON: () => ({}), unsubscribe: async () => true }; } });
  Object.assign(Notification, { requestPermission: async () => 'granted' });
  const original = globalThis.fetch;
  let fila = false;
  let soltar = () => {};
  const retenida = new Promise<void>((ok) => { soltar = ok; });
  let llegado = () => {};
  const espera = new Promise<void>((ok) => { llegado = ok; });
  globalThis.fetch = async (_u, o) => {
    if (o?.method === 'DELETE') { fila = false; return new Response('{}'); }
    llegado(); await retenida; fila = true;
    return new Response('{}');
  };
  try {
    const activando = activarPush('estudio-1', token('vieja'));
    await espera;
    const saliendo = soltarDispositivoEnServidor(token('vieja'));
    setTimeout(soltar, 10);
    await saliendo;
    assert.equal((await activando).ok, false);
  } finally { globalThis.fetch = original; }
  assert.equal(fila, false);
  assert.equal(duenoDe(panel), '');
});

test('las altas de la app de la alumna también pasan por la puerta que mira si se ha salido', () => {
  const codigo = readFileSync(new URL('../student/push.ts', import.meta.url), 'utf8');
  const mandan = codigo.split("method: 'POST'").length - 1;
  assert.ok(mandan >= 2);
  assert.equal(codigo.split('await altaSeguida(').length - 1, 2);
});


test('entrar con otra cuenta quita los avisos de las dos apps, aunque la sesión anterior siga guardada', async () => {
  const { panel, ana } = montar();
  anotarDueno(panel, 'propietaria');
  guardado.set('sb-portal-auth', JSON.stringify({ user: { id: 'vieja' } }));
  await reconciliarPush('nueva', nadie, undefined, 'panel');
  assert.deepEqual([panel.viva, ana.viva], [false, false]);
});
