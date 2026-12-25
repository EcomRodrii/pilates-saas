import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// El circuito real de push-nativo.ts; solo se imitan el iPhone (puente) y la sesión.
const falso = (codigo: string) => `data:text/javascript,${encodeURIComponent(codigo)}`;
const DOBLES: Record<string, string> = {
  '@/lib/nativo/puente': falso(`export const permisoPushNativo = async () => 'granted';
    export const quitarPushNativo = async () => { globalThis.apns = false; globalThis.pasos.push('quitar-en-iphone'); return true; };
    export const registrarPushNativo = async () => { globalThis.apns = true; return { token: globalThis.tokenApns ?? 'abc' }; };
    export const datosRegistroToken = async (token) => ({ token, plataforma: 'ios', bundleId: 'app.tentare' });`),
  '@/lib/student/api-publica': falso(`export const portalAuthHeader = async () => (globalThis.sinSesion ? {} : { Authorization: 'Bearer a.' + btoa(JSON.stringify({ sub: globalThis.quien ?? 'yo' })) + '.c' });`),
  '@/lib/student/push-estado': new URL('./push-estado.ts', import.meta.url).href,
};
registerHooks({ resolve: (e, c, sig) => (DOBLES[e] ? { url: DOBLES[e], shortCircuit: true } : sig(e, c)) });

const guardado = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => guardado.get(k) ?? null,
    setItem: (k: string, v: string) => void guardado.set(k, v),
    removeItem: (k: string) => void guardado.delete(k),
  },
});

let altas = 0;
const pasos: string[] = [];
Object.assign(globalThis, { pasos });
const bajas: string[] = [];
let bajaSinRed: 'lanza' | 'cuelga' | null = null;
let bajaFalla = false;
globalThis.fetch = async (_url, o) => {
  if (o?.method === 'POST') { altas++; return Response.json({ endpoint: 'apns://app.tentare/abc' }); }
  if (o?.method === 'DELETE') {
    pasos.push('borrar-en-servidor');
    bajas.push((JSON.parse(String(o.body)) as { endpoint: string }).endpoint);
    if (bajaSinRed === 'lanza') throw new TypeError('sin red');
    if (bajaSinRed === 'cuelga') return new Promise<Response>(() => {});
  }
  if (o?.method === 'DELETE') return new Response('{}', { status: bajaFalla ? 500 : 200 });
  return Response.json({ registrada: false });
};

const push = await import('./push-nativo.ts');
const empezar = () => { guardado.clear(); altas = 0; bajaFalla = false; bajaSinRed = null; pasos.length = 0; bajas.length = 0; };

test('con el permiso concedido y sin registro, el iPhone se registra', async () => {
  empezar();
  await push.renovarPushNativo('estudio');
  assert.equal(altas, 1);
});

for (const falla of [false, true]) {
  test(`apagados en Tentare no se vuelve a registrar${falla ? ', aunque el servidor fallara al borrar' : ''}`, async () => {
    empezar();
    await push.activarPushNativo('estudio');
    bajaFalla = falla;
    await push.desactivarPushNativo();
    altas = 0;
    await push.renovarPushNativo('estudio');
    const contexto = await push.contextoPushNativo('estudio');
    assert.equal(altas, 0);
    assert.equal(contexto.suscrita, false);
    assert.equal(push.avisosNativosApagados(), true);
  });
}

test('activarlos otra vez a mano sí registra', async () => {
  empezar();
  await push.desactivarPushNativo();
  await push.activarPushNativo('estudio');
  assert.equal(altas, 1);
  assert.equal(push.avisosNativosApagados(), false);
});

test('al salir: se quita en el iPhone y se borra SOLO el registro de este aparato', async () => {
  empezar();
  await push.activarPushNativo('estudio');
  pasos.length = 0;
  await push.soltarPushNativo();
  assert.deepEqual(pasos, ['quitar-en-iphone', 'borrar-en-servidor']);
  assert.deepEqual(bajas, ['apns://app.tentare/abc']);
  altas = 0;
  await push.renovarPushNativo('estudio');
  assert.equal(altas, 1, 'quien entra después lo recupera');
});

for (const fallo of ['lanza', 'cuelga'] as const) {
  test(`al salir sin red (la petición ${fallo}): el iPhone deja de recibir igual y cerrar sesión no se queda esperando`, async () => {
    empezar();
    await push.activarPushNativo('estudio');
    bajaSinRed = fallo;
    pasos.length = 0;
    await push.soltarPushNativo(10);
    assert.equal(pasos[0], 'quitar-en-iphone');
  });
}

test('tras reinstalar no hay registro guardado: se quita en el iPhone y no se borra ninguna fila', async () => {
  empezar();
  await push.soltarPushNativo();
  assert.deepEqual(pasos, ['quitar-en-iphone']);
  assert.deepEqual(bajas, []);
});

test('si entra OTRA cuenta, el iPhone pasa a ella ya, sin esperar a la renovación diaria', async () => {
  empezar();
  guardado.set('tentare:push-nativo:endpoint', 'apns://app.tentare/abc');
  guardado.set('tentare:push-nativo:dueno', 'anterior');
  guardado.set('tentare:push-nativo:renovado', String(Date.now()));
  await push.renovarPushNativo('estudio');
  assert.equal(altas, 1);
});

test('salir sin red y entrar otra cuenta cuya alta falla: el iPhone deja APNs', async () => {
  empezar();
  guardado.set('tentare:push-nativo:endpoint', 'apns://app.tentare/abc');
  guardado.set('tentare:push-nativo:dueno', 'anterior');
  bajaSinRed = 'lanza';
  await push.soltarPushNativo(10);
  assert.equal(guardado.get('tentare:push-nativo:dueno'), 'anterior');
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response('{}', { status: 403 });
  pasos.length = 0;
  (globalThis as { apns?: boolean }).apns = true;
  await push.renovarPushNativo('estudio');
  globalThis.fetch = original;
  assert.equal((globalThis as { apns?: boolean }).apns, false);
});

test('entra otra cuenta sin abrir ningún estudio: el iPhone sale de APNs; la misma cuenta, no', async () => {
  for (const [dueno, esperado] of [['anterior', ['quitar-en-iphone']], [null, ['quitar-en-iphone']], ['yo', []]] as const) {
    empezar();
    guardado.set('tentare:push-nativo:endpoint', 'apns://app.tentare/abc');
    if (dueno) guardado.set('tentare:push-nativo:dueno', dueno);
    pasos.length = 0;
    await push.cortarPushNativoAjeno('yo');
    assert.deepEqual(pasos, esperado, String(dueno));
  }
});

test('iPhone registrado antes (sin dueño) con alta fallida: sale de APNs sin esperar a mañana', async () => {
  empezar();
  guardado.set('tentare:push-nativo:endpoint', 'apns://app.tentare/abc');
  guardado.set('tentare:push-nativo:renovado', String(Date.now()));
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response('{}', { status: 403 });
  pasos.length = 0;
  (globalThis as { apns?: boolean }).apns = true;
  await push.renovarPushNativo('estudio');
  globalThis.fetch = original;
  assert.equal((globalThis as { apns?: boolean }).apns, false);
});

test('un corte que coincide con el alta de la cuenta nueva no la deja fuera de APNs', async () => {
  empezar();
  guardado.set('tentare:push-nativo:endpoint', 'apns://app.tentare/abc');
  guardado.set('tentare:push-nativo:dueno', 'anterior');
  pasos.length = 0;
  // El corte llega con el alta a medias (el servidor aún no ha contestado).
  const original = globalThis.fetch;
  let contestar = () => {};
  const esperando = new Promise<void>((ok) => { contestar = ok; });
  let enElServidor = () => {};
  const llego = new Promise<void>((ok) => { enElServidor = ok; });
  globalThis.fetch = async (u, o) => { if (o?.method === 'POST') { enElServidor(); await esperando; } return original(u, o); };
  const alta = push.renovarPushNativo('estudio');
  await llego;
  const corte = push.cortarPushNativoAjeno('yo');
  contestar();
  await Promise.all([alta, corte]);
  globalThis.fetch = original;
  assert.equal((globalThis as { apns?: boolean }).apns, true);
});

test('un alta colgada no retiene el corte de la cuenta anterior', async () => {
  empezar();
  guardado.set('tentare:push-nativo:endpoint', 'apns://app.tentare/abc');
  guardado.set('tentare:push-nativo:dueno', 'anterior');
  const original = globalThis.fetch;
  let enElServidor = () => {};
  const llego = new Promise<void>((ok) => { enElServidor = ok; });
  globalThis.fetch = async (u, o) => { if (o?.method === 'POST') { enElServidor(); return new Promise<Response>(() => {}); } return original(u, o); };
  void push.renovarPushNativo('estudio');
  await llego;
  pasos.length = 0;
  await push.cortarPushNativoAjeno('yo', 10);
  globalThis.fetch = original;
  assert.equal((globalThis as { apns?: boolean }).apns, false);
});

// I-077: el iPhone no puede estar en APNs mientras la fila sea de otra cuenta, tarde lo que tarde el alta.
const g = globalThis as { apns?: boolean; sinSesion?: boolean; tokenApns?: string };
function altaRetenida() {
  const original = globalThis.fetch;
  let contestar = (_r?: Response) => {};
  const respuesta = new Promise<Response | undefined>((ok) => { contestar = ok; });
  let enElServidor = () => {};
  const llego = new Promise<void>((ok) => { enElServidor = ok; });
  globalThis.fetch = async (u, o) => {
    if (o?.method !== 'POST') return original(u, o);
    enElServidor();
    return (await respuesta) ?? original(u, o);
  };
  return { llego, contestar, soltar: () => { globalThis.fetch = original; } };
}
const filaDeOtra = () => {
  empezar();
  g.apns = true; g.sinSesion = false; delete g.tokenApns;
  guardado.set('tentare:push-nativo:endpoint', 'apns://app.tentare/abc');
  guardado.set('tentare:push-nativo:dueno', 'anterior');
};

for (const [caso, respuesta, queda] of [['lenta', undefined, true], ['fallida', new Response('{}', { status: 500 }), false]] as const) {
  test(`cambio de cuenta con el alta ${caso}: fuera de APNs hasta que la fila es suya`, async () => {
    filaDeOtra();
    const r = altaRetenida();
    const alta = push.renovarPushNativo('estudio');
    await r.llego;
    assert.equal(g.apns, false, 'mientras espera');
    r.contestar(respuesta);
    await alta;
    r.soltar();
    assert.equal(g.apns, queda);
  });
}

test('si sale mientras el alta está en camino, al contestar no se vuelve a registrar', async () => {
  filaDeOtra();
  const r = altaRetenida();
  const alta = push.renovarPushNativo('estudio');
  await r.llego;
  const salida = push.soltarPushNativo(10);
  g.sinSesion = true;
  r.contestar();
  await Promise.all([alta, salida]);
  r.soltar();
  assert.equal(g.apns, false);
});

test('reinstalada (sin token guardado): se pide a Apple y se suelta antes de ir a la red', async () => {
  empezar();
  g.apns = false; g.sinSesion = false; delete g.tokenApns;
  const r = altaRetenida();
  const alta = push.renovarPushNativo('estudio');
  await r.llego;
  assert.equal(g.apns, false);
  r.contestar();
  await alta;
  r.soltar();
  assert.equal(g.apns, true);
});

test('si Apple cambia el token al volver a registrarse, se guarda también el nuevo', async () => {
  filaDeOtra();
  g.tokenApns = 'def';
  await push.renovarPushNativo('estudio');
  delete g.tokenApns;
  assert.equal(altas, 2);
});

const q = globalThis as { quien?: string };

test('alta de otra cuenta sin respuesta: al volver la primera no se registra hasta que la fila vuelve a ser suya', async () => {
  filaDeOtra();
  guardado.set('tentare:push-nativo:dueno', 'yo'); // A = yo
  q.quien = 'berta';
  const original = globalThis.fetch;
  globalThis.fetch = async (u, o) => { if (o?.method === 'POST') throw new TypeError('respuesta perdida'); return original(u, o); };
  await push.renovarPushNativo('estudio');
  delete q.quien;
  g.apns = false;
  await push.renovarPushNativo('estudio');
  globalThis.fetch = original;
  assert.equal(g.apns, false);
});

test('alta de otra cuenta aún en camino: al volver la primera, la respuesta tardía no la deja registrada', async () => {
  filaDeOtra();
  guardado.set('tentare:push-nativo:dueno', 'yo');
  q.quien = 'berta';
  const r = altaRetenida();
  const altaB = push.renovarPushNativo('estudio');
  await r.llego;
  delete q.quien; // vuelve «yo» con el alta de berta sin contestar
  r.contestar();
  await altaB;
  r.soltar();
  assert.equal(g.apns, false);
  assert.equal(guardado.get('tentare:push-nativo:dueno'), undefined);
});

test('apagar mientras va el alta: al contestar no queda registrado', async () => {
  empezar();
  g.apns = false; g.sinSesion = false; delete g.tokenApns;
  const r = altaRetenida();
  const alta = push.activarPushNativo('estudio');
  await r.llego;
  await push.desactivarPushNativo();
  r.contestar();
  await alta;
  r.soltar();
  assert.equal(g.apns, false);
});

test('el mismo token en mayúsculas no es otro token: un solo alta', async () => {
  filaDeOtra();
  g.tokenApns = 'ABC';
  await push.renovarPushNativo('estudio');
  delete g.tokenApns;
  assert.equal(altas, 1);
  assert.equal(g.apns, true);
});

for (const final of ['contesta', 'falla'] as const) {
  test(`la primera completa su alta con la de la otra pendiente y después esa ${final}: no queda registrada con fila dudosa`, async () => {
    filaDeOtra();
    guardado.set('tentare:push-nativo:dueno', 'yo');
    q.quien = 'berta';
    const original = globalThis.fetch;
    let terminar = () => {};
    const pendiente = new Promise<void>((ok) => { terminar = ok; });
    let enElServidor = () => {};
    const llego = new Promise<void>((ok) => { enElServidor = ok; });
    globalThis.fetch = async (u, o) => {
      if (o?.method !== 'POST' || !String((o.headers as Record<string, string>).Authorization).includes(btoa('{"sub":"berta"}'))) return original(u, o);
      enElServidor();
      await pendiente;
      if (final === 'falla') throw new TypeError('respuesta perdida');
      return original(u, o);
    };
    const altaB = push.renovarPushNativo('estudio');
    await llego;
    delete q.quien;
    await push.renovarPushNativo('estudio');
    assert.equal(g.apns, true, 'la suya sí se completa');
    terminar();
    await altaB;
    globalThis.fetch = async (u, o) => { if (o?.method === 'POST') return new Response('{}', { status: 500 }); return original(u, o); };
    await push.renovarPushNativo('estudio');
    globalThis.fetch = original;
    assert.equal(g.apns, false);
  });
}

test('apagar sin red: el iPhone sale de APNs, así que está apagado de verdad', async () => {
  empezar();
  await push.activarPushNativo('estudio');
  assert.equal(g.apns, true);
  bajaSinRed = 'lanza';
  assert.equal(await push.desactivarPushNativo(), true);
  assert.equal(g.apns, false);
});

test('si ha salido (o ha empezado el kiosco) mientras se preguntaba por el registro, no se vuelve a registrar', async () => {
  empezar();
  await push.activarPushNativo('estudio');
  const original = globalThis.fetch;
  let contestar = () => {};
  const espera = new Promise<void>((ok) => { contestar = ok; });
  let preguntado = () => {};
  const llego = new Promise<void>((ok) => { preguntado = ok; });
  globalThis.fetch = async (u, o) => {
    if (o?.method) return original(u, o);
    preguntado();
    await espera;
    return Response.json({ registrada: false });
  };
  altas = 0;
  const contexto = push.contextoPushNativo('estudio');
  await llego;
  await push.soltarPushNativo();
  contestar();
  assert.equal((await contexto).suscrita, false);
  globalThis.fetch = original;
  assert.equal(altas, 0);
  assert.equal(g.apns, false);
});

test('sin poder preguntar al servidor no se da por apagado', async () => {
  empezar();
  await push.activarPushNativo('estudio');
  const original = globalThis.fetch;
  globalThis.fetch = async () => { throw new TypeError('sin red'); };
  assert.equal((await push.contextoPushNativo('estudio')).sinRespuesta, true);
  globalThis.fetch = async () => new Response('{}', { status: 500 });
  assert.equal((await push.contextoPushNativo('estudio')).sinRespuesta, true);
  globalThis.fetch = original;
  assert.equal((await push.contextoPushNativo('estudio')).sinRespuesta, false);
});

// La última: a partir de aquí el módulo habla con la sesión del equipo.
test('en Tentare Manager se registra con la sesión del equipo, no con la de la alumna', async () => {
  empezar();
  const vistas: { auth: string | null; agente?: string }[] = [];
  const antes = globalThis.fetch;
  globalThis.fetch = async (url, o) => {
    vistas.push({ auth: new Headers(o?.headers).get('authorization'), agente: (JSON.parse(String(o?.body ?? '{}')) as { userAgent?: string }).userAgent });
    return antes(url, o);
  };
  const equipo = `Bearer a.${btoa(JSON.stringify({ sub: 'equipo' }))}.c`;
  push.usarSesionDelEquipo(async () => ({ Authorization: equipo }));
  await push.activarPushNativo('estudio');
  await push.contextoPushNativo('estudio');
  await push.soltarPushNativo();
  globalThis.fetch = antes;
  assert.ok(vistas.length >= 3);
  assert.deepEqual([...new Set(vistas.map((v) => v.auth))], [equipo]);
  assert.equal(vistas[0].agente, 'TentareManager iOS');
});
