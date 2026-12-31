import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ajusteEncendidoEn, averiasRecientes, cobradoConFacturaSiempre, recibosCobradosSinFactura, recibosConFacturaAutomaticaAusente, registradoMasTarde, separarPorAjuste } from './facturas-sin-sellar.ts';

test('un recibo sin factura sale en el resultado', () => {
  const r = recibosCobradosSinFactura(
    [{ id: 'rec-1', studioId: 's1', fechaCobro: '2026-08-01' }],
    new Set(),
  );
  assert.deepEqual(r, [{ id: 'rec-1', studioId: 's1', fechaCobro: '2026-08-01' }]);
});

test('un recibo con factura no sale', () => {
  const r = recibosCobradosSinFactura(
    [{ id: 'rec-1', studioId: 's1', fechaCobro: '2026-08-01' }],
    new Set(['rec-1']),
  );
  assert.deepEqual(r, []);
});

test('mezcla: solo los que faltan, y de cualquier estudio', () => {
  const recibos = [
    { id: 'a', studioId: 's1', fechaCobro: null },
    { id: 'b', studioId: 's1', fechaCobro: null },
    { id: 'c', studioId: 's2', fechaCobro: null },
  ];
  const r = recibosCobradosSinFactura(recibos, new Set(['b']));
  assert.deepEqual(r.map(x => x.id), ['a', 'c']);
});

test('sin recibos: lista vacía, no revienta con un set vacío', () => {
  assert.deepEqual(recibosCobradosSinFactura([], new Set()), []);
});

// C-3 (60ª pasada): antes había aquí un test que exigía lo contrario —que un
// cobro en efectivo NO saliera en «sin factura»— y por eso el cron de
// vigilancia era ciego a los 3 cobros en efectivo sin factura de producción.
// La regla de negocio no ha cambiado (el efectivo no factura SOLO); lo que
// cambia es que «no le toca factura automática» ya no significa «no mirar».
const RECIBOS = [
  { id: 'r-efectivo', studioId: 's1', fechaCobro: '2026-09-10', metodoCobro: 'EFECTIVO' },
  { id: 'r-tarjeta', studioId: 's1', fechaCobro: '2026-09-10', metodoCobro: 'TARJETA' },
  { id: 'r-sinmetodo', studioId: 's1', fechaCobro: '2026-09-10', metodoCobro: null },
];

test('la VIGILANCIA ve también el efectivo: está cobrado y no tiene factura', () => {
  const salida = recibosCobradosSinFactura(RECIBOS, new Set<string>());
  assert.deepEqual(salida.map(r => r.id), ['r-efectivo', 'r-tarjeta', 'r-sinmetodo']);
});

test('la AVERÍA deja fuera el efectivo: no le tocaba factura automática', () => {
  const salida = recibosConFacturaAutomaticaAusente(RECIBOS, new Set<string>());
  assert.deepEqual(salida.map(r => r.id), ['r-tarjeta', 'r-sinmetodo']);
});

test('lo ya facturado no aparece en ninguna de las dos preguntas', () => {
  const todos = new Set(RECIBOS.map(r => r.id));
  assert.deepEqual(recibosCobradosSinFactura(RECIBOS, todos), []);
  assert.deepEqual(recibosConFacturaAutomaticaAusente(RECIBOS, todos), []);
});


test('avería reciente: solo pasado el reintento de 72 h y dentro de los 10 días', () => {
  const ahora = new Date('2026-09-22T07:20:00Z');
  const r = (id: string, fechaCobro: string | null) => ({ id, studioId: 's', fechaCobro, metodoCobro: 'TARJETA' });
  const out = averiasRecientes([
    r('en-reintento', '2026-09-20T10:00:00Z'),
    r('reciente', '2026-09-17T10:00:00Z'),
    r('atasco-viejo', '2026-08-20T10:00:00Z'),
    r('sin-fecha', null),
  ], ahora);
  assert.deepEqual(out.map(x => x.id), ['reciente']);
});

test('«Hacerle factura» en efectivo que no llegó a sellarse es avería, como la de tarjeta', () => {
  const efectivo = [
    { id: 'pedida', studioId: 's', fechaCobro: '2026-10-01', metodoCobro: 'EFECTIVO', facturaPendienteSellar: true },
    { id: 'sin-pedir', studioId: 's', fechaCobro: '2026-10-01', metodoCobro: 'EFECTIVO', facturaPendienteSellar: false },
  ];
  assert.deepEqual(recibosConFacturaAutomaticaAusente(efectivo, new Set<string>()).map(r => r.id), ['pedida']);
});

test('factura siempre: solo vigila los cobros desde el 4-oct-2026 (hora de Madrid), nunca hacia atrás', () => {
  assert.equal(cobradoConFacturaSiempre({ fechaCobro: '2026-10-03' }), false, 'el día de margen todavía no');
  assert.equal(cobradoConFacturaSiempre({ fechaCobro: '2026-10-04' }), true);
  assert.equal(cobradoConFacturaSiempre({ fechaCobro: '2026-10-03T21:59:00Z' }), false);
  assert.equal(cobradoConFacturaSiempre({ fechaCobro: '2026-10-03T22:00:00Z' }), true);
  assert.equal(cobradoConFacturaSiempre({ fechaCobro: null }), false, 'sin fecha no se sabe si es de antes');
});

const bizum = { studioId: 'st-ficticio', fechaCobro: '2026-12-10', metodoCobro: 'BIZUM' };
const cobro = (id: string, cobradoEn: string | null) => ({ ...bizum, id, cobradoEn });
// Apagado al empezar a anotar → encendido el día 10 → apagado otra vez el 20.
const historial = {
  desde: '2026-12-01T00:00:00Z',
  cambios: [{ activo: true, en: '2026-12-10T00:00:00Z' }, { activo: false, en: '2026-12-20T00:00:00Z' }],
  activoHoy: false,
};

test('OFF→ON→OFF: cuenta cómo estaba el ajuste al cobrar, no hoy', () => {
  const recibos = [cobro('apagado-1', '2026-12-05T10:00:00Z'), cobro('encendido', '2026-12-15T10:00:00Z'), cobro('apagado-2', '2026-12-25T10:00:00Z')];
  const r = separarPorAjuste(recibos, new Map([['st-ficticio', historial]]));
  assert.deepEqual(r.averia.map(x => x.id), ['encendido']);
  assert.deepEqual(r.ajusteApagado.map(x => x.id), ['apagado-1', 'apagado-2']);
  assert.deepEqual(r.noVerificable, []);
});

test('lo anterior al historial, o sin instante o sin historial, es no verificable', () => {
  const recibos = [cobro('antes', '2026-11-30T10:00:00Z'), cobro('sin-instante', null), { ...cobro('sin-historial', '2026-12-15T10:00:00Z'), studioId: 'st-otro' }];
  const r = separarPorAjuste(recibos, new Map([['st-ficticio', { ...historial, activoHoy: true }]]));
  assert.deepEqual(r.noVerificable.map(x => x.id), ['antes', 'sin-instante', 'sin-historial']);
  assert.deepEqual(r.averia, []);
  // Ninguno desaparece del aviso general.
  assert.equal(recibosCobradosSinFactura(recibos, new Set()).length, 3);
});

test('sin cambios anotados vale el valor actual; lo marcado pendiente es avería siempre', () => {
  const sin = { desde: '2026-12-01T00:00:00Z', cambios: [], activoHoy: true };
  assert.equal(ajusteEncendidoEn(sin, '2026-12-05T00:00:00Z'), true);
  assert.equal(ajusteEncendidoEn({ ...sin, activoHoy: false }, '2026-12-05T00:00:00Z'), false);
  const pendiente = { ...cobro('pendiente', null), facturaPendienteSellar: true };
  assert.deepEqual(separarPorAjuste([pendiente], new Map()).averia.map(x => x.id), ['pendiente']);
});

test('transferencia o domiciliación (sin hora): se afirma solo si no hubo cambios desde ese día', () => {
  const sinHora = (id: string, fechaCobro: string) => ({ ...bizum, id, fechaCobro, metodoCobro: 'TRANSFERENCIA', cobradoEn: null });
  const r = separarPorAjuste(
    [sinHora('tras-el-ultimo-cambio', '2026-12-22'), sinHora('con-cambios-despues', '2026-12-15'), sinHora('anterior', '2026-11-30')],
    new Map([['st-ficticio', { ...historial, cambios: [historial.cambios[0]], activoHoy: true }]]),
  );
  assert.deepEqual(r.averia.map(x => x.id), ['tras-el-ultimo-cambio', 'con-cambios-despues']);
  assert.deepEqual(r.noVerificable.map(x => x.id), ['anterior']);
  const cambiado = separarPorAjuste([sinHora('con-cambio', '2026-12-15')], new Map([['st-ficticio', historial]]));
  assert.deepEqual(cambiado.noVerificable.map(x => x.id), ['con-cambio']);
});

// «Fecha del cobro»: un Bizum del 15-dic apuntado el 5-ene pide su factura el 5-ene.
test('un cobro apuntado otro día se vigila desde que se registró, no desde el día del cobro', () => {
  const tarde = { id: 'a', studioId: 's', fechaCobro: '2026-12-15', registradoEn: '2027-01-05T10:00:00Z' };
  assert.equal(registradoMasTarde(tarde), tarde.registradoEn);
  assert.equal(registradoMasTarde({ ...tarde, registradoEn: '2026-12-15T22:00:00Z' }), null, 'mismo día');
  assert.deepEqual(averiasRecientes([tarde], new Date('2027-01-09T10:00:00Z')).map(r => r.id), ['a']);
  assert.deepEqual(averiasRecientes([tarde], new Date('2027-01-06T10:00:00Z')), [], 'aún puede sellarse solo');
  const historial = new Map([['s', { desde: '2026-12-01T00:00:00Z', cambios: [{ activo: false, en: '2027-01-01T00:00:00Z' }], activoHoy: false }]]);
  assert.equal(separarPorAjuste([tarde], historial).ajusteApagado.length, 1, 'al registrarlo ya estaba apagado');
});
