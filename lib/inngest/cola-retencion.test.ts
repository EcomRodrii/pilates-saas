// Retención por estudio: protegido = siempre cola; retenido = guardado y sin ejecutar. PostgREST es un doble.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Almacen, Trabajo } from '../cola/cola.ts';

process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://base.falsa';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-ficticia';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'servicio-ficticio';
delete process.env.STRIPE_SECRET_KEY;
delete process.env.RESEND_API_KEY;

const peticiones: { metodo: string; ruta: string; consulta: string; cuerpo: string }[] = [];
let fallaRpc = false;
let recomendacion: (() => Response) | null = null;
let estudiosEnBase: string[] = [];
let conCuotaVencida: string[] = [];
let fallaSocios = '';
globalThis.fetch = (async (entrada: string | URL | Request, init?: RequestInit) => {
  const req = new Request(entrada as never, init);
  const url = new URL(req.url);
  assert.equal(url.host, 'base.falsa', 'sin llamadas fuera del doble');
  const p = { metodo: req.method, ruta: url.pathname.replace('/rest/v1/', ''), consulta: url.search, cuerpo: await req.text() };
  peticiones.push(p);
  if (recomendacion && p.ruta === 'recomendaciones') return recomendacion();
  if (fallaRpc && p.ruta.startsWith('rpc/')) return Response.json({ message: 'base caída' }, { status: 500 });
  if (p.ruta === 'studios' && estudiosEnBase.length) return Response.json(estudiosEnBase.map(id => ({ id })));
  if (p.ruta === 'suscripciones' && url.searchParams.get('select') === 'studio_id') return Response.json(conCuotaVencida.map(studio_id => ({ studio_id })));
  if (fallaSocios && p.ruta === 'socios' && url.searchParams.get('studio_id') === `eq.${fallaSocios}`) return Response.json({ message: 'base caída' }, { status: 500 });
  return Response.json(p.ruta.startsWith('rpc/') ? true : []);
}) as typeof fetch;

const { inngest, enviarFanOutEnLotes } = await import('./client.ts');
const enviados: unknown[] = [];
(inngest as unknown as { send: (e: unknown) => Promise<unknown> }).send = async e => { enviados.push(e); return { ids: [] }; };

const { colaApagada, drenar, estaProtegido, vaPorCola } = await import('../cola/cola.ts');
const { porCola } = await import('../cola/producir.ts');
const { retenida } = await import('./cola-tick.ts');
const { emitirSustitucionContactada, escalarSustitucion } = await import('./sustituciones.ts');
const { procesarEnvioCampana } = await import('./campanas.ts');
const { dunningDispatcher, procesarDunningEstudio } = await import('./dunning.ts');
const { automatizacionesDispatcher, procesarEstudioAutomatizaciones } = await import('./automatizaciones.ts');
const { valoracionesDispatcher, procesarValoracionesEstudio } = await import('./valoraciones.ts');
const { confirmacionRiesgoAskDispatcher, procesarConfirmacionAskEstudio, confirmacionRiesgoCorteDispatcher } = await import('./confirmacion-riesgo.ts');
const { decisionDispatcher, medirOutcomeFn } = await import('./decision.ts');
const { renovacionesDispatcher, procesarRenovacionesEstudio } = await import('./renovaciones.ts');
const { hoyEnEstudio } = await import('../utils.ts');

type Fn = { fn: (c: unknown) => Promise<unknown> };
const fn = (f: unknown) => (f as Fn).fn;
const dia = hoyEnEstudio(new Date());
const limpiar = () => {
  for (const v of ['COLA_PROTEGIDOS', 'COLA_RETENIDOS', 'COLA_CAMPANAS', 'COLA_SUSTITUCIONES', 'CAMPANAS_PAUSADAS_ESTUDIOS']) delete process.env[v];
  peticiones.length = 0; enviados.length = 0; fallaRpc = false; estudiosEnBase = []; conCuotaVencida = []; fallaSocios = '';
};
const step = () => ({ run: async (_id: string, f: () => Promise<unknown>) => f(), sleep: async () => {}, sendEvent: async () => {} });
const rpcs = (nombre: string) => peticiones.filter(p => p.ruta === `rpc/${nombre}`).map(p => JSON.parse(p.cuerpo) as Record<string, unknown>);

test('protegido: va por la cola aunque el modo sea drenar, apagado o no esté en COLA_ESTUDIOS', () => {
  limpiar();
  process.env.COLA_PROTEGIDOS = `est-1@${dia}`;
  for (const modo of ['off', 'drenar', 'on'] as const) assert.ok(porCola(modo, 'est-1'), modo);
  assert.ok(!porCola('on', 'est-otro'));
  assert.ok(!estaProtegido('est-1', '2000-01-01'), 'antes de su fecha no');
  assert.ok(!colaApagada());
  process.env.COLA_PROTEGIDOS = '';
  process.env.COLA_RETENIDOS = 'est-1';
  assert.ok(vaPorCola('off', 'est-1', dia), 'retenido incluye protegido');
  limpiar();
  assert.ok(colaApagada() && !porCola('drenar', 'est-1'), 'sin variables, como antes');
});

test('protegido en drenar: avisar a una sustituta no manda sus datos a Inngest', async () => {
  limpiar();
  process.env.COLA_PROTEGIDOS = `est-1@${dia}`;
  process.env.COLA_SUSTITUCIONES = 'drenar';
  await emitirSustitucionContactada({ sustitucionId: 's', studioId: 'est-1', instructorId: 'i' });
  assert.equal(rpcs('cola_encolar').length, 1);
  assert.deepEqual(enviados, [[{ name: 'cola/tick', data: {} }]]);
});

test('lo que seguía en Inngest de un protegido se aparta sin leer ni enviar; campañas y sustituciones pasan a la cola', async () => {
  limpiar();
  process.env.COLA_PROTEGIDOS = `est-1@${dia}`;
  const data = { studioId: 'est-1', campanaId: 'c-1', sustitucionId: 's-1', instructorId: 'i-1', nowISO: new Date().toISOString() };
  for (const f of [procesarDunningEstudio, procesarEstudioAutomatizaciones, procesarValoracionesEstudio, procesarConfirmacionAskEstudio]) {
    assert.deepEqual(await fn(f)({ event: { data }, step: step() }), { retirado: 1 });
  }
  assert.equal(peticiones.length, 0);
  await fn(procesarEnvioCampana)({ event: { data }, step: step() });
  await fn(escalarSustitucion)({ event: { data }, step: step() });
  assert.deepEqual(rpcs('cola_encolar').map(r => r.p_clave), ['c-1', 's-1:i-1']);
  assert.ok(peticiones.every(p => p.ruta.startsWith('rpc/')), 'ni una lectura de fichas');
  limpiar();
});

test('si la cola no responde al traspasar, falla (Inngest reintenta) y al reintentar queda una sola tarea', async () => {
  limpiar();
  process.env.COLA_PROTEGIDOS = `est-1@${dia}`;
  const ctx = { event: { data: { studioId: 'est-1', campanaId: 'c-1' } }, step: step() };
  fallaRpc = true;
  await assert.rejects(fn(procesarEnvioCampana)(ctx));
  assert.equal(enviados.length, 0);
  fallaRpc = false;
  peticiones.length = 0;
  await fn(procesarEnvioCampana)(ctx);
  // La clave es la campaña: la base no admite dos vivas.
  assert.deepEqual(rpcs('cola_encolar').map(r => [r.p_tipo, r.p_clave]), [['campanas-enviar', 'c-1']]);
  limpiar();
});

test('una medición de un protegido que despierta en Inngest se retira; sin poder leer la recomendación, falla', async () => {
  limpiar();
  process.env.COLA_PROTEGIDOS = `est-1@${dia}`;
  const ctx = { event: { data: { recomendacionId: 'r' } }, step: { ...step(), sleepUntil: async () => {} } };
  // `maybeSingle` de postgrest-js: una fila llega como lista de un elemento.
  recomendacion = () => Response.json([{ id: 'r', studio_id: 'est-1' }]);
  assert.deepEqual(await fn(medirOutcomeFn)(ctx), { retirado: 1 });
  recomendacion = () => Response.json({ message: 'base caída' }, { status: 400 });
  await assert.rejects(fn(medirOutcomeFn)(ctx));
  recomendacion = null;
  limpiar();
});

test('pausa de campañas sin protección: lo que corría en Inngest queda guardado en la cola sin enviar', async () => {
  limpiar();
  process.env.CAMPANAS_PAUSADAS_ESTUDIOS = 'est-1';
  await fn(procesarEnvioCampana)({ event: { data: { studioId: 'est-1', campanaId: 'c-1' } }, step: step() });
  assert.deepEqual(rpcs('cola_encolar').map(r => r.p_clave), ['c-1']);
  assert.ok(peticiones.every(p => p.ruta.startsWith('rpc/')), 'ni una lectura de fichas');
  limpiar();
});

test('sustitución que se protege a mitad: tras el recordatorio no lo repite; lo anterior no se traspasa dos veces', async () => {
  limpiar();
  process.env.COLA_PROTEGIDOS = `est-1@${dia}`;
  const hechos: Record<string, unknown> = {
    plan: { correr: true, modo: 'asistido', recordatorioMs: 1, avanceMs: 1 },
    recordatorio: { hecho: true },
  };
  const memoria = { ...step(), run: async (id: string, f: () => Promise<unknown>) => id in hechos ? hechos[id] : f() };
  const res = await fn(escalarSustitucion)({ event: { data: { studioId: 'est-1', sustitucionId: 's-1', instructorId: 'i-1' } }, step: memoria });
  assert.deepEqual(res, { fin: 'ok', decision: 'traspasada' });
  assert.deepEqual(rpcs('cola_encolar').map(r => [r.p_clave, (r.p_carga as { recordada?: boolean }).recordada]), [['s-1:i-1', true]]);
  limpiar();
});

test('plaza ya liberada antes de retener: su aviso sale igual; lo aún sin hacer no', async () => {
  limpiar();
  process.env.COLA_RETENIDOS = 'est-1';
  const fila = (id: string) => ({ id, studio_id: 'est-1', socio_id: 's', sesion_id: 'c', sesionInicio: new Date(Date.now() + 3_600_000).toISOString() });
  const pedidos: string[] = [];
  const res: Record<string, unknown> = {
    lecturas: { nowISO: new Date().toISOString(), studioIds: ['est-1'], paraRecordar: [], pendientes: [fila('hecha'), fila('pendiente')] },
    'liberar-hecha': { liberada: true },
  };
  await fn(confirmacionRiesgoCorteDispatcher)({ event: { data: {} }, step: {
    ...step(),
    run: async (id: string, f: () => Promise<unknown>) => {
      pedidos.push(id);
      if (id in res) return res[id];
      return id.startsWith('liberar-') ? f() : {};
    },
  } });
  assert.ok(pedidos.includes('avisar-liberada-hecha'), pedidos.join());
  assert.ok(!pedidos.includes('avisar-liberada-pendiente'));
  assert.equal(peticiones.length, 0, 'la que no estaba hecha ni se lee');
  limpiar();
});

test('retenida: se devuelve sin gastar intento y sin ejecutar; al liberar se ejecuta una vez', async () => {
  limpiar();
  process.env.COLA_RETENIDOS = 'est-1';
  const soltadas: unknown[] = [];
  let ejecutadas = 0;
  let quedan = 1;
  const almacen = {
    reclamar: async () => quedan-- > 0 ? { id: 't', tipo: 'campanas-enviar', carga: { studioId: 'est-1' }, pasos: {}, intentos: 9, ficha: 'f' } as unknown as Trabajo : null,
    soltar: async (_i: string, _f: string, o: unknown) => { soltadas.push(o); return true; },
    completar: async () => true, guardarPaso: async () => true, proximoEnS: async () => 900, encolar: async () => true,
  } as unknown as Almacen;
  const manejadores = { 'campanas-enviar': { concurrencia: 1, intentos: 2, ejecutar: async () => { ejecutadas++; } } };
  const r = await drenar(almacen, manejadores, { retener: retenida });
  assert.deepEqual([ejecutadas, r.reclamados, r.aplazados, r.muertos], [0, 0, 1, 0]);
  assert.deepEqual(soltadas, [{ esperaS: 900, gastaIntento: false, muerto: false, codigo: null }]);
  limpiar();
  process.env.CAMPANAS_PAUSADAS_ESTUDIOS = 'est-1';
  assert.ok(retenida({ tipo: 'campanas-enviar', carga: { studioId: 'est-1' } } as unknown as Trabajo), 'pausa: también lo encolado');
  assert.ok(!retenida({ tipo: 'impagos-estudio', carga: { studioId: 'est-1' } } as unknown as Trabajo));
  limpiar();
  quedan = 1;
  soltadas.length = 0;
  const almacenLibre = { ...almacen, reclamar: async () => quedan-- > 0 ? { id: 't', tipo: 'campanas-enviar', carga: { studioId: 'est-1' }, pasos: {}, intentos: 1, ficha: 'f' } as unknown as Trabajo : null } as Almacen;
  await drenar(almacenLibre, manejadores, { retener: retenida });
  assert.equal(ejecutadas, 1);
});

// Replay: el paso de la lista se calculó ANTES de proteger al estudio e Inngest devuelve lo guardado.
async function replay(funcion: unknown, memo: Record<string, unknown>) {
  const salen: { id: string; name: string; data: Record<string, unknown> }[] = [];
  const pasos: string[] = [];
  const resultado = await fn(funcion)({
    event: { data: {} },
    step: {
      run: async (id: string, f: () => Promise<unknown>) => { pasos.push(id); return id in memo ? memo[id] : f(); },
      sleep: async () => {},
      sendEvent: async (id: string, eventos: unknown) => {
        for (const e of [eventos].flat() as { name: string; data: Record<string, unknown> }[]) salen.push({ id, ...e });
      },
    },
  });
  return { resultado, pasos, salen };
}

const ANTES = '2000-01-01T06:00:00.000Z';
const lista = (clave: 'studios' | 'estudios') => ({ nowISO: ANTES, [clave]: [{ id: 'est-1' }, { id: 'est-2' }], enCola: 0 });
const repartos = [
  ['valoraciones', valoracionesDispatcher, { 'list-studios-con-hora': lista('studios'), 'reintentar-purgas-supresion': 0 }, true],
  ['confirmación', confirmacionRiesgoAskDispatcher, { 'list-studios-con-hora': lista('studios') }, true],
  ['impagos', dunningDispatcher, { 'list-studios-con-hora': lista('studios') }, true],
  ['automatizaciones', automatizacionesDispatcher, { 'list-studios-con-hora': lista('studios') }, false],
  ['sugerencias', decisionDispatcher, { 'list-estudios-con-hora': lista('estudios') }, true],
] as const;

for (const [nombre, funcion, memo, guarda] of repartos) {
  test(`replay de ${nombre}: la lista guardada de antes no saca al protegido por Inngest y queda en la cola`, async () => {
    limpiar();
    process.env.COLA_PROTEGIDOS = `est-1@${dia}`;
    estudiosEnBase = ['est-1'];
    const { pasos, salen } = await replay(funcion, memo);
    const repartidos = salen.filter(e => e.data.studioId !== undefined);
    assert.deepEqual(repartidos.map(e => e.data.studioId), ['est-2']);
    assert.ok(!JSON.stringify(salen).includes('est-1'));
    assert.ok(pasos.includes('encolar-tardios'));
    const guardadas = [...rpcs('cola_encolar'), ...rpcs('cola_encolar_dia')];
    if (guarda) assert.ok(guardadas.some(g => JSON.stringify(g).includes('est-1')), 'no se pierde');
  });
}

test('replay: invitaciones guardadas de un protegido no se reavisan por Inngest', async () => {
  limpiar();
  process.env.COLA_PROTEGIDOS = `est-1@${dia}`;
  const { salen } = await replay(decisionDispatcher, {
    'list-estudios-con-hora': { nowISO: ANTES, estudios: [], enCola: 0 },
    'invitaciones-por-cerrar': [{ id: 'rec-1', studioId: 'est-1' }, { id: 'rec-2', studioId: 'est-2' }],
  });
  const json = JSON.stringify(salen);
  assert.ok(json.includes('rec-2') && !json.includes('rec-1'));
});

test('el filtro de un reparto no mueve a nadie de lote', async () => {
  const lotes: [string, unknown[]][] = [];
  const items = Array.from({ length: 501 }, (_, i) => i);
  await enviarFanOutEnLotes({ sendEvent: async (id, e) => { lotes.push([id, e.map(x => x.data.n)]); } }, 'f', 'x', items, n => ({ n }), n => n !== 0);
  assert.deepEqual(lotes.map(([id, v]) => [id, v.length]), [['f-0', 499], ['f-1', 1]]);
});

test('traspasar una campaña de un protegido no devuelve su id a Inngest', async () => {
  limpiar();
  process.env.COLA_PROTEGIDOS = `est-1@${dia}`;
  const r = await fn(procesarEnvioCampana)({ event: { data: { campanaId: 'camp-1', studioId: 'est-1' } }, step: step() });
  assert.deepEqual(r, { traspasada: 1 });
});


test('renovaciones de un protegido retenido: se hacen igual y a Inngest no llega su id, ni con la lista de antes', async () => {
  for (const memo of [{}, { 'list-studios-con-hora': lista('studios') }]) {
    limpiar();
    process.env.COLA_PROTEGIDOS = `est-1@${dia}`;
    process.env.COLA_RETENIDOS = 'est-1';
    estudiosEnBase = ['est-1', 'est-2'];
    conCuotaVencida = ['est-1', 'est-2'];
    const salidas: unknown[] = [];
    const { resultado, salen } = await replayConSalidas(renovacionesDispatcher, memo, salidas);
    assert.deepEqual(salen.map(e => e.data.studioId), ['est-2']);
    assert.ok(!JSON.stringify([salen, resultado, salidas]).includes('est-1'));
    assert.ok(peticiones.some(p => p.ruta === 'socios'), 'se renueva dentro del paso');
  }
});

test('renovaciones: un aviso antiguo de un protegido se atiende sin devolver su id', async () => {
  limpiar();
  process.env.COLA_PROTEGIDOS = `est-1@${dia}`;
  const r = await fn(procesarRenovacionesEstudio)({ event: { data: { studioId: 'est-1', nowISO: ANTES } }, step: step() });
  assert.ok(peticiones.some(p => p.ruta === 'socios'));
  assert.ok(!JSON.stringify(r).includes('est-1'));
});

test('renovaciones: el fallo de un protegido no deja al siguiente sin renovar, y el paso falla para reintentar', async () => {
  limpiar();
  process.env.COLA_PROTEGIDOS = `est-1@${dia},est-2@${dia}`;
  estudiosEnBase = ['est-1', 'est-2'];
  conCuotaVencida = ['est-1', 'est-2'];
  fallaSocios = 'est-1';
  await assert.rejects(replayConSalidas(renovacionesDispatcher, {}, []));
  assert.ok(peticiones.some(p => p.ruta === 'socios' && p.consulta.includes('eq.est-2')), 'est-2 se renueva');
});

// Como `replay`, guardando además lo que cada paso ejecutado devuelve a Inngest.
async function replayConSalidas(funcion: unknown, memo: Record<string, unknown>, salidas: unknown[]) {
  const salen: { name: string; data: Record<string, unknown> }[] = [];
  const resultado = await fn(funcion)({
    event: { data: {} },
    step: {
      run: async (id: string, f: () => Promise<unknown>) => { if (id in memo) return memo[id]; const r = await f(); salidas.push(r); return r; },
      sendEvent: async (_id: string, eventos: unknown) => { salen.push(...[eventos].flat() as typeof salen); },
    },
  });
  return { resultado, salen };
}
