import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  planificarClaseFija, resumenEnUnaLinea, type CuotaDelPlan, type EntradaPlan, type FechaCandidata,
} from './plazas-fijas-previsualizacion.ts';

// Lunes de diciembre de 2026 (cinco: 7, 14, 21, 28 y, en enero, 4) y datos ficticios.
const LUNES_DIC = ['2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28'];
const LUNES_MES_5 = ['2027-03-01', '2027-03-08', '2027-03-15', '2027-03-22', '2027-03-29'];

const fecha = (f: string, p: Partial<FechaCandidata> = {}): FechaCandidata => ({
  sesionId: `s-${f}`, fecha: f, cancelada: false, diaCerrado: false, dentroDePlazo: false, enPausa: false,
  reserva: null, canceladaPorElla: false, conflictoHorario: false, plazasLibres: 3, ...p,
});
const SEMANAL: CuotaDelPlan = { nombre: 'Semanal', limiteMensual: null, respetaLimiteMensual: false };
const CUATRO_AL_MES: CuotaDelPlan = { nombre: '4 al mes', limiteMensual: 4, respetaLimiteMensual: true };
const entrada = (fechas: FechaCandidata[], p: Partial<EntradaPlan> = {}): EntradaPlan => ({
  fechas, cuota: SEMANAL, usadasPorMes: {}, aprobacion: 'INMEDIATA', ...p,
});
const motivos = (e: EntradaPlan) => planificarClaseFija(e).fechas.map((f) => f.motivo);

test('asistencia semanal: una cuota sin máximo cubre los cinco lunes', () => {
  const plan = planificarClaseFija(entrada(LUNES_MES_5.map((f) => fecha(f))));
  assert.deepEqual(plan.resumen, { confirmadas: 5, pendientes: 0, sinPlaza: 0 });
  assert.ok(plan.fechas.every((f) => f.incluidaEnCuota));
  assert.match(plan.avisoCuota ?? '', /todas las semanas/);
});

test('4 al mes (el ajuste de la tarifa): cuatro lunes y el quinto queda fuera sin reservarse ni cobrarse', () => {
  const plan = planificarClaseFija(entrada(LUNES_MES_5.map((f) => fecha(f)), { cuota: CUATRO_AL_MES }));
  assert.deepEqual(plan.fechas.map((f) => f.motivo), ['SE_RESERVA', 'SE_RESERVA', 'SE_RESERVA', 'SE_RESERVA', 'FUERA_DE_CUOTA']);
  assert.equal(plan.fechas[4].estado, 'SIN_PLAZA');
  assert.equal(plan.fechas[4].incluidaEnCuota, false);
  assert.match(plan.fechas[4].texto, /no se reserva ni se cobra/);
  // Nunca se presenta como cubriendo todas las semanas, y dice que el grupo sigue.
  assert.match(plan.avisoCuota ?? '', /4 clases al mes/);
  assert.match(plan.avisoCuota ?? '', /sigue siendo tuyo el mes siguiente/);
});

test('4 al mes: si el primer lunes es festivo, el quinto es una de las cuatro incluidas', () => {
  const fechas = LUNES_MES_5.map((f, i) => fecha(f, i === 0 ? { diaCerrado: true } : {}));
  assert.deepEqual(motivos(entrada(fechas, { cuota: CUATRO_AL_MES })), ['DIA_CERRADO', 'SE_RESERVA', 'SE_RESERVA', 'SE_RESERVA', 'SE_RESERVA']);
});

test('4 al mes: una fecha llena no gasta una clase de la cuota y el quinto lunes entra', () => {
  const fechas = LUNES_MES_5.map((f, i) => fecha(f, i === 0 ? { plazasLibres: 0 } : {}));
  const plan = planificarClaseFija(entrada(fechas, { cuota: CUATRO_AL_MES }));
  assert.deepEqual(plan.fechas.map((f) => f.motivo), ['CLASE_LLENA', 'SE_RESERVA', 'SE_RESERVA', 'SE_RESERVA', 'SE_RESERVA']);
  assert.match(plan.fechas[0].texto, /ni se gasta una clase de tu cuota/);
});

test('4 al mes: lo que ya tiene reservado ese mes cuenta contra el máximo (sin contarlo dos veces)', () => {
  // Tiene 2 clases ya hechas este mes y el primer lunes ya reservado: el primero NO gasta otra vez.
  const fechas = LUNES_MES_5.map((f, i) => fecha(f, i === 0 ? { reserva: 'CONFIRMADA' } : {}));
  const plan = planificarClaseFija(entrada(fechas, { cuota: CUATRO_AL_MES, usadasPorMes: { '2027-03': 3 } }));
  // 3 usadas (incluida la del primer lunes) → solo cabe 1 más.
  assert.deepEqual(plan.fechas.map((f) => f.motivo), ['YA_RESERVADA', 'SE_RESERVA', 'FUERA_DE_CUOTA', 'FUERA_DE_CUOTA', 'FUERA_DE_CUOTA']);
});

test('el máximo se cuenta por mes natural: el mes siguiente vuelve a tener cuatro', () => {
  const fechas = [...LUNES_MES_5, '2027-04-05', '2027-04-12'].map((f) => fecha(f));
  const m = motivos(entrada(fechas, { cuota: CUATRO_AL_MES }));
  assert.deepEqual(m, ['SE_RESERVA', 'SE_RESERVA', 'SE_RESERVA', 'SE_RESERVA', 'FUERA_DE_CUOTA', 'SE_RESERVA', 'SE_RESERVA']);
});

test('una tarifa con máximo mensual SIN el ajuste reserva todas las semanas, y el aviso lo dice sin engañar', () => {
  const sinAjuste: CuotaDelPlan = { nombre: '4 al mes', limiteMensual: 4, respetaLimiteMensual: false };
  const plan = planificarClaseFija(entrada(LUNES_MES_5.map((f) => fecha(f)), { cuota: sinAjuste }));
  assert.equal(plan.resumen.confirmadas, 5);
  assert.match(plan.avisoCuota ?? '', /es de 4 al mes y, en tu estudio, la clase fija se reserva todas las semanas/);
});

test('cada motivo que el motor respeta deja la fecha sin plaza, con su frase', () => {
  const casos: Array<[Partial<FechaCandidata>, string]> = [
    [{ cancelada: true }, 'CLASE_CANCELADA'],
    [{ diaCerrado: true }, 'DIA_CERRADO'],
    [{ enPausa: true }, 'EN_PAUSA'],
    [{ dentroDePlazo: true }, 'DENTRO_DE_PLAZO'],
    [{ canceladaPorElla: true }, 'CANCELADA_POR_ELLA'],
    [{ conflictoHorario: true }, 'CONFLICTO_HORARIO'],
    [{ plazasLibres: 0 }, 'CLASE_LLENA'],
  ];
  for (const [p, motivo] of casos) {
    const [f] = planificarClaseFija(entrada([fecha(LUNES_DIC[0], p)])).fechas;
    assert.equal(f.motivo, motivo);
    assert.equal(f.estado, 'SIN_PLAZA');
    assert.equal(f.incluidaEnCuota, false);
    assert.ok(f.texto.length > 10);
  }
});

test('cancelar una fecha no da de baja del grupo: las demás siguen reservándose', () => {
  const fechas = LUNES_DIC.map((f, i) => fecha(f, i === 1 ? { canceladaPorElla: true } : {}));
  assert.deepEqual(motivos(entrada(fechas)), ['SE_RESERVA', 'CANCELADA_POR_ELLA', 'SE_RESERVA', 'SE_RESERVA']);
});

test('si el estudio aprueba a mano, ninguna fecha se reserva: queda pendiente, nunca confirmada', () => {
  const plan = planificarClaseFija(entrada(LUNES_DIC.map((f) => fecha(f)), { aprobacion: 'ESTUDIO' }));
  assert.deepEqual(plan.resumen, { confirmadas: 0, pendientes: 4, sinPlaza: 0 });
  assert.ok(plan.fechas.every((f) => f.motivo === 'ESPERA_APROBACION'));
});

test('lo ya reservado y lo pendiente de aprobar se distinguen de «sin plaza»', () => {
  const plan = planificarClaseFija(entrada([
    fecha(LUNES_DIC[0], { reserva: 'CONFIRMADA' }),
    fecha(LUNES_DIC[1], { reserva: 'PENDIENTE_APROBACION' }),
    fecha(LUNES_DIC[2], { reserva: 'LISTA_ESPERA' }),
    fecha(LUNES_DIC[3], { plazasLibres: 0 }),
  ]));
  assert.deepEqual(plan.fechas.map((f) => f.estado), ['CONFIRMADA', 'PENDIENTE', 'PENDIENTE', 'SIN_PLAZA']);
  assert.equal(resumenEnUnaLinea(plan.resumen), '1 confirmada · 2 pendientes · 1 sin plaza');
});

test('sin cuota que cubra la clase no hay clase fija: todo sin plaza y se dice por qué', () => {
  const plan = planificarClaseFija(entrada(LUNES_DIC.map((f) => fecha(f)), { cuota: null }));
  assert.ok(plan.fechas.every((f) => f.motivo === 'SIN_CUOTA' && f.estado === 'SIN_PLAZA'));
  assert.match(plan.avisoCuota ?? '', /Necesitas una cuota/);
});

test('el plan nunca promete un cobro: ninguna fecha queda «pendiente de pago»', () => {
  const plan = planificarClaseFija(entrada(LUNES_MES_5.map((f) => fecha(f)), { cuota: CUATRO_AL_MES }));
  for (const f of plan.fechas) assert.doesNotMatch(f.texto, /pendiente de (pago|cobro)/i);
  assert.equal(plan.fechas.filter((f) => f.estado === 'SIN_PLAZA' && f.incluidaEnCuota).length, 0);
});

test('las fechas salen ordenadas aunque lleguen desordenadas', () => {
  const plan = planificarClaseFija(entrada([fecha(LUNES_DIC[2]), fecha(LUNES_DIC[0]), fecha(LUNES_DIC[1])]));
  assert.deepEqual(plan.fechas.map((f) => f.fecha), [LUNES_DIC[0], LUNES_DIC[1], LUNES_DIC[2]]);
});

import { sesionesDeLaFranja } from './plazas-fijas-previsualizacion.ts';

test('cinco viernes de Reformer con cuota de cuatro, y Yoga otro día a la misma hora y sala: Yoga no cuenta y el quinto viernes no se presenta como cubierto', () => {
  const VIERNES = ['2027-01-01', '2027-01-08', '2027-01-15', '2027-01-22', '2027-01-29']; // viernes
  const MARTES_YOGA = ['2027-01-05', '2027-01-12', '2027-01-19', '2027-01-26'];
  const ses = [
    ...VIERNES.map((f) => ({ sesionId: `r-${f}`, salaId: 'sala-1', tipoClaseId: 'reformer', fecha: f, hora: '10:00' })),
    ...MARTES_YOGA.map((f) => ({ sesionId: `y-${f}`, salaId: 'sala-1', tipoClaseId: 'yoga', fecha: f, hora: '10:00' })),
    // Yoga el MISMO viernes a otra hora no es de la franja tampoco.
    { sesionId: 'y-v', salaId: 'sala-1', tipoClaseId: 'yoga', fecha: '2027-01-08', hora: '11:00' },
  ];
  const franja = sesionesDeLaFranja(ses, { salaId: 'sala-1', diaSemana: 5, hora: '10:00', tipoClaseId: 'reformer' });
  assert.deepEqual(franja.map((s) => s.sesionId), VIERNES.map((f) => `r-${f}`));

  const plan = planificarClaseFija(entrada(franja.map((s) => fecha(s.fecha, { sesionId: s.sesionId })), { cuota: CUATRO_AL_MES }));
  assert.deepEqual(plan.fechas.map((f) => f.motivo), ['SE_RESERVA', 'SE_RESERVA', 'SE_RESERVA', 'SE_RESERVA', 'FUERA_DE_CUOTA']);
  assert.equal(plan.fechas[4].incluidaEnCuota, false);
  assert.equal(plan.resumen.confirmadas, 4);
  assert.ok(plan.fechas.every((f) => !f.sesionId.startsWith('y-')));
});

test('sin tipo acotado la franja es sala + día + hora, y el día y la hora siguen mandando', () => {
  const ses = [
    { salaId: 's', tipoClaseId: 'a', fecha: '2027-01-01', hora: '10:00' },
    { salaId: 's', tipoClaseId: 'b', fecha: '2027-01-05', hora: '10:00' },
    { salaId: 'otra', tipoClaseId: 'a', fecha: '2027-01-08', hora: '10:00' },
  ];
  assert.equal(sesionesDeLaFranja(ses, { salaId: 's', diaSemana: 5, hora: '10:00', tipoClaseId: null }).length, 1);
});

test('cuota repartida: cada periodo gasta su bolsa y lo que no cabe queda pendiente de saldo', () => {
  const bolsa = (periodo: string) => ({ saldo: { periodo, libres: 2 } });
  const e = entrada(
    [...LUNES_DIC.map((f) => fecha(f, bolsa('dic'))), fecha('2027-01-04', bolsa('ene'))],
    { cuota: { nombre: 'Mixta', limiteMensual: null, respetaLimiteMensual: false, reparto: true } },
  );
  assert.deepEqual(motivos(e), ['SE_RESERVA', 'SE_RESERVA', 'SIN_SALDO', 'SIN_SALDO', 'SE_RESERVA']);
  assert.equal(planificarClaseFija(e).resumen.pendientes, 2);
});
