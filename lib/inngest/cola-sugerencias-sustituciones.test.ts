// Sugerencias y sustituciones por la cola: los MISMOS cuerpos que en Inngest. PostgREST es un doble que solo apunta.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://base.falsa';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-ficticia';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'servicio-ficticio';
delete process.env.STRIPE_SECRET_KEY;
delete process.env.RESEND_API_KEY;

const peticiones: { metodo: string; ruta: string; consulta: string; cuerpo: string }[] = [];
let responder: (ruta: string, metodo: string) => unknown = () => [];
globalThis.fetch = (async (entrada: string | URL | Request, init?: RequestInit) => {
  const req = new Request(entrada as never, init);
  const url = new URL(req.url);
  assert.equal(url.host, 'base.falsa', 'sin llamadas fuera del doble');
  const p = { metodo: req.method, ruta: url.pathname.replace('/rest/v1/', ''), consulta: decodeURIComponent(url.search), cuerpo: await req.text() };
  peticiones.push(p);
  const filas = responder(p.ruta, p.metodo);
  const uno = (req.headers.get('accept') ?? '').includes('pgrst.object') && Array.isArray(filas);
  const cuerpo = uno ? (filas as unknown[])[0] : filas;
  if (uno && cuerpo === undefined) return Response.json({ code: 'PGRST116', details: 'The result contains 0 rows', message: 'sin filas' }, { status: 406 });
  return Response.json(cuerpo);
}) as typeof fetch;

const { inngest } = await import('./client.ts');
const enviados: unknown[] = [];
(inngest as unknown as { send: (e: unknown) => Promise<unknown> }).send = async e => { enviados.push(e); return { ids: [] }; };
const { emitirSustitucionContactada, manejadorSustituciones } = await import('./sustituciones.ts');
const { manejadorDecisionEjecutar, manejadorDecisionMedir, decisionDispatcher } = await import('./decision.ts');
const { hoyEnEstudio } = await import('../utils.ts');

const dia = hoyEnEstudio(new Date());
const reiniciar = (r: typeof responder = () => []) => { peticiones.length = 0; enviados.length = 0; responder = r; };
const encolados = () => peticiones.filter(p => p.ruta === 'rpc/cola_encolar' || p.ruta === 'rpc/cola_encolar_dia')
  .map(p => JSON.parse(p.cuerpo) as { p_tipo: string; p_clave: string; p_carga: Record<string, unknown> });

function pasos(hechos: Record<string, unknown> = {}) {
  const esperas: (number | string)[] = [];
  return {
    esperas,
    paso: {
      async run<T>(id: string, fn: () => Promise<T>): Promise<T> { return id in hechos ? hechos[id] as T : fn(); },
      async sleep(_id: string, t: number | string) { esperas.push(t); },
    },
  };
}

const recomendacion = (estado: string, resueltoEn: string | null) => ({
  id: 'rec-1', studio_id: 'est-1', tipo: 'COBRAR_PENDIENTE', titulo: 'T', datos_usados: {}, socio_id: null,
  accion: { tipo: 'MARCAR_GESTIONADO' }, estado, resuelto_en: resueltoEn, resuelto_por: 'u', resultado: null,
});

const activar = () => {
  process.env.COLA_SUGERENCIAS = 'on';
  process.env.COLA_SUSTITUCIONES = 'on';
  process.env.COLA_ESTUDIOS = `est-1@${dia}`;
};
const apagar = () => { delete process.env.COLA_SUGERENCIAS; delete process.env.COLA_SUSTITUCIONES; delete process.env.COLA_ESTUDIOS; };

test('avisar a una candidata: apagado va por Inngest; encendido, a Inngest solo llega el despertador', async () => {
  const data = { sustitucionId: 'sus-1', studioId: 'est-1', instructorId: 'ins-1', idx: 0 };
  reiniciar();
  await emitirSustitucionContactada(data);
  assert.equal(encolados().length, 0);
  assert.ok(JSON.stringify(enviados).includes('ins-1'));

  activar();
  reiniciar(() => true);
  await emitirSustitucionContactada(data);
  apagar();
  assert.deepEqual(encolados().map(e => [e.p_tipo, e.p_clave, e.p_carga]), [['sustitucion-escalar', 'sus-1:ins-1', data]]);
  assert.deepEqual(enviados, [[{ name: 'cola/tick', data: {} }]]);
});

test('sustitución por la cola: las dos esperas, y la siguiente candidata es otra tarea, no un evento', async () => {
  reiniciar(() => true);
  const p = pasos({
    plan: { correr: true, recordatorioMs: 120_000, avanceMs: 180_000, modo: 'autonomo' },
    recordatorio: { hecho: true },
    decidir: { accion: 'contactada', instructorId: 'ins-2', idx: 1 },
  });
  await manejadorSustituciones.ejecutar({ sustitucionId: 'sus-1', studioId: 'est-1', instructorId: 'ins-1' }, p.paso, 0);
  assert.deepEqual(p.esperas, [120_000, 180_000]);
  assert.deepEqual(encolados().map(e => e.p_clave), ['sus-1:ins-2']);
  assert.equal(encolados()[0].p_carga.studioId, 'est-1');
  assert.equal(enviados.length, 0);
});

test('ejecutar: lo que ya no está aprobado no se repite, y agotados los intentos queda FALLIDA', async () => {
  const carga = { studioId: 'est-1', recomendacionId: 'rec-1' };
  for (const estado of ['EJECUTADA', 'FALLIDA']) {
    reiniciar(() => [recomendacion(estado, new Date().toISOString())]);
    assert.deepEqual(await manejadorDecisionEjecutar.ejecutar(carga, pasos().paso, 1), { ok: false, motivo: `Estado inesperado: ${estado}` });
    assert.ok(peticiones.every(p => p.metodo === 'GET'), estado);
  }
  reiniciar((ruta, metodo) => ruta === 'recomendaciones' ? [recomendacion(metodo === 'GET' ? 'APROBADA' : 'FALLIDA', null)] : []);
  await manejadorDecisionEjecutar.alMorir!(carga);
  const cambio = peticiones.find(p => p.metodo === 'PATCH');
  assert.equal(cambio?.ruta, 'recomendaciones');
  assert.ok(cambio?.cuerpo.includes('FALLIDA'));
});

test('medir: con la ventana sin pasar no se escribe nada y no se duerme', async () => {
  reiniciar(() => [recomendacion('EJECUTADA', new Date().toISOString())]);
  const p = pasos();
  assert.deepEqual(await manejadorDecisionMedir.ejecutar({ studioId: 'est-1', recomendacionId: 'rec-1' }, p.paso, 0), { pendiente: 1 });
  assert.ok(peticiones.every(x => x.metodo === 'GET'));
  assert.deepEqual(p.esperas, []);
});

test('despachador de sugerencias: el estudio en la cola no sale hacia Inngest', async () => {
  activar();
  const estudio = (id: string) => ({ id, nombre: 'n', plan: 'ESTUDIO', subscription_status: 'active', regimen_addons: false, addons: [] });
  reiniciar((ruta, metodo) => ruta === 'studios' ? [estudio('est-1'), estudio('est-otro')]
    : ruta.startsWith('rpc/') ? (ruta === 'rpc/cola_proximo_en_s' ? 0 : true)
    : metodo === 'GET' && ruta === 'recomendacion_outcomes' ? [{ studio_id: 'est-1', recomendacion_id: 'rec-9' }, { studio_id: 'est-otro', recomendacion_id: 'rec-otro' }]
    : []);
  const visto: unknown[] = [];
  const step = {
    async run(_id: string, fn: () => Promise<unknown>) { const v = await fn(); visto.push(v); return v; },
    async sendEvent(_id: string, e: unknown) { visto.push(e); },
  };
  visto.push(await (decisionDispatcher as unknown as { fn: (c: unknown) => Promise<unknown> }).fn({ step }));
  apagar();
  const json = JSON.stringify(visto);
  assert.ok(json.includes('est-otro'), 'los demás siguen por Inngest');
  assert.ok(!json.includes('est-1') && !json.includes('rec-9'));
  assert.ok(json.includes('cola/tick'));
  assert.deepEqual(encolados().map(e => e.p_clave).sort(), [`est-1@${dia}`, 'rec-9']);
});

test('el barrido diario cierra como FALLIDA la ejecución muerta que se quedó aprobada, sin ejecutarla', async () => {
  activar();
  reiniciar((ruta, metodo) => ruta === 'cola_tareas' ? [{ carga: { studioId: 'est-1', recomendacionId: 'rec-1' } }]
    : ruta === 'recomendaciones' && metodo === 'GET' && !peticiones.at(-1)!.consulta.includes('tipo=eq.INVITAR') ? [recomendacion('APROBADA', null)]
    : ruta.startsWith('rpc/') ? (ruta === 'rpc/cola_proximo_en_s' ? 0 : true)
    : metodo === 'PATCH' ? [recomendacion('FALLIDA', null)] : []);
  await (decisionDispatcher as unknown as { fn: (c: unknown) => Promise<unknown> }).fn({
    step: { run: (_id: string, fn: () => Promise<unknown>) => fn(), async sendEvent() {} },
  });
  apagar();
  assert.ok(peticiones.some(p => p.metodo === 'PATCH' && p.ruta === 'recomendaciones' && p.cuerpo.includes('FALLIDA')));
  assert.deepEqual(encolados(), []);
});
