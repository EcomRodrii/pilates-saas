import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_DIAS_REPETICION, avisoHorario, cierreDeFecha, fechaCorta, fechasDeRepeticion, finConDuracion, finEscritoAMano, fraseAlLlenarse,
  instantesDe, minutosEntre, motivoSalto, planDeFechas, planesQueLaIncluyen, textoDuracion, tituloSaltos,
  PLAZOS_REPETICION, hastaConPlazo, plazoDe, vistaPreviaFechas, finAlMoverInicio,
  detalleDeTipo, filtrarTipos, problemaTipoNuevo, textoFalloAlCrear,
  fechasPorNumero, hastaSinFin, semanaDelMes, textoMensual,
} from './nueva-clase.ts';
import type { SlotSesion } from '../calendar-logic.ts';
import type { DiaHorario, Studio } from '../types.ts';
import type { TipoConReglas } from '../configuracion/reglas-reserva.ts';

// ── Fin automático ──────────────────────────────────────────────────────────

test('el fin sale de la duración del tipo de clase', () => {
  assert.equal(finConDuracion('09:00', 45), '09:45');
  assert.equal(finConDuracion('18:30', 55), '19:25');
  assert.equal(finConDuracion('09:15', 120), '11:15');
});

test('el fin no pasa al día siguiente: se queda en 23:59, como antes', () => {
  assert.equal(finConDuracion('23:30', 45), '23:59');
});

test('sin hora de inicio válida o sin duración no hay fin que proponer', () => {
  assert.equal(finConDuracion('', 45), null);
  assert.equal(finConDuracion('9:00', 45), null);
  assert.equal(finConDuracion('09:00', 0), null);
  assert.equal(finConDuracion('09:00', null), null);
});

test('la duración entre dos horas, y nada si el fin no va después', () => {
  assert.equal(minutosEntre('09:00', '09:45'), 45);
  assert.equal(minutosEntre('09:00', '09:00'), null);
  assert.equal(minutosEntre('10:00', '09:00'), null);
  assert.equal(minutosEntre('', '09:00'), null);
});

test('la duración, dicha como la lee una persona', () => {
  assert.equal(textoDuracion(45), '45 min');
  assert.equal(textoDuracion(60), '1 h');
  assert.equal(textoDuracion(75), '1 h 15 min');
});

// ── Repetición → fechas ─────────────────────────────────────────────────────

test('martes y jueves de dos semanas: cuatro fechas, en orden', () => {
  // 2026-10-06 es martes.
  assert.deepEqual(fechasDeRepeticion('2026-10-06', '2026-10-15', [2, 4]),
    ['2026-10-06', '2026-10-08', '2026-10-13', '2026-10-15']);
});

test('la primera fecha solo cuenta si su día está marcado', () => {
  // Martes 6, pero solo jueves: la primera clase es el 8.
  assert.deepEqual(fechasDeRepeticion('2026-10-06', '2026-10-15', [4]), ['2026-10-08', '2026-10-15']);
});

test('el domingo es el 0, como extract(dow)', () => {
  assert.deepEqual(fechasDeRepeticion('2026-10-04', '2026-10-11', [0]), ['2026-10-04', '2026-10-11']);
});

test('cruzar el cambio de hora no descoloca ningún día', () => {
  // El 25-oct-2026 España pasa a horario de invierno.
  assert.deepEqual(fechasDeRepeticion('2026-10-19', '2026-11-02', [1]), ['2026-10-19', '2026-10-26', '2026-11-02']);
});

test('rango al revés, sin días o de más de un año: ninguna fecha', () => {
  assert.deepEqual(fechasDeRepeticion('2026-10-15', '2026-10-06', [2]), []);
  assert.deepEqual(fechasDeRepeticion('2026-10-06', '2026-10-15', []), []);
  assert.deepEqual(fechasDeRepeticion('2026-10-06', '2027-10-06', [2]), []);
  assert.equal(fechasDeRepeticion('2026-10-06', '2027-10-05', [2]).length, 53);
  assert.equal(MAX_DIAS_REPETICION, 364);
});

test('la fecha corta, sin depender del reloj', () => {
  assert.equal(fechaCorta('2026-11-06'), 'vie 6 nov');
  assert.equal(fechaCorta('2026-09-01'), 'mar 1 sept');
});

// ── Solapes en TODAS las fechas ─────────────────────────────────────────────

type Slot = SlotSesion & { id: string; tipo: string };
const sesion = (id: string, fecha: string, desde: string, hasta: string, sala: string, instructora: string, tipo = 'Mat', cancelada = false): Slot => ({
  id, tipo, salaId: sala, instructorId: instructora, cancelada, ...instantesDe(fecha, desde, hasta),
});

const base = { horaInicio: '09:00', horaFin: '09:45', salaId: 'sala-1', instructorId: 'ins-1' };

test('un solape en una semana POSTERIOR se ve y solo se salta esa fecha', () => {
  const fechas = fechasDeRepeticion('2026-10-06', '2026-10-27', [2]);
  const existentes = [sesion('x', '2026-10-20', '09:30', '10:30', 'sala-1', 'otra', 'Reformer Avanzado')];
  const plan = planDeFechas({ ...base, fechas, existentes });
  assert.deepEqual(plan.crear.map(f => f.fecha), ['2026-10-06', '2026-10-13', '2026-10-27']);
  assert.deepEqual(plan.saltadas.map(f => f.fecha), ['2026-10-20']);
  assert.equal(plan.saltadas[0].sala[0].id, 'x');
});

test('el instructor ocupado en otra sala también salta la fecha', () => {
  const existentes = [sesion('y', '2026-10-13', '08:30', '09:30', 'sala-2', 'ins-1')];
  const plan = planDeFechas({ ...base, fechas: ['2026-10-06', '2026-10-13'], existentes });
  assert.deepEqual(plan.saltadas.map(f => f.fecha), ['2026-10-13']);
  assert.equal(plan.saltadas[0].instructor[0].id, 'y');
  assert.equal(plan.saltadas[0].sala.length, 0);
});

test('una clase cancelada o que solo se toca en el borde no choca', () => {
  const existentes = [
    sesion('c', '2026-10-06', '09:00', '10:00', 'sala-1', 'otra', 'Mat', true),
    sesion('b', '2026-10-06', '09:45', '10:30', 'sala-1', 'otra'),
  ];
  const plan = planDeFechas({ ...base, fechas: ['2026-10-06'], existentes });
  assert.equal(plan.crear.length, 1);
  assert.equal(plan.saltadas.length, 0);
});

test('si todas chocan, no queda nada que crear', () => {
  const existentes = [sesion('x', '2026-10-06', '09:00', '10:00', 'sala-1', 'otra')];
  const plan = planDeFechas({ ...base, fechas: ['2026-10-06'], existentes });
  assert.equal(plan.crear.length, 0);
  assert.equal(plan.saltadas.length, 1);
});

test('el cierre del centro solo salta fechas cuando se pide (la clase que se repite)', () => {
  const cierres = [{ id: 'c1', desde: '2026-12-24', hasta: '2026-12-26', motivo: 'Navidad' }];
  const fechas = ['2026-12-22', '2026-12-24'];
  assert.equal(planDeFechas({ ...base, fechas, existentes: [], cierres }).saltadas.length, 0);
  const plan = planDeFechas({ ...base, fechas, existentes: [], cierres, saltarCierres: true });
  assert.deepEqual(plan.saltadas.map(s => s.fecha), ['2026-12-24']);
  assert.equal(plan.saltadas[0].cierre?.motivo, 'Navidad');
});

test('con la hora al revés no se inventa ningún plan', () => {
  const plan = planDeFechas({ ...base, horaFin: '08:00', fechas: ['2026-10-06'], existentes: [] });
  assert.deepEqual(plan, { crear: [], saltadas: [] });
});

test('cada fecha saltada dice cuándo y por qué, con la clase que ocupa el hueco', () => {
  const existentes = [
    sesion('x', '2026-11-05', '09:00', '10:00', 'sala-1', 'otra', 'Reformer Avanzado'),
    sesion('y', '2026-11-24', '09:00', '09:55', 'sala-2', 'ins-1', 'Pilates Mat'),
  ];
  const plan = planDeFechas({ ...base, fechas: ['2026-11-05', '2026-11-24'], existentes });
  const nombres = {
    sala: (id: string) => ({ 'sala-1': 'Sala Reformer', 'sala-2': 'Sala Mat' }[id] ?? 'sala'),
    instructora: (id: string) => (id === 'ins-1' ? 'María' : 'otra'),
    clase: (s: Slot) => s.tipo,
  };
  assert.deepEqual(plan.saltadas.map(s => motivoSalto(s, nombres)), [
    'jue 5 nov · Sala Reformer ocupada 09:00–10:00 (Reformer Avanzado)',
    'mar 24 nov · María ya da clase 09:00–09:55 (Pilates Mat)',
  ]);
});

test('la misma clase ocupando sala e instructor se cuenta una vez', () => {
  const existentes = [sesion('x', '2026-11-05', '09:00', '10:00', 'sala-1', 'ins-1', 'Mat')];
  const [s] = planDeFechas({ ...base, fechas: ['2026-11-05'], existentes }).saltadas;
  assert.equal(motivoSalto(s, { sala: () => 'Sala 1', instructora: () => 'María', clase: (x: Slot) => x.tipo }),
    'jue 5 nov · Sala 1 ocupada 09:00–10:00 (Mat)');
});

test('el título del aviso dice qué pasa con esas fechas', () => {
  const choque = { fecha: '2026-11-05', inicio: '', fin: '', sala: [{ salaId: 's', instructorId: 'i', inicio: '', fin: '' }], instructor: [], cierre: null };
  const cierre = { ...choque, sala: [], cierre: { id: 'c', desde: '2026-11-05', hasta: '2026-11-05', motivo: null } };
  assert.equal(tituloSaltos([choque]), '1 fecha choca con otra clase');
  assert.equal(tituloSaltos([choque, choque]), '2 fechas chocan con otra clase');
  assert.equal(tituloSaltos([cierre]), '1 fecha cae en un cierre del centro');
  assert.equal(tituloSaltos([choque, cierre]), '2 fechas no se van a crear');
  assert.equal(cierreDeFecha('2026-11-05', [cierre.cierre]), cierre.cierre);
  assert.equal(cierreDeFecha('2026-11-06', [cierre.cierre]), null);
});

// ── Horario del estudio ─────────────────────────────────────────────────────

const semana: DiaHorario[] = [
  { diaSemana: 0, abierto: false, horaApertura: null, horaCierre: null },
  ...[1, 2, 3, 5, 6].map(d => ({ diaSemana: d, abierto: true, horaApertura: '08:00:00', horaCierre: '21:00:00' })),
  { diaSemana: 4, abierto: true, horaApertura: '09:30:00', horaCierre: '20:00:00' },
];

test('antes de abrir ese día: lo dice con la hora de ESE día', () => {
  assert.equal(avisoHorario(4, '09:00', '09:45', { semana }), 'Tu estudio abre a las 09:30 los jueves.');
  assert.equal(avisoHorario(1, '09:00', '09:45', { semana }), null);
});

test('después de cerrar, las dos cosas, y un día cerrado', () => {
  assert.equal(avisoHorario(4, '19:30', '20:30', { semana }), 'Tu estudio cierra a las 20:00 los jueves.');
  assert.equal(avisoHorario(4, '07:00', '22:00', { semana }), 'Los jueves tu estudio abre de 09:30 a 20:00.');
  assert.equal(avisoHorario(0, '10:00', '11:00', { semana }), 'Los domingos tu estudio está cerrado.');
});

test('sin horario por día, el horario único de siempre', () => {
  assert.equal(avisoHorario(6, '07:00', '08:00', { apertura: '08:00:00', cierre: '22:00:00' }), 'Tu estudio abre a las 08:00 los sábados.');
  assert.equal(avisoHorario(6, '07:00', '08:00', {}), null);
  assert.equal(avisoHorario(6, '', '08:00', { semana }), null);
});

// ── Al llenarse: la regla que se aplica de verdad ───────────────────────────

const estudio: Partial<Studio> = { permiteListaEspera: true, listaEsperaPlazoAceptacionMinutos: 0 };
const tipo = (extra: Partial<TipoConReglas> = {}): TipoConReglas => ({ id: 'tc-1', nombre: 'HIIT Reformer', permiteListaEspera: null, listaEsperaPlazoAceptacionMinutos: null, ...extra });

test('con lista de espera al momento', () => {
  assert.equal(fraseAlLlenarse(estudio, tipo()),
    'Al llenarse, las siguientes entran en lista de espera y la plaza que se libere pasa al momento a la primera.');
});

test('donde se aprueba a mano, la plaza que se libere la da el estudio: manda el tipo', () => {
  const aMano = { ...estudio, requiereAprobacion: true };
  assert.match(fraseAlLlenarse(aMano, tipo()), /Si se libera una plaza, se la das tú/);
  assert.match(fraseAlLlenarse(aMano, tipo({ requiereAprobacion: false })), /pasa al momento a la primera/);
  assert.match(fraseAlLlenarse(estudio, tipo({ requiereAprobacion: true })), /se la das tú/);
});

test('con plazo para aceptar la plaza, el del tipo pisa al del estudio', () => {
  assert.equal(fraseAlLlenarse({ ...estudio, listaEsperaPlazoAceptacionMinutos: 30 }, tipo()),
    'Al llenarse, las siguientes entran en lista de espera; si se libera una plaza, la primera tiene 30 min para aceptarla.');
  assert.match(fraseAlLlenarse(estudio, tipo({ listaEsperaPlazoAceptacionMinutos: 120 })), /tiene 2 h para aceptarla/);
});

test('SIN lista de espera ya no promete que entran en ella, y dice quién lo decide', () => {
  assert.equal(fraseAlLlenarse({ ...estudio, permiteListaEspera: false }, tipo()),
    'Al llenarse, tus clientes ya no pueden reservarla: tu estudio no tiene lista de espera.');
  assert.equal(fraseAlLlenarse(estudio, tipo({ permiteListaEspera: false })),
    'Al llenarse, tus clientes ya no pueden reservarla: «HIIT Reformer» no tiene lista de espera.');
  // El tipo puede tener la lista de espera que el estudio no tiene.
  assert.match(fraseAlLlenarse({ ...estudio, permiteListaEspera: false }, tipo({ permiteListaEspera: true })), /entran en lista de espera/);
});

test('sin estudio cargado todavía, los valores de fábrica (los de Configuración)', () => {
  assert.match(fraseAlLlenarse(null, null), /entran en lista de espera/);
});

test('los planes a la venta que la incluyen, por nombre; los inactivos no', () => {
  const planes = [
    { nombre: 'Bono 10', activo: true, tiposClaseIds: [] },
    { nombre: 'Bono Mat', activo: true, tiposClaseIds: ['tc-mat'] },
    { nombre: 'Viejo', activo: false, tiposClaseIds: [] },
  ];
  assert.deepEqual(planesQueLaIncluyen(planes, 'tc-1'), ['Bono 10']);
  assert.deepEqual(planesQueLaIncluyen(planes, 'tc-mat'), ['Bono 10', 'Bono Mat']);
  assert.deepEqual(planesQueLaIncluyen([], 'tc-1'), []);
});

// ── Rediseño 20-dic-2026: plazos, vista previa, mover inicio al editar ──────

test('un plazo de N semanas acaba el día anterior a la semana N+1', () => {
  assert.equal(hastaConPlazo('2026-01-05', 4), '2026-02-01');
  assert.equal(hastaConPlazo('2026-01-05', 1), '2026-01-11');
});

test('el plazo de un año no pasa del máximo de repetición', () => {
  const unAnio = PLAZOS_REPETICION.find(p => p.id === '1a')!;
  assert.equal(hastaConPlazo('2026-01-05', unAnio.semanas), '2027-01-03');
  assert.equal(hastaConPlazo('2026-01-05', 60), '2027-01-04'); // tope: +364 días
});

test('se reconoce el plazo elegido, y una fecha a mano no es ninguno', () => {
  assert.equal(plazoDe('2026-01-05', '2026-02-01'), '4s');
  assert.equal(plazoDe('2026-01-05', hastaConPlazo('2026-01-05', 13)), '3m');
  assert.equal(plazoDe('2026-01-05', '2026-02-02'), null);
  assert.equal(plazoDe('', '2026-02-01'), null);
});

test('la vista previa mezcla creadas y saltadas en orden y resume el resto', () => {
  const f = (fecha: string) => ({ fecha, inicio: '', fin: '' });
  const v = vistaPreviaFechas({
    crear: [f('2026-01-05'), f('2026-01-19'), f('2026-01-26')],
    saltadas: [f('2026-01-12')],
  }, 3);
  assert.deepEqual(v.fechas.map(x => [x.fecha, x.saltada]), [
    ['2026-01-05', false], ['2026-01-12', true], ['2026-01-19', false],
  ]);
  assert.equal(v.fechas[0].texto, 'lun 5 ene');
  assert.equal(v.resto, 1);
});

test('la vista previa vacía no inventa fechas', () => {
  assert.deepEqual(vistaPreviaFechas({ crear: [], saltadas: [] }), { fechas: [], resto: 0 });
});

test('mover el inicio al editar conserva la duración de ESA clase, no la del tipo', () => {
  assert.equal(finAlMoverInicio('09:00', '09:50', '10:30'), '11:20');
  assert.equal(finAlMoverInicio('18:00', '19:15', '08:00'), '09:15');
});

test('si la duración no se puede leer o pasaría de medianoche, no se propone fin', () => {
  assert.equal(finAlMoverInicio('09:00', '', '10:00'), null);
  assert.equal(finAlMoverInicio('10:00', '09:00', '11:00'), null);
  assert.equal(finAlMoverInicio('09:00', '10:00', '23:30'), null);
  assert.equal(finAlMoverInicio('09:00', '10:00', ''), null);
});

test('finEscritoAMano: sin tipo (o sin duración), la hora de fin por defecto no es una decisión', () => {
  assert.equal(finEscritoAMano('09:00', '10:00', null), false);
  assert.equal(finEscritoAMano('09:00', '10:00', 0), false);
});

test('finEscritoAMano: igual a la del tipo → automática; distinta → escrita a mano', () => {
  assert.equal(finEscritoAMano('09:00', '09:50', 50), false);
  assert.equal(finEscritoAMano('09:00', '09:45', 50), true);
});

// ── Empezar: tipo de clase o desde cero ─────────────────────────────────────


test('el buscador de tipos no distingue acentos ni mayúsculas y conserva el orden', () => {
  const tipos = [{ nombre: 'Reformer Iniciación' }, { nombre: 'Mat' }, { nombre: 'Reformer avanzado' }];
  assert.deepEqual(filtrarTipos(tipos, 'reformer').map(t => t.nombre), ['Reformer Iniciación', 'Reformer avanzado']);
  assert.deepEqual(filtrarTipos(tipos, 'INICIACION').map(t => t.nombre), ['Reformer Iniciación']);
  assert.equal(filtrarTipos(tipos, '   ').length, 3);
  assert.equal(filtrarTipos(tipos, 'yoga').length, 0);
});

test('el detalle de un tipo dice duración, plazas y nivel; sin plazas propias, las de la sala', () => {
  assert.equal(detalleDeTipo({ duracionMinutos: 50, aforoPorDefecto: 8, nivel: 'PRINCIPIANTE' }), '50 min · 8 plazas · Principiante');
  assert.equal(detalleDeTipo({ duracionMinutos: 60, aforoPorDefecto: null, nivel: 'TODOS' }), '60 min · plazas de la sala');
  assert.equal(detalleDeTipo({ duracionMinutos: 45, aforoPorDefecto: 1, nivel: 'TODOS', esOnline: true }), '45 min · 1 plaza · Online');
});

test('una clase desde cero necesita nombre, no repetir uno que ya existe y una duración razonable', () => {
  const existentes = [{ nombre: 'Reformer Iniciación' }];
  assert.equal(problemaTipoNuevo({ nombre: '  ', duracionMinutos: 50 }, existentes), 'Ponle un nombre a la clase.');
  assert.match(problemaTipoNuevo({ nombre: 'reformer iniciacion', duracionMinutos: 50 }, existentes) ?? '', /^Ya tienes «reformer iniciacion»/);
  assert.match(problemaTipoNuevo({ nombre: 'Mat', duracionMinutos: 0 }, existentes) ?? '', /entre 5 y 600/);
  assert.match(problemaTipoNuevo({ nombre: 'Mat', duracionMinutos: 601 }, existentes) ?? '', /entre 5 y 600/);
  assert.match(problemaTipoNuevo({ nombre: 'Mat', duracionMinutos: 52.5 }, existentes) ?? '', /entre 5 y 600/);
  assert.equal(problemaTipoNuevo({ nombre: 'Mat', duracionMinutos: 55 }, existentes), null);
});

// ── Cada N semanas, mensual, número de clases y sin fin ─────────────────────

const QUINCENAL = { cadaSemanas: 2, mensual: false };
const MENSUAL = { cadaSemanas: 1, mensual: true };

test('cada dos semanas: varios días de la misma semana, y la semana siguiente no', () => {
  // 2026-12-22 es martes; lunes (1) y viernes (5).
  assert.deepEqual(fechasDeRepeticion('2026-12-22', '2027-01-22', [1, 5], QUINCENAL),
    ['2026-12-25', '2027-01-04', '2027-01-08', '2027-01-18', '2027-01-22']);
});

test('mensual: el n-ésimo día de la semana, también en meses de cinco semanas', () => {
  assert.equal(semanaDelMes('2026-12-22'), 4);
  assert.equal(semanaDelMes('2026-12-29'), 5);
  assert.deepEqual(fechasDeRepeticion('2026-12-22', '2027-03-31', [2], MENSUAL),
    ['2026-12-22', '2027-01-26', '2027-02-23', '2027-03-23']);
  // La quinta = «el último»: enero tiene cuatro martes, marzo cinco.
  assert.deepEqual(fechasDeRepeticion('2026-12-29', '2027-03-31', [2], MENSUAL),
    ['2026-12-29', '2027-01-26', '2027-02-23', '2027-03-30']);
  assert.equal(textoMensual('2026-12-22'), 'el cuarto martes de cada mes');
});

test('tras un número de clases: exactamente ese número', () => {
  assert.deepEqual(fechasPorNumero('2026-12-22', 3, [3]), ['2026-12-23', '2026-12-30', '2027-01-06']);
  assert.deepEqual(fechasPorNumero('2026-12-22', 0, [3]), []);
});

test('sin fecha de fin: un primer tramo finito, múltiplo del patrón', () => {
  assert.equal(hastaSinFin('2026-12-22'), '2027-03-22');
  assert.equal(hastaSinFin('2026-12-22', QUINCENAL), '2027-03-29');
});

test('cambio de hora: la clase de las 09:00 sigue siendo a las 09:00 en el estudio', () => {
  const { crear } = planDeFechas({ ...base, fechas: ['2027-03-23', '2027-03-30', '2026-10-20', '2026-10-27'], existentes: [] });
  assert.deepEqual(crear.map(f => f.inicio.slice(11, 16)), ['08:00', '07:00', '07:00', '08:00']);
});

test('horario por día, cambios de una fecha, omitir y horas pasadas', () => {
  const existentes = [sesion('x', '2026-12-30', '09:00', '10:00', 'sala-1', 'otra')];
  const plan = planDeFechas({
    ...base,
    fechas: ['2026-12-23', '2026-12-25', '2026-12-30', '2027-01-01', '2027-01-06'],
    existentes,
    horaPorDia: { 5: { horaInicio: '18:00', horaFin: '19:00' } },
    ajustes: { '2026-12-30': { salaId: 'sala-2' }, '2027-01-06': { omitir: true } },
    ahora: Date.parse('2026-12-23T12:00:00Z'),
  });
  assert.deepEqual(plan.crear.map(f => [f.fecha, f.horaInicio, f.salaId, f.esExcepcion]), [
    ['2026-12-25', '18:00', 'sala-1', false],
    ['2026-12-30', '09:00', 'sala-2', true],
    ['2027-01-01', '18:00', 'sala-1', false],
  ]);
  assert.deepEqual(plan.saltadas.map(f => [f.fecha, !!f.pasada, !!f.omitida]), [
    ['2026-12-23', true, false],
    ['2027-01-06', false, true],
  ]);
});

// ── Qué se dice cuando crear falla ──────────────────────────────────────────

test('si la base de datos contesta que no, se dice que no se ha creado', () => {
  assert.equal(textoFalloAlCrear({ error: 'Motivo.', varias: false }), 'No se ha creado. Motivo.');
  assert.equal(textoFalloAlCrear({ error: 'Motivo.', varias: true }), 'No se ha creado ninguna. Motivo.');
  assert.equal(
    textoFalloAlCrear({ error: 'Motivo.', varias: false, tipoNuevo: { nombre: 'Barre', guardado: 'si' } }),
    'No se ha creado. «Barre» sí está guardada como tipo de clase. Motivo.',
  );
  assert.equal(textoFalloAlCrear({ error: 'Motivo.', varias: false, tipoNuevo: { nombre: 'Barre', guardado: 'no' } }), 'No se ha creado. Motivo.');
});

test('⚠️ sin respuesta no se afirma ni que sí ni que no, tampoco «desde cero»', () => {
  const existente = textoFalloAlCrear({ error: 'Motivo.', varias: true, sinConfirmar: true });
  assert.equal(existente, 'No sabemos si se han creado: recarga la página y míralas en el calendario antes de repetirlo. Motivo.');
  const nuevo = textoFalloAlCrear({ error: 'Motivo.', varias: false, sinConfirmar: true, tipoNuevo: { nombre: 'Barre', guardado: 'si' } });
  assert.equal(nuevo, 'No sabemos si se ha creado: recarga la página y mírala en el calendario antes de repetirlo. «Barre» sí está guardada como tipo de clase. Motivo.');
  for (const t of [existente, nuevo]) assert.doesNotMatch(t, /No se ha creado|la clase no/);
});

test('si la duda es el tipo nuevo, la clase no se ha intentado y se avisa del posible duplicado', () => {
  assert.equal(
    textoFalloAlCrear({ error: 'Motivo.', varias: false, tipoNuevo: { nombre: 'Barre', guardado: 'no-se-sabe' } }),
    'No se ha creado. No sabemos si «Barre» se ha guardado como tipo de clase: recarga la página y mira si ya sale en la lista antes de repetirlo. Motivo.',
  );
});
