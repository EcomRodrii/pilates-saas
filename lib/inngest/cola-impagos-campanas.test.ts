// Impagos y campañas por la cola: se ejecuta el MISMO cuerpo que en Inngest. PostgREST es un doble que solo apunta.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://base.falsa';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-ficticia';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'servicio-ficticio';
delete process.env.STRIPE_SECRET_KEY;

const peticiones: { metodo: string; ruta: string; consulta: string; cuerpo: string }[] = [];
let responder: (ruta: string, consulta: string) => unknown = () => [];
globalThis.fetch = (async (entrada: string | URL | Request, init?: RequestInit) => {
  const req = new Request(entrada as never, init);
  const url = new URL(req.url);
  assert.equal(url.host, 'base.falsa', 'sin llamadas fuera del doble');
  const p = { metodo: req.method, ruta: url.pathname.replace('/rest/v1/', ''), consulta: decodeURIComponent(url.search), cuerpo: await req.text() };
  peticiones.push(p);
  const filas = responder(p.ruta, p.consulta);
  const uno = (req.headers.get('accept') ?? '').includes('pgrst.object') && Array.isArray(filas);
  const cuerpo = uno ? (filas as unknown[])[0] : filas;
  if (uno && cuerpo === undefined) return Response.json({ code: 'PGRST116', details: 'The result contains 0 rows', message: 'sin filas' }, { status: 406 });
  return Response.json(cuerpo);
}) as typeof fetch;

const { manejadorImpagos, dunningDispatcher } = await import('./dunning.ts');
const { manejadorCampanas } = await import('./campanas.ts');
const { hoyEnEstudio } = await import('../utils.ts');

const dia = hoyEnEstudio(new Date());
const nowISO = new Date().toISOString();

/** Pasos ya hechos para lo que no se prueba aquí; el resto se ejecuta de verdad y se apunta. */
function pasos(hechos: Record<string, unknown> = {}) {
  const salidas: Record<string, unknown> = {};
  return {
    salidas,
    paso: {
      async run<T>(id: string, fn: () => Promise<T>): Promise<T> {
        const v = id in hechos ? hechos[id] as T : await fn();
        salidas[id] = v;
        return v;
      },
      async sleep() {},
    },
  };
}

async function impago(vigente: boolean) {
  peticiones.length = 0;
  responder = (ruta, consulta) => ruta === 'studios' ? [{ suspendido_en: null }]
    : ruta === 'recibos' && consulta.includes('proximo_reintento=lte.') ? (vigente ? [{ id: 'rec-1' }] : [])
    : [];
  const p = pasos({ 'confirmaciones-pendientes': null, lecturas: { recibos: [{ id: 'rec-1', socio_id: 'soc-1' }], atascados: [], sinCaducidad: [] } });
  await manejadorImpagos.ejecutar({ studioId: 'est-1', dia, nowISO }, p.paso);
  return p.salidas['dunning-rec-1'] as { tipo: string; errorCode?: string };
}

test('impagos por la cola: un recibo que ya no está vencido no se vuelve a intentar cobrar', async () => {
  assert.deepEqual(await impago(false), { tipo: 'omitido', errorCode: 'YA_ATENDIDO' });
  assert.deepEqual(peticiones.filter(p => p.ruta !== 'studios').map(p => [p.metodo, p.ruta]), [['GET', 'recibos']], 'solo mira si sigue vencido');
  // Control: si sigue vencido, pasa al cobro de siempre.
  // Sin clave de Stripe, ese cobro contesta que no está configurado: llegó hasta él.
  assert.deepEqual([(await impago(true)).errorCode], ['NO_CONFIGURADO']);
});

test('impagos: la tarea de otro día no cobra nada', async () => {
  peticiones.length = 0;
  assert.deepEqual(await manejadorImpagos.ejecutar({ studioId: 'est-1', dia: '2020-01-01', nowISO }, pasos().paso), { caducada: 1 });
  assert.equal(peticiones.length, 0);
});

test('despachador de impagos: el estudio en la cola no sale hacia Inngest', async () => {
  process.env.COLA_IMPAGOS = 'on';
  process.env.COLA_ESTUDIOS = `est-cola@${dia}`;
  peticiones.length = 0;
  responder = ruta => ruta === 'studios' ? [{ id: 'est-cola' }, { id: 'est-otro' }] : true;
  const visto: unknown[] = [];
  const step = {
    async run(_id: string, fn: () => Promise<unknown>) { const v = await fn(); visto.push(v); return v; },
    async sendEvent(_id: string, eventos: unknown) { visto.push(eventos); },
  };
  visto.push(await (dunningDispatcher as unknown as { fn: (c: unknown) => Promise<unknown> }).fn({ step }));
  assert.ok(!JSON.stringify(visto).includes('est-cola'));
  assert.ok(JSON.stringify(visto).includes('est-otro') && JSON.stringify(visto).includes('cola/tick'));
  const encolado = peticiones.filter(p => p.ruta === 'rpc/cola_encolar_dia');
  assert.equal(encolado.length, 1);
  assert.ok(encolado[0].cuerpo.includes(`est-cola@${dia}`));
  delete process.env.COLA_IMPAGOS;
  delete process.env.COLA_ESTUDIOS;
});

test('campañas por la cola: mismo cuerpo, y al morir una de email vuelve a borrador', async () => {
  peticiones.length = 0;
  responder = () => [];
  assert.deepEqual(await manejadorCampanas.ejecutar({ campanaId: 'c-1', studioId: 'est-1' }, pasos().paso), { skipped: 'campana no encontrada' });

  peticiones.length = 0;
  responder = () => [{ tipo: 'EMAIL', estado: 'ENVIANDO' }];
  await manejadorCampanas.alMorir!({ campanaId: 'c-1', studioId: 'est-1' });
  const cambio = peticiones.find(p => p.metodo === 'PATCH');
  assert.equal(cambio?.ruta, 'campanas');
  assert.ok(cambio?.cuerpo.includes('BORRADOR'));
});

test('fuera de su franja, el despertador no toca automatizaciones ni impagos', async () => {
  const { colaTick } = await import('./cola-tick.ts');
  const tipos = async (franja: string) => {
    process.env.COLA_FRANJA_UTC = franja;
    peticiones.length = 0;
    responder = () => null; // cola vacía
    await (colaTick as unknown as { fn: (c: unknown) => Promise<unknown> }).fn({
      step: { run: (_id: string, fn: () => Promise<unknown>) => fn(), async sleep() {}, async sendEvent() {} },
    });
    delete process.env.COLA_FRANJA_UTC;
    return peticiones.filter(p => p.ruta === 'rpc/cola_reclamar').map(p => (JSON.parse(p.cuerpo) as { p_tipo: string }).p_tipo);
  };
  const h = new Date().getUTCHours();
  const deNoche = await tipos(h === 0 ? '1-24' : `0-${h}`); // una franja que no incluye esta hora
  assert.ok(deNoche.includes('campanas-enviar'));
  assert.ok(!deNoche.includes('automatizaciones') && !deNoche.includes('impagos-estudio'));
  const deDia = await tipos('0-24');
  assert.ok(deDia.includes('automatizaciones') && deDia.includes('impagos-estudio'));
});

test('una franja mal escrita se trata como la de siempre', async () => {
  const { colaTick } = await import('./cola-tick.ts');
  const conDunning = async (franja: string | undefined) => {
    if (franja === undefined) delete process.env.COLA_FRANJA_UTC;
    else process.env.COLA_FRANJA_UTC = franja;
    peticiones.length = 0;
    responder = () => null;
    await (colaTick as unknown as { fn: (c: unknown) => Promise<unknown> }).fn({
      step: { run: (_id: string, fn: () => Promise<unknown>) => fn(), async sleep() {}, async sendEvent() {} },
    });
    delete process.env.COLA_FRANJA_UTC;
    return peticiones.some(p => p.cuerpo.includes('impagos-estudio'));
  };
  const deSiempre = await conDunning(undefined);
  for (const mala of ['', '7', '07:00-19:00', '19-7', '-19', '0-0', '0-25']) {
    assert.equal(await conDunning(mala), deSiempre, mala);
  }
});

test('campañas: ningún paso devuelve el texto de error del proveedor', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('./campanas.ts', import.meta.url), 'utf8');
  assert.match(src, /\}\)\.then\(r => \{ delete r\.error; return r; \}\);/);
  assert.ok(!src.includes('r.error ??'));
});
