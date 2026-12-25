import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resumirRecibos } from '../billing/situacion-recibo.ts';
import { ingresosAlDia } from '../inicio/cifras.ts';
import {
  acumuladoDelMes, comparar, construirCobros, construirInformes, construirPortada, inicioDeMeses, inicioMesPasado, ocupacionSemana,
  type ReciboNegocio,
} from './negocio-reglas.ts';

const HOY = '2026-12-10';
let n = 0;
const recibo = (p: Partial<ReciboNegocio>): ReciboNegocio => ({
  id: `r${++n}`, socioId: 's1', concepto: 'Cuota', importe: 50, estado: 'COBRADO', fechaVencimiento: '2026-12-01', fechaCobro: null, metodoCobro: 'TARJETA', ...p,
});
const nombres = new Map([['s1', 'Laura Méndez'], ['s2', 'Carmen Ruiz']]);

const RECIBOS = [
  recibo({ fechaCobro: '2026-12-02', importe: 100 }),
  recibo({ fechaCobro: '2026-12-10', importe: 60, importeDevuelto: 20, socioId: 's2' }),
  recibo({ fechaCobro: '2026-12-10', importe: 15, socioId: null, concepto: 'Agua' }),
  recibo({ fechaCobro: '2026-11-05', importe: 80 }),
  recibo({ fechaCobro: '2026-11-25', importe: 500 }),
  // Devuelto entero: ni ingreso ni deuda.
  recibo({ estado: 'DEVUELTO', fechaCobro: '2026-12-03', importe: 40, importeDevuelto: 40 }),
  recibo({ estado: 'DEVUELTO', importe: 70, socioId: 's2', fechaVencimiento: '2026-11-20' }),
  recibo({ estado: 'PENDIENTE', importe: 30, socioId: 's2', fechaVencimiento: '2026-12-05' }),
  recibo({ estado: 'PENDIENTE', importe: 9.99, socioId: 'borrada', fechaVencimiento: '2026-12-08' }),
  recibo({ estado: 'EN_CURSO', importe: 45 }),
  recibo({ estado: 'ANULADO', importe: 999 }),
];

test('las cifras son las mismas que las del panel', () => {
  const p = construirPortada(RECIBOS, HOY);
  const panel = resumirRecibos(RECIBOS);
  const mes = ingresosAlDia(RECIBOS, HOY);
  assert.equal(p.ingresos.mes, mes.actual);
  assert.equal(p.ingresos.mesPasadoAlDia, mes.anterior);
  assert.equal(p.teDeben, Math.round((panel.porCobrar + panel.impagado) * 100) / 100);
  assert.deepEqual(p.ingresos, { hoy: 55, mes: 155, mesPasadoAlDia: 80 });
  // La de un cliente borrado también se debe, y Hoy y Cobros dicen lo mismo.
  assert.equal(p.teDeben, 109.99);
  assert.equal(construirCobros(RECIBOS, nombres, HOY).teDeben, p.teDeben);
  assert.equal(p.porDia.length, 14);
  assert.equal(p.porDia.at(-1), 55);
});

test('la portada no lleva ningún nombre', () => {
  assert.ok(!JSON.stringify(construirPortada(RECIBOS, HOY)).includes('Laura'));
});

test('cobros: quién debe, desde cuándo, lo que está en el banco y lo último que entró', () => {
  const c = construirCobros(RECIBOS, nombres, HOY);
  assert.deepEqual(c.deudas.map((d) => [d.nombre, d.total, d.desde, d.estado, d.socioId]), [
    ['Carmen Ruiz', 100, '2026-11-20', 'DEVUELTO_BANCO', 's2'],
    ['Cliente eliminado', 9.99, '2026-12-08', 'SIN_COBRAR', null],
  ]);
  assert.equal(c.enElBanco, 45);
  assert.deepEqual(c.ultimos.map((u) => [u.fecha, u.importe]), [['2026-12-10', 15], ['2026-12-10', 40], ['2026-12-02', 100], ['2026-11-25', 500], ['2026-11-05', 80]]
    .sort((a, b) => String(b[0]).localeCompare(String(a[0]))));
  assert.equal(c.ultimos.find((u) => u.importe === 15)!.nombre, 'Venta de mostrador');
});

test('lo último cobrado va por la hora del cobro, no por el identificador', () => {
  const c = construirCobros([
    recibo({ id: 'zz', fechaCobro: HOY, cobradoEn: '2026-12-10T08:00:00Z' }), recibo({ id: 'aa', fechaCobro: HOY, cobradoEn: '2026-12-10T17:30:00Z' }),
  ], nombres, HOY, 1);
  assert.deepEqual(c.ultimos.map((u) => u.id), ['aa']);
});

test('el acumulado de este mes acaba en lo cobrado hasta hoy, y el del pasado en el mes entero', () => {
  const { acumulado, ingresos } = construirCobros(RECIBOS, nombres, HOY);
  assert.equal(acumulado.este.length, 10);
  assert.equal(acumulado.este.at(-1), ingresos.mes);
  assert.equal(acumulado.pasado.length, 30);
  assert.equal(acumulado.pasado[9], ingresos.mesPasadoAlDia);
  assert.equal(acumulado.pasado.at(-1), 580);
  assert.deepEqual(acumuladoDelMes([], '2026-12', 3), [0, 0, 0]);
});

test('ocupación de la semana: por plazas, sin canceladas y sin pasar del aforo', () => {
  const dias = ['2026-12-07', '2026-12-08'];
  const c = (fecha: string, aforo: number, confirmadas: number, cancelada = false) => ({ fecha, aforo, confirmadas, cancelada });
  assert.deepEqual(ocupacionSemana([c(dias[0], 4, 4), c(dias[0], 12, 0), c(dias[1], 8, 10), c(dias[1], 8, 8, true), c('2026-12-09', 8, 8)], dias),
    { ocupadas: 12, plazas: 24, clases: 3, porDia: [25, 100] });
});

test('informes: la media es de quien ha pagado este mes; sin nadie, no hay media', () => {
  const semana = ocupacionSemana([], []);
  const socios = [{ fechaAlta: '2026-12-03' }, { fechaAlta: '2026-12-10' }, { fechaAlta: '2026-11-04' }, { fechaAlta: '2026-11-29' }, { fechaAlta: null }];
  const i = construirInformes({ recibos: RECIBOS, socios, semana, semanaPasada: semana, hoy: HOY, diaDe: (d) => d });
  assert.equal(i.mediaPorCliente, 70); // (100 + 40) / 2; la venta de mostrador no es de nadie.
  assert.deepEqual([i.altas.mes, i.altas.mesPasadoAlDia, i.altas.porDia.length], [2, 1, 10]);
  assert.equal(i.meses.length, 6);
  assert.equal(i.meses.at(-1)!.total, i.ingresos.mes);
  assert.equal(construirInformes({ recibos: [], socios: [], semana, semanaPasada: semana, hoy: HOY, diaDe: (d) => d }).mediaPorCliente, null);
});

test('comparar no da porcentajes sobre cero', () => {
  assert.equal(comparar(100, 0, 'el mes pasado'), null);
  assert.deepEqual(comparar(112, 100, 'el mes pasado'), { signo: 'mas', texto: '12 % más que el mes pasado' });
  assert.deepEqual(comparar(90, 100, 'el mes pasado'), { signo: 'menos', texto: '10 % menos que el mes pasado' });
  assert.equal(comparar(100.1, 100, 'el mes pasado')!.signo, 'igual');
});

test('hasta dónde se lee', () => {
  assert.equal(inicioMesPasado('2026-01-15'), '2025-12-01');
  assert.equal(inicioDeMeses('2026-03-31', 6), '2025-10-01');
});
