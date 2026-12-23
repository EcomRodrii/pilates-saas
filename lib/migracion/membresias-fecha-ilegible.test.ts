// Un bono caducado con la fecha de fin mal escrita («31/11/2026») volvía a entrar ACTIVO y con todas
// sus sesiones: la fecha ilegible se leía como celda vacía y el servidor rellenaba el hueco.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { motivoFechaIlegible, parsearFecha, validarFilasMembresia, type CampoMembresia } from '../csv.ts';
import { cicloDeMembresiaImportada } from './membresias-ciclo.ts';

const MAPEO: Record<CampoMembresia, number> = { email: 0, plan: 1, sesiones: 2, fecha_inicio: 3, fecha_fin: 4, estado: 5 };
const HOY = '2026-12-23';
const PLANES = [
  { tipo: 'BONO' as const, sesiones: 10, validezDias: 60 },
  { tipo: 'MENSUAL' as const, sesiones: null, validezDias: null },
  { tipo: 'PUNTUAL' as const, sesiones: 1, validezDias: 30 },
];
const ILEGIBLES = ['31/11/2026', '31/02/2026', '2026-02-31', '00/11/2026', '30-novi-26', '46356', 'mañana'];

const revisar = (inicio: string, fin: string, estado = '') =>
  validarFilasMembresia([['ana@example.com', 'Bono 10', '', inicio, fin, estado]], MAPEO)[0];

test('un bono caducado con su fecha bien escrita entra caducado y sin saldo', () => {
  const f = revisar('20/11/2026', '30/11/2026');
  assert.equal(f.estado, 'ok');
  const c = cicloDeMembresiaImportada({
    plan: PLANES[0], fechaInicio: f.datos.fechaInicio!, fechaFinArchivo: f.datos.fechaFin ?? null, estadoArchivo: null, saldoArchivo: null, hoy: HOY,
  });
  assert.deepEqual([c.estado, c.sesionesRestantes], ['EXPIRADA', null]);
});

test('⚠️ una fecha ilegible no llega nunca a calcular el ciclo: la fila no se importa', () => {
  for (const mala of ILEGIBLES) {
    for (const [inicio, fin, cual] of [['20/11/2026', mala, 'fin'], [mala, '', 'inicio'], [mala, '30/11/2026', 'inicio']]) {
      const f = revisar(inicio, fin);
      assert.equal(f.estado, 'error', `${cual} «${mala}»`);
      assert.ok(f.motivo?.includes(`fecha de ${cual}`) && f.motivo.includes(`«${mala}»`), f.motivo);
    }
  }
});

test('da igual el estado que traiga el archivo: tampoco entra como cancelada o pausada', () => {
  for (const estado of ['ACTIVA', 'CANCELADA', 'PAUSADA', 'EXPIRADA']) assert.equal(revisar('20/11/2026', '31/11/2026', estado).estado, 'error', estado);
});

test('una celda vacía o de relleno sigue entrando como hasta ahora', () => {
  for (const nada of ['', ' ', '-', 'N/A', '0000-00-00', '00/01/1900']) {
    const f = revisar('20/11/2026', nada);
    assert.equal(f.estado, 'ok', `«${nada}»`);
    assert.equal(f.datos.fechaFin, null);
  }
});

test('las fechas americanas de Momence y Mindbody no se toman por ilegibles', () => {
  const filas = validarFilasMembresia([
    ['ana@example.com', 'Bono 10', '', '11/20/2026', '11/30/2026', ''],
    ['bea@example.com', 'Bono 10', '', '11/20/2026', '11/31/2026', ''], // no existe tampoco en ese orden
  ], MAPEO);
  assert.deepEqual(filas.map((f) => f.estado), ['ok', 'error']);
  assert.equal(filas[0].datos.fechaFin, '2026-11-30');
});

test('por qué se rechaza: rellenar el hueco lo dejaba vigente', () => {
  assert.equal(parsearFecha('31/11/2026'), null);
  for (const plan of PLANES.slice(0, 2)) {
    const c = cicloDeMembresiaImportada({ plan, fechaInicio: '2026-11-20', fechaFinArchivo: parsearFecha('31/11/2026'), estadoArchivo: null, saldoArchivo: null, hoy: HOY });
    assert.equal(c.estado, 'ACTIVA', plan.tipo);
  }
});

test('lo que recibe el servidor: fechas ya en ISO, nulas o ausentes', () => {
  assert.equal(motivoFechaIlegible('2026-11-20', '2026-11-30'), null);
  assert.equal(motivoFechaIlegible(null, undefined), null);
  assert.match(motivoFechaIlegible('2026-11-20', '2026-11-31') ?? '', /fecha de fin «2026-11-31»/);
  assert.match(motivoFechaIlegible('2026-13-01', null) ?? '', /fecha de inicio «2026-13-01»/);
});

test('⚠️ el servidor lo rechaza por su cuenta, antes de rellenar nada ni de mirar repetidas', () => {
  const s = readFileSync(new URL('../../app/api/suscripciones/import/route.ts', import.meta.url), 'utf8');
  const rechazo = s.indexOf('motivoFechaIlegible(f.fechaInicio, f.fechaFin)');
  assert.ok(rechazo > 0, 'falta la comprobación en el servidor');
  for (const despues of ['?? hoy', 'duplicadas++', 'cicloDeMembresiaImportada({', "from('suscripciones').insert("]) {
    assert.ok(rechazo < s.indexOf(despues), despues);
  }
});
