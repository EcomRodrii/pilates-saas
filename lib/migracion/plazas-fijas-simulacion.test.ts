import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simularMigracionGrupos, type EstadoTentare, type GrupoMomence } from './plazas-fijas-simulacion.ts';

// Datos ficticios. Lunes de marzo de 2027 (5): 1, 8, 15, 22 y 29.
const LUNES = ['2027-03-01', '2027-03-08', '2027-03-15', '2027-03-22', '2027-03-29'];
const estado = (p: Partial<EstadoTentare> = {}): EstadoTentare => ({
  clientesPorEmail: { 'ana@ejemplo.test': 'soc-ana', 'bea@ejemplo.test': 'soc-bea', 'cris@ejemplo.test': 'soc-cris' },
  salas: { reformer: 'sala-r' },
  tarifas: { 'cuota 4 al mes': { id: 'p4', tipo: 'MENSUAL', limiteMensual: 4, respetaLimiteMensual: true, repartoPorActividad: false },
    'cuota semanal': { id: 'ps', tipo: 'MENSUAL', limiteMensual: null, respetaLimiteMensual: false, repartoPorActividad: false },
    'bono 10': { id: 'pb', tipo: 'BONO', limiteMensual: null, respetaLimiteMensual: false, repartoPorActividad: false } },
  cuotas: { 'soc-ana': { tarifaId: 'p4', sesionesRestantes: 4, fechaFin: '2027-03-31' }, 'soc-bea': { tarifaId: 'ps', sesionesRestantes: null, fechaFin: '2027-03-31' }, 'soc-cris': { tarifaId: 'ps', sesionesRestantes: null, fechaFin: '2027-03-31' } },
  sesiones: LUNES.map((f) => ({ id: `s-${f}`, salaId: 'sala-r', fecha: f, hora: '10:00', cancelada: false, diaCerrado: false, plazasLibres: 3, tipoClaseId: 'reformer' })),
  plazasExistentes: [], reservasExistentes: [], topePorTipo: { reformer: null }, ...p,
});
const grupo = (miembros: GrupoMomence['miembros'], over: Partial<GrupoMomence> = {}): GrupoMomence => ({
  id: 'g1', nombre: 'Reformer lunes 10:00', diaSemana: 1, hora: '10:00', sala: 'Reformer', miembros, ...over,
});
const ana = { clienteId: 'm-ana', email: 'ANA@ejemplo.test', tarifa: 'Cuota 4 al mes', saldoSesiones: 4, renovacion: '2027-03-31', fechasReservadas: LUNES.slice(0, 4) };

test('la simulación no escribe ni cobra, y lo declara en el informe', () => {
  const r = simularMigracionGrupos([grupo([ana])], estado());
  assert.equal(r.escrituras, 0);
  assert.equal(r.cobros, 0);
});

test('4 al mes con cinco lunes: Tentare reservaría cuatro y el quinto queda sin plaza; coincide con Momence', () => {
  const [fila] = simularMigracionGrupos([grupo([ana])], estado()).grupos[0].filas;
  assert.equal(fila.plaza, 'CREAR');
  assert.deepEqual(fila.fechas.map((f) => f.tentare), ['RESERVARIA', 'RESERVARIA', 'RESERVARIA', 'RESERVARIA', 'SIN_PLAZA']);
  assert.deepEqual(fila.revision, []);
});

test('repetirla es idempotente: mismos datos, mismo informe, y una plaza que ya existe no se vuelve a crear', () => {
  const g = [grupo([ana])];
  assert.deepEqual(simularMigracionGrupos(g, estado()), simularMigracionGrupos(g, estado()));
  const yaCreada = estado({
    plazasExistentes: [{ socioId: 'soc-ana', salaId: 'sala-r', diaSemana: 1, hora: '10:00:00' }],
    reservasExistentes: LUNES.slice(0, 4).map((f) => ({ socioId: 'soc-ana', sesionId: `s-${f}` })),
  });
  const [fila] = simularMigracionGrupos(g, yaCreada).grupos[0].filas;
  assert.equal(fila.plaza, 'YA_EXISTE');
  assert.deepEqual(fila.fechas.map((f) => f.tentare), ['YA_RESERVADA', 'YA_RESERVADA', 'YA_RESERVADA', 'YA_RESERVADA', 'SIN_PLAZA']);
  assert.equal(simularMigracionGrupos(g, yaCreada).resumen.plazasACrear, 0);
});

test('lo que no se puede verificar va a revisión manual y no se inventa', () => {
  const sinDatos = { ...ana, saldoSesiones: null, renovacion: null };
  const [fila] = simularMigracionGrupos([grupo([sinDatos])], estado()).grupos[0].filas;
  assert.ok(fila.revision.includes('SALDO_NO_VERIFICABLE'));
  assert.ok(fila.revision.includes('RENOVACION_NO_VERIFICABLE'));
  const distintos = { ...ana, saldoSesiones: 2, renovacion: '2027-04-15' };
  const [f2] = simularMigracionGrupos([grupo([distintos])], estado()).grupos[0].filas;
  assert.ok(f2.revision.includes('SALDO_DISTINTO') && f2.revision.includes('RENOVACION_DISTINTA'));
});

test('sin cliente, sin tarifa equivalente, con bono o sin clase en ese horario: no se crea plaza y se dice por qué', () => {
  const miembros = [
    { ...ana, clienteId: 'm1', email: null },
    { ...ana, clienteId: 'm2', email: 'nadie@ejemplo.test' },
    { ...ana, clienteId: 'm3', email: 'bea@ejemplo.test', tarifa: 'Plan raro' },
    { ...ana, clienteId: 'm4', email: 'cris@ejemplo.test', tarifa: 'Bono 10' },
  ];
  const filas = simularMigracionGrupos([grupo(miembros)], estado()).grupos[0].filas;
  assert.deepEqual(filas.map((f) => f.plaza), ['NO_SE_CREA', 'NO_SE_CREA', 'NO_SE_CREA', 'NO_SE_CREA']);
  assert.ok(filas[0].revision.includes('SIN_EMAIL'));
  assert.ok(filas[1].revision.includes('CLIENTE_NO_EXISTE'));
  assert.ok(filas[2].revision.includes('TARIFA_SIN_EQUIVALENTE'));
  assert.ok(filas[3].revision.includes('TARIFA_NO_COMPATIBLE'));
  const sinClase = simularMigracionGrupos([grupo([ana], { hora: '19:00' })], estado()).grupos[0].filas[0];
  assert.ok(sinClase.revision.includes('SIN_CLASE_EN_TENTARE'));
});

test('el tope explícito del tipo de clase se respeta también en la simulación: la tercera persona no cabe con tope 2', () => {
  const m = (id: string, email: string) => ({ ...ana, clienteId: id, email, tarifa: 'Cuota semanal', saldoSesiones: null, renovacion: null, fechasReservadas: LUNES });
  const r = simularMigracionGrupos([grupo([m('m1', 'ana@ejemplo.test'), m('m2', 'bea@ejemplo.test'), m('m3', 'cris@ejemplo.test')])],
    estado({ topePorTipo: { reformer: 2 } }));
  assert.deepEqual(r.grupos[0].filas.map((f) => f.plaza), ['CREAR', 'CREAR', 'NO_SE_CREA']);
  assert.ok(r.grupos[0].filas[2].revision.includes('SIN_CUPO_FIJO'));
});

test('una fecha que Momence tiene y Tentare no reservaría se marca para revisar', () => {
  const [fila] = simularMigracionGrupos([grupo([{ ...ana, fechasReservadas: LUNES }])], estado()).grupos[0].filas;
  assert.ok(fila.revision.includes('FECHA_DISTINTA'));
});

test('una tarifa con el reparto por actividad no se migra como clase fija (todavía no es compatible)', () => {
  const t = estado();
  t.tarifas['cuota 4 al mes'].repartoPorActividad = true;
  const [fila] = simularMigracionGrupos([grupo([ana])], t).grupos[0].filas;
  assert.equal(fila.plaza, 'NO_SE_CREA');
  assert.ok(fila.revision.includes('TARIFA_REPARTIDA'));
});
