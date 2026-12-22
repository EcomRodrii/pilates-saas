// La forma de `simular` (§4) para cambio, baja y pausa: cada cifra viene de la regla de ejecución y lo que solo
// decide la base va en `no_predecible`, nunca inventado.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evaluarCambioConDiferencia, planificarCambioAlRenovar, planificarCambioConDiferencia, type CuotaDelCambio, type PlanDelCambio } from '../billing/cambio-cuota.ts';
import {
  diaSiguienteISO, mismasReservas, simulacionBajaConPreaviso, simulacionBajaSinPreaviso, simulacionCambioAlRenovar,
  leerSimular, simulacionCambioConDiferencia, simulacionPausa, VERSION_CONTRATO_SIMULAR, type FilaBajaPreaviso,
} from './simulacion.ts';

const cuota = (p: Partial<CuotaDelCambio> = {}): CuotaDelCambio => ({
  id: 'sus-1', socioId: 'soc-1', estado: 'ACTIVA', fechaFin: '2026-11-30', planId: 'plan-a', ...p,
});
const plan = (p: Partial<PlanDelCambio> & Pick<PlanDelCambio, 'id'>): PlanDelCambio => ({
  nombre: p.id, tipo: 'MENSUAL', precio: 49, activo: true, periodicidadMeses: 1, ...p,
});
const entrada = (p: { planNuevo?: PlanDelCambio; recibosSinCobrar?: boolean } = {}) => ({
  cuota: cuota(), planActual: plan({ id: 'plan-a', nombre: 'Esencial', precio: 49 }),
  planNuevo: p.planNuevo ?? plan({ id: 'plan-b', nombre: 'Premium', precio: 69 }),
  socioId: 'soc-1', recibosSinCobrar: p.recibosSinCobrar ?? false, hoyISO: '2026-11-19',
});

test('cambio cobrando la diferencia: el importe es el de la regla de ejecución y es lo que se manda al confirmar', () => {
  const decision = evaluarCambioConDiferencia(entrada());
  const s = simulacionCambioConDiferencia({ decision, ajusteActivo: true, fechaFin: '2026-11-30', precioNuevo: 69 });
  assert.equal(s.version_contrato, VERSION_CONTRATO_SIMULAR);
  assert.equal(s.posible, true);
  assert.equal(s.importe_ahora?.total, 8);
  assert.deepEqual(s.importe_ahora?.desglose.map(d => d.codigo), ['DIFERENCIA_PROPORCIONAL']);
  assert.deepEqual(s.proximo_cargo, { fecha: '2026-12-01', importe: 69 });
  assert.equal(s.ancla, '2026-11-30');
  assert.deepEqual(s.confirmar, { importeConfirmado: 8 });
  // Lo simulado, confirmado tal cual, pasa la comprobación de la ejecución.
  const ejecucion = planificarCambioConDiferencia({ ...entrada(), importeConfirmado: s.confirmar.importeConfirmado as number });
  assert.equal(ejecucion.ok, true);
  assert.equal(ejecucion.ok && ejecucion.importe, s.importe_ahora?.total);
});

test('cambio: la simulación y la ejecución dicen que no por el mismo código', () => {
  const sinCobrar = entrada({ recibosSinCobrar: true });
  const s = simulacionCambioConDiferencia({ decision: evaluarCambioConDiferencia(sinCobrar), ajusteActivo: true, fechaFin: '2026-11-30', precioNuevo: 69 });
  const e = planificarCambioConDiferencia({ ...sinCobrar, importeConfirmado: 8 });
  assert.equal(s.posible, false);
  assert.equal(s.motivos[0].codigo, !e.ok ? e.codigo : 'ok');
  assert.equal(s.importe_ahora, null, 'sin cambio posible no se anuncia ningún importe');
  assert.equal(s.proximo_cargo, null);
});

test('cambio con el ajuste del estudio apagado: AJUSTE_APAGADO, sin cifras', () => {
  const s = simulacionCambioConDiferencia({ decision: null, ajusteActivo: false, fechaFin: '2026-11-30', precioNuevo: 69 });
  assert.equal(s.posible, false);
  assert.equal(s.motivos[0].codigo, 'AJUSTE_APAGADO');
  assert.equal(s.importe_ahora, null);
});

test('cambio al renovar: hoy 0 €, el plan nuevo entero el día de la renovación; se confirma con la fecha', () => {
  const nuevo = plan({ id: 'plan-c', nombre: 'Básico', precio: 39 });
  const decision = planificarCambioAlRenovar({ ...entrada({ planNuevo: nuevo }) });
  const s = simulacionCambioAlRenovar({ decision, precioNuevo: 39 });
  assert.equal(s.posible, true);
  assert.deepEqual(s.importe_ahora, { total: 0, desglose: [] });
  assert.deepEqual(s.proximo_cargo, { fecha: '2026-12-01', importe: 39 });
  assert.deepEqual(s.confirmar, { fechaRenovacionEsperada: '2026-11-30', precioNuevoEsperado: 39 });
  const subida = simulacionCambioAlRenovar({ decision: planificarCambioAlRenovar(entrada()), precioNuevo: 69 });
  assert.equal(subida.posible, false);
  assert.equal(subida.motivos[0].codigo, 'SUBIDA_AL_RENOVAR');
});

test('cambio: reservas y cupo no se prometen (la ejecución no los revisa)', () => {
  const s = simulacionCambioConDiferencia({ decision: evaluarCambioConDiferencia(entrada()), ajusteActivo: true, fechaFin: '2026-11-30', precioNuevo: 69 });
  assert.equal(s.reservas, null);
  assert.equal(s.saldo, null);
  // Cupo de la tarifa y capacidad: solo los decide la RPC al confirmar.
  assert.deepEqual(s.no_predecible.map(n => n.campo).sort(), ['posible', 'reservas', 'saldo']);
});

test('cambio: el próximo cobro solo se da si el estudio renueva con el recibo de siempre', () => {
  const decision = evaluarCambioConDiferencia(entrada());
  const base = { decision, ajusteActivo: true, fechaFin: '2026-11-30', precioNuevo: 69 } as const;
  assert.deepEqual(simulacionCambioConDiferencia({ ...base, renovacionAlineada: false }).proximo_cargo, { fecha: '2026-12-01', importe: 69 });
  for (const [alineada, codigo] of [[true, 'RENOVACION_ALINEADA_AL_DIA_1'], [null, 'MODO_DE_RENOVACION_ILEGIBLE']] as const) {
    const s = simulacionCambioConDiferencia({ ...base, renovacionAlineada: alineada });
    assert.equal(s.proximo_cargo, null, 'con el día 1 proporcional no se inventa el importe ni la fecha');
    assert.ok(s.no_predecible.some(n => n.campo === 'proximo_cargo' && n.codigo === codigo));
    assert.equal(s.importe_ahora?.total, simulacionCambioConDiferencia(base).importe_ahora?.total, 'la diferencia de hoy no depende de eso');
  }
  const r = simulacionCambioAlRenovar({ decision: planificarCambioAlRenovar(entrada({ planNuevo: plan({ id: 'plan-c', nombre: 'Básico', precio: 39 }) })), precioNuevo: 39, renovacionAlineada: true });
  assert.equal(r.proximo_cargo, null);
  assert.ok(r.no_predecible.some(n => n.campo === 'proximo_cargo'));
});

test('cambio con la baja programada: la nueva la hereda, así que no hay próximo cobro', () => {
  const s = simulacionCambioConDiferencia({
    decision: evaluarCambioConDiferencia(entrada()), ajusteActivo: true, fechaFin: '2026-11-30', precioNuevo: 69, sinMasCobros: true,
  });
  assert.equal(s.posible, true);
  assert.equal(s.proximo_cargo, null);
  assert.ok(s.motivos.some(m => m.codigo === 'BAJA_PROGRAMADA_SE_MANTIENE'));
  assert.ok(!s.no_predecible.some(n => n.campo === 'proximo_cargo'), 'no es que no se sepa: no lo hay');
});

test('cambio con diferencia a un plan de más de un mes: se rechaza como la RPC (nunca «posible»)', () => {
  const trimestral = plan({ id: 'plan-t', nombre: 'Trimestral', precio: 180, periodicidadMeses: 3 });
  const d = evaluarCambioConDiferencia(entrada({ planNuevo: trimestral }));
  assert.equal(d.ok, false);
  assert.equal(!d.ok && d.codigo, 'PLAN_NO_VALIDO');
  assert.equal(simulacionCambioConDiferencia({ decision: d, ajusteActivo: true, fechaFin: '2026-11-30', precioNuevo: 180 }).posible, false);
});

test('leerSimular: ausente → false; booleano → él; cualquier otra cosa → null (400)', () => {
  assert.equal(leerSimular(null), false);
  assert.equal(leerSimular({}), false);
  assert.equal(leerSimular({ simular: true }), true);
  assert.equal(leerSimular({ simular: false }), false);
  for (const raro of ['true', 1, 'false', 0, null, {}]) assert.equal(leerSimular({ simular: raro }), null, JSON.stringify(raro));
});

const fila = (p: Partial<FilaBajaPreaviso> = {}): FilaBajaPreaviso => ({
  aplica: true, preaviso_dias: 15, siguiente_cobro: '2026-12-01', fecha_limite: '2026-11-16', en_plazo: true,
  fecha_efectiva: '2026-11-30', ultimo_cobro: '2026-11-01', cobro_pendiente: false, ya_programada: false, ...p,
});

test('baja con preaviso en plazo: sin más cobros; acceso hasta la fecha efectiva de la base', () => {
  const s = simulacionBajaConPreaviso({ fila: fila(), precio: 49, cobraStripe: false, recibos: [], politica: 'ANULAR' });
  assert.equal(s.posible, true);
  assert.equal(s.proximo_cargo, null);
  assert.equal(s.ultimo_acceso, '2026-11-30');
  assert.deepEqual(s.ultimo_cargo, { fecha: '2026-11-01', importe: null });
  assert.ok(s.no_predecible.some(n => n.campo === 'ultimo_cargo.importe'), 'el importe de un cobro ya hecho no se inventa');
  assert.equal(s.motivos[0].codigo, 'BAJA_EN_PLAZO');
  assert.deepEqual(s.confirmar, { fechaEfectivaEsperada: '2026-11-30' });
});

test('baja con preaviso fuera de plazo: una cuota más, el día de la renovación y por la tarifa; con Stripe, sin importe', () => {
  const tarde = fila({ en_plazo: false, fecha_efectiva: '2026-12-31', ultimo_cobro: '2026-12-01' });
  const s = simulacionBajaConPreaviso({ fila: tarde, precio: 49, cobraStripe: false, recibos: [], politica: null });
  assert.deepEqual(s.proximo_cargo, { fecha: '2026-12-01', importe: 49 });
  assert.deepEqual(s.ultimo_cargo, { fecha: '2026-12-01', importe: 49 });
  assert.equal(s.motivos[0].codigo, 'BAJA_FUERA_DE_PLAZO');
  const stripe = simulacionBajaConPreaviso({ fila: tarde, precio: 49, cobraStripe: true, recibos: [], politica: null });
  assert.deepEqual(stripe.proximo_cargo, { fecha: '2026-12-01', importe: null });
  assert.ok(stripe.no_predecible.some(n => n.codigo === 'LO_DECIDE_STRIPE'));
});

test('baja sin preaviso: al vencer usa la misma regla que al programarla; ahora deja de tener acceso hoy', () => {
  const recibos = [{ id: 'rec-1', importe: 49, conReintento: true, pagoEnMarcha: false }];
  const alVencer = simulacionBajaSinPreaviso({ cuando: 'al_vencer', estado: 'ACTIVA', fechaFin: '2026-11-30', puedeProgramar: true, hoy: '2026-11-19', recibos, politica: 'ANULAR' });
  assert.equal(alVencer.posible, true);
  assert.equal(alVencer.ultimo_acceso, '2026-11-30');
  assert.equal(alVencer.proximo_cargo, null);
  assert.deepEqual(alVencer.motivos, [{ codigo: 'RECIBOS_PENDIENTES', datos: { politica: 'ANULAR', recibos } }]);
  const noSe = simulacionBajaSinPreaviso({ cuando: 'al_vencer', estado: 'ACTIVA', fechaFin: null, puedeProgramar: false, hoy: '2026-11-19', recibos: [], politica: null });
  assert.equal(noSe.posible, false);
  assert.equal(noSe.motivos[0].codigo, 'NO_SE_PUEDE_PROGRAMAR');
  const ahora = simulacionBajaSinPreaviso({ cuando: 'ahora', estado: 'ACTIVA', fechaFin: '2026-11-30', puedeProgramar: true, hoy: '2026-11-19', recibos: [], politica: null });
  assert.equal(ahora.ultimo_acceso, '2026-11-19');
  const cancelada = simulacionBajaSinPreaviso({ cuando: 'ahora', estado: 'CANCELADA', fechaFin: null, puedeProgramar: false, hoy: '2026-11-19', recibos: [], politica: null });
  assert.equal(cancelada.posible, false);
});

test('pausa: lo que no hay forma de evaluar sin escribir queda como no predecible, nunca como «sí»', () => {
  const s = simulacionPausa({
    modo: 'crear', conCuota: true, recibos: [],
    dentro: [{ id: 'res-1', inicio: '2026-12-02T09:00:00Z' }], fuera: [{ id: 'res-2', inicio: '2027-01-10T09:00:00Z' }],
  });
  assert.equal(s.posible, null);
  assert.ok(s.no_predecible.some(n => n.campo === 'posible'));
  assert.ok(s.no_predecible.some(n => n.codigo === 'PRIMER_COBRO_DE_MANTENIMIENTO_LO_FIJA_LA_BASE'));
  assert.equal(s.proximo_cargo, null);
  assert.deepEqual(s.reservas?.incompatibles, [{ id: 'res-1', inicio: '2026-12-02T09:00:00Z', motivo: 'DENTRO_DE_LA_PAUSA' }]);
  assert.deepEqual(s.reservas?.compatibles, [{ id: 'res-2', inicio: '2027-01-10T09:00:00Z' }]);
  assert.deepEqual(s.confirmar, { reservasEsperadas: ['res-1'] });
});

test('mismasReservas: mismo conjunto en cualquier orden; una de más o de menos no vale', () => {
  assert.equal(mismasReservas(['a', 'b'], ['b', 'a']), true);
  assert.equal(mismasReservas([], []), true);
  assert.equal(mismasReservas(['a'], ['a', 'b']), false);
  assert.equal(mismasReservas(['a', 'a'], ['a', 'b']), false);
});

test('diaSiguienteISO cruza meses y años sin zona horaria', () => {
  assert.equal(diaSiguienteISO('2026-11-30'), '2026-12-01');
  assert.equal(diaSiguienteISO('2026-12-31T00:00:00+00:00'), '2027-01-01');
});

test('el simulador no escribe: ni insert, ni update, ni delete, ni más RPC que la evaluación de la baja', () => {
  const src = readFileSync(new URL('./simular-servidor.ts', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(src, /\.(insert|update|upsert|delete)\(/);
  assert.deepEqual([...src.matchAll(/\.rpc\('([a-z_]+)'/g)].map(m => m[1]), ['baja_preaviso_evaluar']);
});

test('baja con preaviso fuera de plazo con el día 1 proporcional: la cuota de más no tiene importe fijo', () => {
  const s = simulacionBajaConPreaviso({
    fila: fila({ en_plazo: false, fecha_efectiva: '2026-12-31' }), precio: 49, cobraStripe: false, recibos: [], politica: null, renovacionAlineada: true,
  });
  assert.equal(s.proximo_cargo?.fecha, '2026-12-01');
  assert.equal(s.proximo_cargo?.importe, null);
  assert.ok(s.no_predecible.some(n => n.campo === 'proximo_cargo.importe' && n.codigo === 'RENOVACION_ALINEADA_AL_DIA_1'));
  const normal = simulacionBajaConPreaviso({
    fila: fila({ en_plazo: false, fecha_efectiva: '2026-12-31' }), precio: 49, cobraStripe: false, recibos: [], politica: null, renovacionAlineada: false,
  });
  assert.equal(normal.proximo_cargo?.importe, 49);
});

test('cambio con baja con preaviso FUERA de plazo: aún renueva una vez, así que el próximo cobro sí se da', () => {
  const s = simulacionCambioConDiferencia({
    decision: evaluarCambioConDiferencia(entrada()), ajusteActivo: true, fechaFin: '2026-11-30', precioNuevo: 69,
    sinMasCobros: false, bajaEfectivaEn: '2026-12-31', renovacionAlineada: false,
  });
  assert.deepEqual(s.proximo_cargo, { fecha: '2026-12-01', importe: 69 });
  assert.ok(s.motivos.some(m => m.codigo === 'BAJA_PROGRAMADA_SE_MANTIENE' && m.datos?.bajaEfectivaEn === '2026-12-31'));
});
