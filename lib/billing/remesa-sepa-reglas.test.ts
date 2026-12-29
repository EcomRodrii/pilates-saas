import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FILTRO_PENALIZACION_NO_MARCADA } from './penalizacion-aprobar-reglas.ts';
import {
  COLUMNAS_COBRO_EN_MARCHA, avisoCobrosEnMarchaFueraDeRemesa, avisoXmlFallido, avisoYaNoPendientes,
  DIAS_HASTA_CARGO_REMESA, prepararRemesa, recibosSinCobroEnMarcha, renovacionEnEsperaDeFila, SELECT_RECIBOS_REMESA, tieneCobroEnMarcha,
  vistaPreviaRemesa,
  type FilaReciboRemesa, type IoRemesa, type ResultadoMarca, type ResultadoMarcaRemesa,
} from './remesa-sepa-reglas.ts';

// Remesa SEPA: lo que va en el fichero es lo que el banco carga. Nada que ya se
// esté cobrando por otro lado, y solo lo que se marcó EN_CURSO de verdad.

const libre = (id: string): FilaReciboRemesa => ({
  id, estado: 'PENDIENTE', proximo_reintento: null, stripe_payment_intent_id: null, checkout_session_id: null, cobro_mostrador_pi: null,
});
const leidas = (...filas: FilaReciboRemesa[]) => ({ ok: true as const, filas: new Map(filas.map(f => [f.id, f])) });

test('⚠️ cualquier cobro en marcha lo saca: reintento, PaymentIntent, Checkout o mostrador', () => {
  assert.equal(tieneCobroEnMarcha(libre('r')), false);
  for (const col of COLUMNAS_COBRO_EN_MARCHA) {
    assert.equal(tieneCobroEnMarcha({ ...libre('r'), [col]: 'x' }), true, col);
    const r = recibosSinCobroEnMarcha([{ id: 'r' }], leidas({ ...libre('r'), [col]: 'x' }));
    assert.deepEqual([r.entran.length, r.fueraCobroEnMarcha], [0, 1], col);
  }
});

test('una penalización marcada «sin reintentos» al cancelar su clase no entra en una remesa; en un recibo de cuota la marca no cambia nada', () => {
  const marcada = { ...libre('rec-penaliz-p'), tras_cancelar_cuota: 'SIN_REINTENTOS', suscripciones: null };
  const r = recibosSinCobroEnMarcha([{ id: 'rec-penaliz-p' }], leidas(marcada));
  assert.deepEqual([r.entran.length, r.fueraCobroEnMarcha], [0, 1]);
  const deCuota = { ...libre('c'), tras_cancelar_cuota: 'SIN_REINTENTOS', suscripciones: { estado: 'CANCELADA', fecha_fin: null, planes_tarifa: null } };
  assert.equal(recibosSinCobroEnMarcha([{ id: 'c' }], leidas(deCuota as FilaReciboRemesa)).fueraCobroEnMarcha, 0);
});

test('ya no pendiente (cobrado entre cargar y pulsar) o ya no está → fuera', () => {
  const r = recibosSinCobroEnMarcha([{ id: 'a' }, { id: 'b' }, { id: 'c' }], leidas({ ...libre('a'), estado: 'COBRADO' }, libre('c')));
  assert.deepEqual(r.entran, [{ id: 'c' }]);
  assert.equal(r.fueraYaNoPendientes, 2);
});

test('⚠️ sin poder leer, ninguno entra', () => {
  const r = recibosSinCobroEnMarcha([{ id: 'a' }, { id: 'b' }], { ok: false });
  assert.deepEqual([r.entran.length, r.fueraSinComprobar], [0, 2]);
});

test('los libres entran en su orden', () => {
  const r = recibosSinCobroEnMarcha([{ id: 'b' }, { id: 'a' }], leidas(libre('a'), libre('b')));
  assert.deepEqual(r.entran, [{ id: 'b' }, { id: 'a' }]);
  assert.deepEqual([r.fueraCobroEnMarcha, r.fueraYaNoPendientes, r.fueraSinComprobar], [0, 0, 0]);
});

test('la pantalla dice cuántos quedaron fuera y por qué, y nada si ninguno', () => {
  assert.equal(avisoCobrosEnMarchaFueraDeRemesa({ fueraCobroEnMarcha: 0, fueraYaNoPendientes: 0, fueraSinComprobar: 0 }), null);
  assert.equal(avisoCobrosEnMarchaFueraDeRemesa({ fueraCobroEnMarcha: 1, fueraYaNoPendientes: 0, fueraSinComprobar: 0 }),
    '1 recibo no entra: ya tiene un cobro en marcha (reintento programado, tarjeta, Bizum o datáfono).');
  assert.equal(avisoYaNoPendientes(1), '1 ya no estaba pendiente y no va en la remesa.');
  assert.equal(avisoYaNoPendientes(3), '3 ya no estaban pendientes y no van en la remesa.');
  const todo = avisoCobrosEnMarchaFueraDeRemesa({ fueraCobroEnMarcha: 2, fueraYaNoPendientes: 1, fueraSinComprobar: 4 }) ?? '';
  assert.match(todo, /^2 recibos no entran: ya tienen .* 1 ya no estaba pendiente .* 4 recibos no entran: no hemos podido comprobar/);
  assert.doesNotMatch(todo, /proximo_reintento|payment_intent|EN_CURSO/, 'sin columnas ni estados internos');
});

// ── Marcar → generar → deshacer ──────────────────────────────────────────────

const DIA = '2026-10-07';
const conDia = (ids: string[], dia: string | null = DIA) => new Map(ids.map(id => [id, dia]));

function io(opts: {
  marcar?: ResultadoMarcaRemesa; xmlFalla?: boolean; desmarcar?: ResultadoMarca | Error;
} = {}) {
  const llamadas: string[] = [];
  const doble: IoRemesa = {
    async marcar(ids) {
      llamadas.push(`marcar:${ids.join(',')}`);
      return opts.marcar ?? { ok: true, idsActualizados: ids, cargoPedidoPara: conDia(ids) };
    },
    generarXml(ids, fecha) {
      llamadas.push(`xml:${ids.join(',')}@${fecha}`);
      if (opts.xmlFalla) throw new Error('xml');
      return `<xml>${ids.join(',')}</xml>`;
    },
    async desmarcar(ids) {
      llamadas.push(`desmarcar:${ids.join(',')}`);
      if (opts.desmarcar instanceof Error) throw opts.desmarcar;
      return opts.desmarcar ?? { ok: true, idsActualizados: ids };
    },
  };
  return { doble, llamadas };
}

test('todo marcado → fichero con todos, marcar antes de generar', async () => {
  const { doble, llamadas } = io();
  assert.deepEqual(await prepararRemesa(['a', 'b'], doble), { paso: 'LISTA', xml: '<xml>a,b</xml>', ids: ['a', 'b'], caidos: 0, fechaCargo: DIA });
  assert.deepEqual(llamadas, ['marcar:a,b', `xml:a,b@${DIA}`], 'el fichero lleva el día que fijó la base de datos');
});

test('⚠️ el UPDATE toca menos filas → el fichero lleva SOLO las marcadas, y se dice cuántas cayeron', async () => {
  const { doble, llamadas } = io({ marcar: { ok: true, idsActualizados: ['c', 'a'], cargoPedidoPara: conDia(['c', 'a']) } });
  assert.deepEqual(await prepararRemesa(['a', 'b', 'c'], doble), { paso: 'LISTA', xml: '<xml>a,c</xml>', ids: ['a', 'c'], caidos: 1, fechaCargo: DIA });
  assert.deepEqual(llamadas, ['marcar:a,b,c', `xml:a,c@${DIA}`]);
});

test('ninguno seguía pendiente → sin fichero', async () => {
  const { doble, llamadas } = io({ marcar: { ok: true, idsActualizados: [], cargoPedidoPara: new Map() } });
  assert.deepEqual(await prepararRemesa(['a', 'b'], doble), { paso: 'NINGUNO_PENDIENTE', caidos: 2 });
  assert.deepEqual(llamadas, ['marcar:a,b']);
});

test('⚠️ el marcado da error → ni fichero ni nada que deshacer', async () => {
  const { doble, llamadas } = io({ marcar: { ok: false } });
  assert.deepEqual(await prepararRemesa(['a'], doble), { paso: 'SIN_MARCAR' });
  assert.deepEqual(llamadas, ['marcar:a']);
});

test('⚠️ el XML falla tras marcar → se deshace la marca de ESOS ids', async () => {
  const { doble, llamadas } = io({ marcar: { ok: true, idsActualizados: ['a'], cargoPedidoPara: conDia(['a']) }, xmlFalla: true });
  assert.deepEqual(await prepararRemesa(['a', 'b'], doble), { paso: 'XML_FALLIDO', sinDeshacer: [] });
  assert.deepEqual(llamadas, ['marcar:a,b', `xml:a@${DIA}`, 'desmarcar:a']);
});

test('⚠️ sin día de cargo, o con dos distintos (dos relojes), no hay fichero: se deshace la marca', async () => {
  const sinDia = io({ marcar: { ok: true, idsActualizados: ['a', 'b'], cargoPedidoPara: conDia(['a', 'b'], null) } });
  assert.deepEqual(await prepararRemesa(['a', 'b'], sinDia.doble), { paso: 'SIN_FECHA_DE_CARGO', sinDeshacer: [] });
  assert.deepEqual(sinDia.llamadas, ['marcar:a,b', 'desmarcar:a,b'], 'ni se genera el fichero');
  const dos = io({ marcar: { ok: true, idsActualizados: ['a', 'b'], cargoPedidoPara: new Map([['a', DIA], ['b', '2026-10-08']]) } });
  assert.equal((await prepararRemesa(['a', 'b'], dos.doble)).paso, 'SIN_FECHA_DE_CARGO');
  const sinDeshacer = io({ marcar: { ok: true, idsActualizados: ['a'], cargoPedidoPara: new Map() }, desmarcar: { ok: false } });
  assert.deepEqual(await prepararRemesa(['a'], sinDeshacer.doble), { paso: 'SIN_FECHA_DE_CARGO', sinDeshacer: ['a'] });
});

test('⚠️ deshacer toca menos, da error o revienta → se dice cuáles se quedaron EN_CURSO', async () => {
  const parcial = io({ xmlFalla: true, desmarcar: { ok: true, idsActualizados: ['b'] } });
  assert.deepEqual(await prepararRemesa(['a', 'b'], parcial.doble), { paso: 'XML_FALLIDO', sinDeshacer: ['a'] });
  for (const desmarcar of [{ ok: false } as const, new Error('red')]) {
    const { doble } = io({ xmlFalla: true, desmarcar });
    assert.deepEqual(await prepararRemesa(['a', 'b'], doble), { paso: 'XML_FALLIDO', sinDeshacer: ['a', 'b'] });
  }
});

test('aviso del XML fallido: sin prometer lo que no se deshizo', () => {
  assert.match(avisoXmlFallido(0), /Los recibos siguen pendientes/);
  const quedan = avisoXmlFallido(2);
  assert.match(quedan, /2 recibos se han quedado como enviados al banco sin fichero/);
  assert.doesNotMatch(quedan, /siguen pendientes/);
  assert.match(avisoXmlFallido(1), /1 recibo se ha quedado/);
});

// ── Cableado ─────────────────────────────────────────────────────────────────

function sinComentarios(fuente: string): string {
  return fuente.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}
const leer = (ruta: string) => sinComentarios(readFileSync(join(import.meta.dirname, '../..', ruta), 'utf8'));
const cuerpoDe = (fuente: string, firma: string) => {
  const desde = fuente.slice(fuente.indexOf(firma));
  return desde.slice(0, desde.indexOf('\n}\n'));
};

test('⚠️ el botón lee los cobros en marcha, marca con prepararRemesa y descarga SOLO el fichero de lo marcado', () => {
  const fuente = leer('components/cobros/boton-remesa-sepa.tsx');
  const libres = fuente.indexOf('recibosSinCobroEnMarcha(remesa.entran, await dbLeerRecibosParaRemesa(remesa.entran.map(r => r.id)))');
  const preparar = fuente.indexOf('await prepararRemesa(previa.idsIncluidos, {', libres);
  const blob = fuente.indexOf('new Blob([r.xml]', preparar);
  assert.ok(libres > 0 && preparar > libres && blob > preparar, 'leer → marcar y generar → descargar');
  assert.doesNotMatch(fuente, /marcarRecibosEnviadosAlBanco\(idsIncluidos\)|new Blob\(\[xml\]/, 'ni marcar ni descargar el fichero previo');
  assert.ok(fuente.includes('if (final.nAdeudos !== ids.length) throw'), 'el fichero lleva todos los marcados o falla (y se deshace)');
  assert.ok(fuente.includes('avisoCobrosEnMarchaFueraDeRemesa(libres)'));
});

test('⚠️ marcar exige PENDIENTE y sin cobro en marcha en el UPDATE; deshacer exige EN_CURSO', () => {
  const contexto = leer('lib/studio-context.tsx');
  assert.ok(contexto.includes("dbUpdateRecibosBatch(ids, { estado: 'EN_CURSO' }, 'PENDIENTE', { sinCobroEnMarcha: true })"));
  assert.ok(contexto.includes("dbUpdateRecibosBatch(ids, { estado: 'PENDIENTE' }, 'EN_CURSO', { sinCobroEnMarcha: true })"));

  const datos = leer('lib/supabase-data.ts');
  const actualizar = cuerpoDe(datos, 'export async function dbUpdateRecibosBatch(');
  assert.ok(actualizar.includes('if (opciones.sinCobroEnMarcha) {'));
  assert.ok(actualizar.includes('for (const col of COLUMNAS_COBRO_EN_MARCHA) q = q.is(col, null);'));
  // Y el propio UPDATE excluye la penalización marcada «sin reintentos» (la marca puede llegar entre la vista previa y el UPDATE).
  // Solo al ENVIAR (→ EN_CURSO): la vuelta «no llegó a ir al banco» con una penalización marcada tiene que poder hacerse.
  assert.ok(actualizar.includes("if (changes.estado === 'EN_CURSO') q = q.or(FILTRO_PENALIZACION_NO_MARCADA);"));
  assert.equal(FILTRO_PENALIZACION_NO_MARCADA, 'tras_cancelar_cuota.is.null,tras_cancelar_cuota.neq.SIN_REINTENTOS,id.not.like.rec-penaliz-*');
  // Los UPDATE que inician un cobro en el mostrador y en el Checkout de la alumna lo exigen también.
  assert.ok(leer('app/api/pos/recibo/route.ts').includes('.or(FILTRO_PENALIZACION_NO_MARCADA)'));
  assert.ok(leer('app/api/stripe/checkout/route.ts').includes('.or(FILTRO_PENALIZACION_NO_MARCADA)'));
  const lectura = cuerpoDe(datos, 'export async function dbLeerRecibosParaRemesa(');
  // Las columnas salen de la constante: una nueva entra sola en la lectura.
  assert.ok(lectura.includes('.select(SELECT_RECIBOS_REMESA)'), 'la lectura trae las columnas de «cobro en marcha» y la cuota');
  for (const col of COLUMNAS_COBRO_EN_MARCHA) assert.ok(SELECT_RECIBOS_REMESA.includes(col), col);
  assert.ok(SELECT_RECIBOS_REMESA.includes('suscripciones(estado, fecha_fin, bolsas, planes_tarifa(tipo, reparto_sesiones))'));
  // Con el «hoy» con el que se decide si una cuota ya venció: el del ESTUDIO, como el
  // cron de renovaciones. Con el de UTC, entre las 00:00 y las 02:00 de Madrid una
  // cuota vencida ayer seguía «sin vencer» y la remesa la dejaba fuera.
  assert.match(lectura, /return \{ ok: true, filas, hoy: hoyEnEstudio\(\) \};/);
  assert.match(lectura, /if \(error\) return \{ ok: false \};/);
  assert.match(lectura, /catch \{\s*return \{ ok: false \};/);
});

test('las columnas de «cobro en marcha» son las mismas que impiden borrar el recibo de una penalización', () => {
  const borrar = cuerpoDe(leer('lib/billing/penalizacion-recibo-server.ts'), 'export async function borrarReciboDePenalizacionSinCobro(');
  const filtros = [...borrar.matchAll(/\.is\('([a-z_]+)', null\)/g)].map(m => m[1]).sort();
  assert.deepEqual(filtros, [...COLUMNAS_COBRO_EN_MARCHA].sort());
});

// ── Vista previa ─────────────────────────────────────────────────────────────

const pend = (id: string, socioId: string | null, importe = 89) => ({ id, socioId, importe });
const filaLibre = (id: string, extra: Partial<FilaReciboRemesa> = {}): [string, FilaReciboRemesa] =>
  [id, { id, estado: 'PENDIENTE', proximo_reintento: null, stripe_payment_intent_id: null, checkout_session_id: null, cobro_mostrador_pi: null, ...extra }];

test('vista previa: qué entra y, de lo que no, por qué; los clientes sin domiciliar, en una sola línea', () => {
  const v = vistaPreviaRemesa({
    pendientes: [
      pend('a', 'nuria'), pend('b', 'elena', 65),
      pend('c', 'cris'), pend('d', 'cris', 15), pend('v', null, 12), // sin domiciliar
      pend('r', 'raquel', 130), // reintento programado
      pend('o', 'olga'), // pago online abierto
      pend('x', 'xenia'), // ya no pendiente
      pend('rec-penaliz-p1', 'pili', 10), // penalización sin aprobar
    ],
    conMandatoVigente: id => id !== 'cris',
    penalizaciones: { ok: true, estadoPorRecibo: new Map([['rec-penaliz-p1', 'PENDIENTE_APROBACION']]) },
    cobrosEnMarcha: { ok: true, filas: new Map([
      filaLibre('a'), filaLibre('b'),
      filaLibre('r', { proximo_reintento: '2026-10-05T08:30:00Z' }),
      filaLibre('o', { checkout_session_id: 'cs_1' }),
      filaLibre('x', { estado: 'COBRADO' }),
      filaLibre('rec-penaliz-p1'),
    ]) },
  });
  assert.deepEqual(v.entran.map(r => r.id), ['a', 'b']);
  assert.equal(v.total, 154);
  assert.deepEqual(v.sinDomiciliar, { recibos: 3, clientas: 1, importe: 116 });
  assert.deepEqual(v.fuera.map(f => [f.recibo.id, f.motivo, f.detalle]), [
    ['r', 'COBRO_EN_MARCHA', 'tiene programado el cobro automático con su tarjeta o domiciliación'],
    ['o', 'COBRO_EN_MARCHA', 'tiene abierto un pago online'],
    ['x', 'YA_NO_PENDIENTE', 'ya no está pendiente'],
    ['rec-penaliz-p1', 'PENALIZACION_SIN_APROBAR', 'es una penalización sin el cobro aprobado'],
  ]);
});

test('vista previa: sin poder leer, nada entra (y se dice)', () => {
  const v = vistaPreviaRemesa({
    pendientes: [pend('a', 'nuria')],
    conMandatoVigente: () => true,
    penalizaciones: { ok: true, estadoPorRecibo: new Map() },
    cobrosEnMarcha: { ok: false },
  });
  assert.deepEqual(v.entran, []);
  assert.equal(v.fuera[0].motivo, 'SIN_COMPROBAR');
});

test('el día de cargo lo fija la base de datos: el «+ 5» y la zona de la migración son los de la pantalla', async () => {
  const { readdirSync } = await import('node:fs');
  const { TZ_ESTUDIO } = await import('../utils.ts');
  const dir = join(import.meta.dirname, '../../supabase/migrations');
  const nombre = readdirSync(dir).find(n => n.endsWith('_recibos_marcas_de_tiempo.sql'));
  assert.ok(nombre, 'no encuentro la migración de las marcas de tiempo de recibos');
  const sql = readFileSync(join(dir, nombre), 'utf8');
  assert.ok(sql.includes(`then v_hoy + ${DIAS_HASTA_CARGO_REMESA}`), 'la vista previa anuncia otro día que el que pide el fichero');
  assert.ok(sql.includes(`v_hoy date := (now() at time zone '${TZ_ESTUDIO}')::date;`), 'el «hoy» del trigger no es el del estudio');
});

test('el botón ya no calcula el día de cargo con el reloj del dispositivo: usa el que devuelve el marcado', () => {
  const fuente = leer('components/cobros/boton-remesa-sepa.tsx');
  assert.doesNotMatch(fuente, /5 \* 24 \* 3600_000/);
  assert.match(fuente, /cargoPedidoPara: res\.cargoPedidoPara \?\? new Map\(\)/);
  assert.match(fuente, /generarXml: \(ids, fechaCargo\) =>/);
  assert.match(fuente, /a\.download = `remesa-sepa-\$\{r\.fechaCargo\}\.xml`/);
  const datos = leer('lib/supabase-data.ts');
  assert.ok(cuerpoDe(datos, 'export async function dbUpdateRecibosBatch(').includes("q.select('id, cargo_pedido_para')"), 'el marcado devuelve el día de cargo');
});

// ── Revisión del 5-oct (#11): la renovación de una cuota que no toca cobrar ─────
// Una renovación pedida desde la app y abandonada quedaba sin sesión (la caducada
// se suelta) y la remesa la domiciliaba semanas antes de vencer, o con la cuota ya
// cancelada (y al confirmarla, la reactivaba). La misma regla que el cobro automático.

const conCuota = (id: string, cuota: { estado: string; fecha_fin: string | null; tipo: string }, extra: Partial<FilaReciboRemesa> = {}): FilaReciboRemesa => ({
  id, estado: 'PENDIENTE', proximo_reintento: null, stripe_payment_intent_id: null, checkout_session_id: null, cobro_mostrador_pi: null,
  es_renovacion: true, tras_cancelar_cuota: null,
  suscripciones: { estado: cuota.estado, fecha_fin: cuota.fecha_fin, planes_tarifa: { tipo: cuota.tipo } },
  ...extra,
});

test('la renovación de una cuota sin vencer, en pausa o cancelada no entra en la remesa', () => {
  const hoy = '2026-10-06';
  const sinVencer = conCuota('a', { estado: 'ACTIVA', fecha_fin: '2026-10-31', tipo: 'MENSUAL' });
  const vencida = conCuota('b', { estado: 'ACTIVA', fecha_fin: '2026-10-05', tipo: 'MENSUAL' });
  const pausada = conCuota('c', { estado: 'PAUSADA', fecha_fin: '2026-10-01', tipo: 'MENSUAL' });
  const cancelada = conCuota('d', { estado: 'CANCELADA', fecha_fin: '2026-10-01', tipo: 'MENSUAL' });
  const canceladaReintentar = conCuota('e', { estado: 'CANCELADA', fecha_fin: '2026-10-01', tipo: 'MENSUAL' }, { tras_cancelar_cuota: 'REINTENTAR' });
  const bono = conCuota('f', { estado: 'ACTIVA', fecha_fin: '2026-12-31', tipo: 'BONO' });
  const venta = conCuota('g', { estado: 'ACTIVA', fecha_fin: '2026-12-31', tipo: 'MENSUAL' }, { es_renovacion: false });
  assert.equal(renovacionEnEsperaDeFila(sinVencer, hoy), 'CUOTA_SIN_VENCER');
  assert.equal(renovacionEnEsperaDeFila(conCuota('h', { estado: 'ACTIVA', fecha_fin: hoy, tipo: 'MENSUAL' }), hoy), 'CUOTA_SIN_VENCER', 'el día que vence aún no');
  assert.equal(renovacionEnEsperaDeFila(vencida, hoy), null);
  assert.equal(renovacionEnEsperaDeFila(pausada, hoy), 'CUOTA_PAUSADA');
  assert.equal(renovacionEnEsperaDeFila(cancelada, hoy), 'CUOTA_CANCELADA');
  assert.equal(renovacionEnEsperaDeFila(canceladaReintentar, hoy), null, 'al cancelar se dijo «sigue reintentando»: es deuda');
  assert.equal(renovacionEnEsperaDeFila(bono, hoy), null, 'la de un bono la decide quien la creó');
  assert.equal(renovacionEnEsperaDeFila(venta, hoy), null, 'una venta no es una renovación');
  assert.equal(renovacionEnEsperaDeFila({ ...sinVencer, suscripciones: null }, hoy), null, 'sin cuota, como antes');

  const lectura = { ok: true as const, filas: new Map([sinVencer, vencida, pausada].map(f => [f.id, f])), hoy };
  const r = recibosSinCobroEnMarcha([{ id: 'a' }, { id: 'b' }, { id: 'c' }], lectura);
  assert.deepEqual(r.entran.map(x => x.id), ['b']);
  assert.equal(r.fueraRenovacionEnEspera, 2);
  assert.match(avisoCobrosEnMarchaFueraDeRemesa(r) ?? '', /2 recibos no entran: son renovaciones de una cuota que todavía no toca cobrar/);
  // Sin «hoy» (una lectura de antes), como antes: no se decide nada por fecha.
  assert.equal(recibosSinCobroEnMarcha([{ id: 'a' }], { ok: true, filas: lectura.filas }).entran.length, 1);

  const v = vistaPreviaRemesa({
    pendientes: [pend('a', 's1'), pend('b', 's1')],
    conMandatoVigente: () => true,
    penalizaciones: { ok: true, estadoPorRecibo: new Map() },
    cobrosEnMarcha: lectura,
  });
  assert.deepEqual(v.entran.map(x => x.id), ['b']);
  assert.deepEqual(v.fuera.map(f => [f.recibo.id, f.motivo, f.detalle]), [['a', 'RENOVACION_EN_ESPERA', 'es la renovación de una cuota que aún no ha vencido']]);
});

test('⚠️ la vista previa excluye lo mismo que la generación: una penalización marcada «sin reintentos» no entra ni suma al total', () => {
  const marcada = { ...libre('rec-penaliz-1'), tras_cancelar_cuota: 'SIN_REINTENTOS', suscripciones: null };
  const v = vistaPreviaRemesa({
    pendientes: [{ id: 'rec-penaliz-1', socioId: 's1', importe: 12 }, { id: 'ok', socioId: 's1', importe: 30 }],
    conMandatoVigente: () => true,
    penalizaciones: { ok: true, estadoPorRecibo: new Map([['rec-penaliz-1', 'RECIBO_CREADO']]) },
    cobrosEnMarcha: leidas(marcada as FilaReciboRemesa, libre('ok')),
  });
  assert.deepEqual(v.entran.map(x => x.id), ['ok']);
  assert.equal(v.total, 30);
  assert.deepEqual(v.fuera.map(f => [f.recibo.id, f.motivo]), [['rec-penaliz-1', 'REVISION_PENDIENTE']]);
  assert.doesNotMatch(v.fuera[0].detalle, /\d/);
});
