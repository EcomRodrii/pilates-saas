import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PlanTarifa, Recibo, Suscripcion } from '../types.ts';
import {
  cuentasPorFiltro, diaSiguiente, esCuotaMixta, estadoDe, filasContratadas, filtrarContratadas, proximoCobroDe,
  recibosDeMembresia, saldoDe,
} from './contratadas.ts';

const HOY = '2026-12-20';

const plan = (id: string, extra: Partial<PlanTarifa> = {}): PlanTarifa => ({
  id, studioId: 'st', nombre: id, descripcion: null, precio: 60, tipo: 'MENSUAL', sesiones: null, activo: true, ...extra,
});
const sus = (id: string, extra: Partial<Suscripcion> = {}): Suscripcion => ({
  id, studioId: 'st', socioId: 'ana', planId: 'cuota', estado: 'ACTIVA', fechaInicio: '2026-12-01', fechaFin: '2026-12-31',
  sesionesRestantes: null, stripeSubscriptionId: null, ...extra,
});
const recibo = (id: string, extra: Partial<Recibo> = {}): Recibo => ({
  id, studioId: 'st', socioId: 'ana', suscripcionId: 's1', concepto: 'Cuota', importe: 60, estado: 'COBRADO',
  fechaVencimiento: '2026-12-01', fechaCobro: '2026-12-01', fechaDevolucion: null, intentosReintento: 0, ...extra,
});

const CUOTA = plan('cuota');
const BONO = plan('bono10', { tipo: 'BONO', precio: 120, sesiones: 10 });
const SUELTA = plan('suelta', { tipo: 'PUNTUAL', precio: 18, sesiones: 1 });

test('diaSiguiente: cambia de mes y de año sin pasar por la zona del navegador', () => {
  assert.equal(diaSiguiente('2026-12-31'), '2027-01-01');
  assert.equal(diaSiguiente('2026-02-28'), '2026-03-01');
  assert.equal(diaSiguiente('2026-12-20T23:30:00Z'), '2026-12-21');
});

test('cuota mixta: reparto en dos grupos o tope por actividad; un bono nunca lo es', () => {
  assert.equal(esCuotaMixta(plan('a', { repartoSesiones: [{ id: 'g1', sesiones: 4, tipos: ['ref'] }, { id: 'g2', sesiones: 4, tipos: ['mat'] }] })), true);
  assert.equal(esCuotaMixta(plan('b', { repartoSesiones: [{ id: 'g1', sesiones: 8, tipos: ['ref', 'mat'] }] })), false);
  assert.equal(esCuotaMixta(plan('c', { limitePorTipo: { gyro: 1, maq: null } })), true);
  assert.equal(esCuotaMixta(plan('d', { limitePorTipo: { maq: null } })), false);
  assert.equal(esCuotaMixta({ ...BONO, limitePorTipo: { gyro: 1 } }), false);
  assert.equal(esCuotaMixta(null), false);
});

test('saldo: bono con lo que queda, cuota con lo que permite', () => {
  assert.equal(saldoDe({ sesionesRestantes: 4 }, BONO), 'Quedan 4 de 10 sesiones');
  assert.equal(saldoDe({ sesionesRestantes: 0 }, BONO), 'Sin sesiones');
  // Un saldo mayor que el bono (sesiones regaladas) no da «Quedan 12 de 10».
  assert.equal(saldoDe({ sesionesRestantes: 12 }, BONO), 'Quedan 12 de 12 sesiones');
  assert.equal(saldoDe({ sesionesRestantes: 1 }, SUELTA), 'Quedan 1 de 1 sesión');
  assert.equal(saldoDe({ sesionesRestantes: null }, CUOTA), 'Clases sin límite');
  assert.equal(saldoDe({ sesionesRestantes: null }, { ...CUOTA, limiteSemanal: 2 }), 'Hasta 2 clases por semana');
  assert.equal(saldoDe({ sesionesRestantes: null }, { ...CUOTA, limiteMensual: 8, limiteSemanal: 2 }), 'Hasta 8 clases al mes');
  assert.equal(saldoDe({ sesionesRestantes: null }, { ...CUOTA, repartoSesiones: [{ id: 'a', sesiones: 4, tipos: [] }, { id: 'b', sesiones: 4, tipos: [] }] }), '8 sesiones al mes');
  assert.equal(saldoDe({ sesionesRestantes: 3 }, null), '—');
});

test('próximo cobro: la renovación es el día siguiente al último cubierto, al precio de la tarifa', () => {
  assert.deepEqual(proximoCobroDe(sus('s'), CUOTA), { fecha: '2027-01-01', importe: 60, texto: 'Renovación' });
  assert.deepEqual(proximoCobroDe(sus('s', { stripeSubscriptionId: 'sub_1' }), CUOTA), { fecha: '2027-01-01', importe: null, texto: 'Lo cobra Stripe' });
});

test('próximo cobro: sin cobro siguiente en cortesía, bono, baja programada, pausa o baja', () => {
  assert.equal(proximoCobroDe(sus('s', { esCortesia: true }), CUOTA).texto, 'Sin cobro (cortesía)');
  assert.equal(proximoCobroDe(sus('s', { planId: 'bono10' }), BONO).texto, 'Pago único');
  assert.equal(proximoCobroDe(sus('s', { bajaAlVencer: true }), CUOTA).texto, 'Sin más cobros');
  assert.equal(proximoCobroDe(sus('s', { estado: 'PAUSADA' }), CUOTA).texto, 'En pausa');
  assert.equal(proximoCobroDe(sus('s', { estado: 'CANCELADA' }), CUOTA).fecha, null);
  assert.equal(proximoCobroDe(sus('s', { fechaFin: null }), CUOTA).texto, 'Sin fecha de renovación');
  for (const t of ['Sin cobro (cortesía)', 'Pago único', 'Sin más cobros', 'En pausa']) {
    const s = t === 'Pago único' ? sus('s') : sus('s', { esCortesia: t.includes('cortesía'), bajaAlVencer: t === 'Sin más cobros', estado: t === 'En pausa' ? 'PAUSADA' : 'ACTIVA' });
    assert.equal(proximoCobroDe(s, t === 'Pago único' ? BONO : CUOTA).importe, null, t);
  }
});

test('estado: lo que se debe manda sobre todo lo demás mientras esté en vigor', () => {
  assert.equal(estadoDe(sus('s'), CUOTA, 60, HOY), 'PAGO_PENDIENTE');
  assert.equal(estadoDe(sus('s', { estado: 'PAUSADA' }), CUOTA, 60, HOY), 'PAGO_PENDIENTE');
  assert.equal(estadoDe(sus('s', { estado: 'PAUSADA' }), CUOTA, 0, HOY), 'PAUSADA');
  // Una baja ya hecha no se pinta como «pago pendiente»: la deuda se ve en su detalle y en Cobros.
  assert.equal(estadoDe(sus('s', { estado: 'CANCELADA' }), CUOTA, 60, HOY), 'CANCELADA');
  assert.equal(estadoDe(sus('s', { estado: 'EXPIRADA' }), CUOTA, 0, HOY), 'CADUCADA');
});

test('estado: caducada, agotada, baja programada y activa', () => {
  assert.equal(estadoDe(sus('s', { fechaFin: '2026-12-19' }), CUOTA, 0, HOY), 'VENCIDA');
  // Hoy es el último día cubierto: sigue activa.
  assert.equal(estadoDe(sus('s', { fechaFin: HOY }), CUOTA, 0, HOY), 'ACTIVA');
  assert.equal(estadoDe(sus('s', { planId: 'bono10', sesionesRestantes: 0, fechaFin: null }), BONO, 0, HOY), 'AGOTADA');
  assert.equal(estadoDe(sus('s', { bajaAlVencer: true }), CUOTA, 0, HOY), 'BAJA_PROGRAMADA');
  assert.equal(estadoDe(sus('s'), CUOTA, 0, HOY), 'ACTIVA');
});

test('filas: deuda por membresía con el mismo criterio que Cobros (por cobrar + impagado, sin «en el banco»)', () => {
  const filas = filasContratadas({
    hoy: HOY,
    planes: [CUOTA, BONO],
    socios: [{ id: 'ana', nombre: 'Ana', apellidos: 'Ruiz', email: 'ana@ejemplo.test' }],
    suscripciones: [sus('s1'), sus('s2', { planId: 'bono10', sesionesRestantes: 3, fechaFin: null })],
    recibos: [
      recibo('r1', { estado: 'PENDIENTE', importe: 60.1 }),
      recibo('r2', { estado: 'FALLIDO', importe: 0.2 }),
      recibo('r3', { estado: 'EN_CURSO', importe: 60 }),
      recibo('r4', { estado: 'ANULADO', importe: 60 }),
      recibo('r5', { suscripcionId: 's2', estado: 'COBRADO', importe: 120 }),
    ],
  });
  const s1 = filas.find(f => f.id === 's1')!;
  assert.equal(s1.deuda, 60.3);
  assert.equal(s1.estado, 'PAGO_PENDIENTE');
  assert.equal(s1.cliente, 'Ana Ruiz');
  const s2 = filas.find(f => f.id === 's2')!;
  assert.equal(s2.deuda, 0);
  assert.equal(s2.estado, 'ACTIVA');
  assert.equal(s2.saldo, 'Quedan 3 de 10 sesiones');
  // Lo que pide atención va primero.
  assert.deepEqual(filas.map(f => f.id), ['s1', 's2']);
});

test('filas: una suscripción sin ficha cargada no se pinta; una tarifa borrada se dice', () => {
  const filas = filasContratadas({
    hoy: HOY, planes: [], recibos: [],
    socios: [{ id: 'ana', nombre: 'Ana', apellidos: '', email: '' }],
    suscripciones: [sus('s1'), sus('s2', { socioId: 'borrada' })],
  });
  assert.equal(filas.length, 1);
  assert.equal(filas[0].plan, 'Tarifa eliminada');
  assert.equal(filas[0].cliente, 'Ana');
});

test('filtros: cada membresía cae donde se espera y la búsqueda ignora tildes', () => {
  const filas = filasContratadas({
    hoy: HOY,
    planes: [CUOTA, BONO],
    socios: [
      { id: 'ana', nombre: 'María', apellidos: 'López', email: 'm@x.test' },
      { id: 'eva', nombre: 'Eva', apellidos: 'Sanz', email: 'e@x.test' },
    ],
    suscripciones: [
      sus('activa'),
      sus('debe', { socioId: 'eva' }),
      sus('pausada-debe', { socioId: 'eva', estado: 'PAUSADA' }),
      sus('pausada', { estado: 'PAUSADA' }),
      sus('baja', { estado: 'CANCELADA' }),
      sus('agotado', { planId: 'bono10', sesionesRestantes: 0, fechaFin: null }),
    ],
    recibos: [recibo('r1', { suscripcionId: 'debe', estado: 'PENDIENTE' }), recibo('r2', { suscripcionId: 'pausada-debe', estado: 'FALLIDO' })],
  });
  const ids = (f: Parameters<typeof filtrarContratadas>[1]) => filtrarContratadas(filas, f).map(x => x.id).sort();
  const base = { tipo: 'TODOS' as const, texto: '' };
  assert.deepEqual(ids({ ...base, filtro: 'vigentes' }), ['activa', 'agotado', 'debe']);
  assert.deepEqual(ids({ ...base, filtro: 'atencion' }), ['agotado', 'debe', 'pausada-debe']);
  assert.deepEqual(ids({ ...base, filtro: 'pausadas' }), ['pausada', 'pausada-debe']);
  assert.deepEqual(ids({ ...base, filtro: 'bajas' }), ['baja']);
  assert.equal(ids({ ...base, filtro: 'todas' }).length, 6);
  assert.deepEqual(ids({ ...base, filtro: 'todas', texto: 'maria lopez' }).length, 4);
  assert.deepEqual(ids({ filtro: 'todas', tipo: 'BONO', texto: '' }), ['agotado']);
  assert.deepEqual(ids({ filtro: 'todas', tipo: 'TODOS', planId: 'bono10', texto: '' }), ['agotado']);
  assert.deepEqual(cuentasPorFiltro(filas), { vigentes: 3, atencion: 3, pausadas: 2, bajas: 1, todas: 6 });
});

test('recibos de una membresía: los suyos, del más reciente al más antiguo, sin anulados', () => {
  const rs = recibosDeMembresia([
    recibo('a', { fechaVencimiento: '2026-10-01' }),
    recibo('b', { fechaVencimiento: '2026-12-01' }),
    recibo('c', { fechaVencimiento: '2026-11-01', estado: 'ANULADO' }),
    recibo('d', { suscripcionId: 'otra', fechaVencimiento: '2026-12-05' }),
  ], 's1');
  assert.deepEqual(rs.map(r => r.id), ['b', 'a']);
});
