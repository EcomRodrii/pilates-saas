import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Socio, Suscripcion, PlanTarifa, Sesion, Instructor, Reserva } from '@/lib/types';
import type { SnapshotEstudio, MemoriaEstudio, SustitucionSnapshot } from '../tipos.ts';
import { finanzas } from './finanzas.ts';
import { marketing } from './marketing.ts';
import { equipo } from './equipo.ts';

const NOW = new Date('2026-07-13T12:00:00.000Z');
const diasAntes = (n: number) => new Date(NOW.getTime() - n * 86400000).toISOString();
const diasDespues = (n: number) => new Date(NOW.getTime() + n * 86400000).toISOString();
const horasAntes = (n: number) => new Date(NOW.getTime() - n * 3600000).toISOString();
let n = 0;

const socio = (p: Partial<Socio> & Pick<Socio, 'id'>): Socio =>
  ({ studioId: 'e1', nombre: 'Ana', apellidos: 'G', email: 'a@b.c', telefono: null, nif: null, fechaAlta: '2025-01-01', activo: true, ...p });
const plan = (p: Partial<PlanTarifa> & Pick<PlanTarifa, 'id' | 'tipo'>): PlanTarifa =>
  ({ studioId: 'e1', nombre: 'Bono 8', descripcion: null, precio: 64, sesiones: 8, activo: true, ...p });
const sus = (socioId: string, planId: string, p: Partial<Suscripcion> = {}): Suscripcion =>
  ({ id: `sus-${++n}`, studioId: 'e1', socioId, planId, estado: 'ACTIVA', fechaInicio: diasAntes(30), fechaFin: null, sesionesRestantes: null, stripeSubscriptionId: null, ...p });
const sesion = (instructorId: string, inicio: string): Sesion =>
  ({ id: `se-${++n}`, studioId: 'e1', tipoClaseId: 'tc', salaId: 's1', instructorId, inicio, fin: inicio, aforoMaximo: 8, cancelada: false, notas: null, precioPuntual: null });
const instructor = (id: string, p: Partial<Instructor> = {}): Instructor =>
  ({ id, studioId: 'e1', nombre: `Ins${id}`, email: null, telefono: null, color: '#000', activo: true, rol: 'INSTRUCTOR', authUserId: null, ...p });
const sustitucion = (p: Partial<SustitucionSnapshot> & Pick<SustitucionSnapshot, 'sesionId'>): SustitucionSnapshot =>
  ({ id: `sub-${++n}`, studioId: 'e1', instructorOriginalId: null, estado: 'contactando', creadoEn: diasAntes(1), ...p });

function snap(p: Partial<SnapshotEstudio>): SnapshotEstudio {
  return { studioId: 'e1', socios: [], reservas: [], sesiones: [], salas: [], recibos: [], suscripciones: [], planesTarifa: [], tiposClase: [], instructores: [], automationLogs: [], campanas: [], sustituciones: [], instructorTarifas: [], intentosFallidos: [], bloqueosAgenda: [], widgetEventosCheckout: [], contactosManuales: [], contexto: { nSociasActivas: 0, antiguedadDatosDias: 999, cadenaId: null, nSedesCadena: 1 }, ...p };
}
const M = new Map() as MemoriaEstudio;

test('FINANZAS: bono con 1 sesión restante → PROPONER_RENOVACION_BONO', () => {
  const s = snap({ socios: [socio({ id: '1', nombre: 'Lucía' })], planesTarifa: [plan({ id: 'b', tipo: 'BONO' })], suscripciones: [sus('1', 'b', { sesionesRestantes: 1 })] });
  const c = finanzas.detectar(s, M, NOW);
  assert.equal(c.length, 1);
  assert.equal(c[0].tipo, 'PROPONER_RENOVACION_BONO');
  assert.equal(c[0].especialista, 'FINANZAS');
});

test('FINANZAS: bono con 5 sesiones o plan MENSUAL → no dispara', () => {
  assert.equal(finanzas.detectar(snap({ socios: [socio({ id: '1' })], planesTarifa: [plan({ id: 'b', tipo: 'BONO' })], suscripciones: [sus('1', 'b', { sesionesRestantes: 5 })] }), M, NOW).length, 0);
  assert.equal(finanzas.detectar(snap({ socios: [socio({ id: '1' })], planesTarifa: [plan({ id: 'm', tipo: 'MENSUAL', sesiones: null })], suscripciones: [sus('1', 'm', { sesionesRestantes: 0 })] }), M, NOW).length, 0);
});

// P2-5: una socia con plan MENSUAL (reformer) Y un bono de mat sueltos a la vez
// (posible desde planes_por_tipo_de_clase) — el índice de UNA sola suscripción
// por socia solo veía la primera y el bono agotado quedaba invisible.
test('FINANZAS: cliente con MENSUAL + BONO simultáneos → el bono casi agotado SÍ se detecta', () => {
  const s = snap({
    socios: [socio({ id: '1', nombre: 'Marta' })],
    planesTarifa: [plan({ id: 'm', tipo: 'MENSUAL', sesiones: null }), plan({ id: 'b', tipo: 'BONO' })],
    suscripciones: [sus('1', 'm', { sesionesRestantes: null }), sus('1', 'b', { sesionesRestantes: 1 })],
  });
  const c = finanzas.detectar(s, M, NOW);
  assert.equal(c.length, 1);
  assert.equal(c[0].tipo, 'PROPONER_RENOVACION_BONO');
  assert.equal(c[0].datosUsados.nombre, 'Marta');
});

// 2026-08-18, producción: una socia con SEIS bonos activos y 17 sesiones por
// delante agotó uno. F1 miraba fila a fila, así que la propietaria recibía «se
// le acaba el bono» sobre alguien que no se acerca a quedarse sin nada. El
// aviso solo tiene sentido sobre el saldo de la socia, no sobre el de una fila.
test('FINANZAS: un bono agotado pero OTRO con saldo → no se avisa de renovación', () => {
  const s = snap({
    socios: [socio({ id: '1', nombre: 'Lamine' })],
    planesTarifa: [plan({ id: 'b', tipo: 'BONO' })],
    suscripciones: [
      sus('1', 'b', { id: 'sus-gastado', sesionesRestantes: 0 }),
      sus('1', 'b', { id: 'sus-nuevo', sesionesRestantes: 4 }),
    ],
  });
  assert.equal(finanzas.detectar(s, M, NOW).filter(c => c.tipo === 'PROPONER_RENOVACION_BONO').length, 0);
});

test('FINANZAS: agotados TODOS sus bonos → sí se avisa, con el saldo real', () => {
  const s = snap({
    socios: [socio({ id: '1', nombre: 'Lamine' })],
    planesTarifa: [plan({ id: 'b', tipo: 'BONO' })],
    suscripciones: [
      sus('1', 'b', { id: 'sus-a', sesionesRestantes: 0 }),
      sus('1', 'b', { id: 'sus-b', sesionesRestantes: 1 }),
    ],
  });
  const c = finanzas.detectar(s, M, NOW).filter(x => x.tipo === 'PROPONER_RENOVACION_BONO');
  assert.equal(c.length, 1);
  assert.equal(c[0].datosUsados.sesionesRestantes, 1, 'el saldo del cliente, no el de la fila que disparó');
});

test('FINANZAS: dos clientes distintas con bonos casi agotados → una candidata por cliente', () => {
  const s = snap({
    socios: [socio({ id: '1', nombre: 'Marta' }), socio({ id: '2', nombre: 'Elena' })],
    planesTarifa: [plan({ id: 'b', tipo: 'BONO' })],
    suscripciones: [sus('1', 'b', { sesionesRestantes: 0 }), sus('2', 'b', { sesionesRestantes: 1 })],
  });
  const c = finanzas.detectar(s, M, NOW);
  assert.equal(c.length, 2);
});

// F2 (informe fila 16): bono repetido más caro por sesión que el mensual
// equivalente, con frecuencia real que lo demuestra.
const asistida = (socioId: string, hace: number): Reserva =>
  ({ id: `r-${++n}`, studioId: 'e1', socioId, sesionId: 's', estado: 'ASISTIDA', spotId: null, posicionEspera: null, ofertaExpiraEn: null, checkInEn: null, creadoEn: diasAntes(hace) });

test('FINANZAS F2: bono repetido (2+) más caro por sesión que la mensual equivalente, con frecuencia alta → PROPONER_SUSCRIPCION_MENSUAL', () => {
  // Bono 4 sesiones/40€ = 10€/sesión. Mensual 60€/mes. ~3x/semana → mensual sale a
  // 60/(3*4.33) ≈ 4,62€/sesión — ahorro de sobra por encima del 20%.
  const asistencias = Array.from({ length: 24 }, (_, i) => asistida('1', i * 2.3));
  const s = snap({
    socios: [socio({ id: '1', nombre: 'Carla' })],
    reservas: asistencias,
    planesTarifa: [
      plan({ id: 'b', tipo: 'BONO', nombre: 'Bono 4', precio: 40, sesiones: 4 }),
      plan({ id: 'm', tipo: 'MENSUAL', nombre: 'Mensual libre', precio: 60, sesiones: null }),
    ],
    suscripciones: [
      sus('1', 'b', { fechaInicio: diasAntes(20), sesionesRestantes: 3 }),
      sus('1', 'b', { fechaInicio: diasAntes(50), estado: 'CANCELADA', sesionesRestantes: 0 }),
    ],
  });
  const c = finanzas.detectar(s, M, NOW);
  const f2 = c.filter(x => x.tipo === 'PROPONER_SUSCRIPCION_MENSUAL');
  assert.equal(f2.length, 1);
  assert.equal(f2[0].socioId, '1');
  assert.equal(f2[0].riesgo, 'OPORTUNIDAD');
});

test('FINANZAS F2: un solo bono (sin renovación previa) no dispara — falta el patrón sostenido', () => {
  const asistencias = Array.from({ length: 24 }, (_, i) => asistida('1', i * 2.3));
  const s = snap({
    socios: [socio({ id: '1' })],
    reservas: asistencias,
    planesTarifa: [
      plan({ id: 'b', tipo: 'BONO', nombre: 'Bono 4', precio: 40, sesiones: 4 }),
      plan({ id: 'm', tipo: 'MENSUAL', nombre: 'Mensual libre', precio: 60, sesiones: null }),
    ],
    suscripciones: [sus('1', 'b', { fechaInicio: diasAntes(20), sesionesRestantes: 3 })],
  });
  assert.equal(finanzas.detectar(s, M, NOW).filter(x => x.tipo === 'PROPONER_SUSCRIPCION_MENSUAL').length, 0);
});

test('FINANZAS F2: sin plan MENSUAL en el estudio → no dispara (no hay nada real que ofrecer)', () => {
  const asistencias = Array.from({ length: 24 }, (_, i) => asistida('1', i * 2.3));
  const s = snap({
    socios: [socio({ id: '1' })],
    reservas: asistencias,
    planesTarifa: [plan({ id: 'b', tipo: 'BONO', nombre: 'Bono 4', precio: 40, sesiones: 4 })],
    suscripciones: [
      sus('1', 'b', { fechaInicio: diasAntes(20), sesionesRestantes: 3 }),
      sus('1', 'b', { fechaInicio: diasAntes(50), estado: 'CANCELADA', sesionesRestantes: 0 }),
    ],
  });
  assert.equal(finanzas.detectar(s, M, NOW).filter(x => x.tipo === 'PROPONER_SUSCRIPCION_MENSUAL').length, 0);
});

test('FINANZAS F2: no infla la frecuencia con asistencias de OTRA disciplina (P2-5)', () => {
  // Bono de Reformer: solo 2x/semana en Reformer (8 asistencias en 8 semanas,
  // justo en el límite de 4 mínimas — frecuencia real 1x/semana en la
  // disciplina del bono). Además asiste 3x/semana a Mat con otro plan — si la
  // frecuencia no estuviera acotada por disciplina, se contarían también esas
  // y el ahorro estimado del mensual de Reformer saldría inflado.
  const sesionReformer = (i: number): Sesion =>
    ({ id: `se-ref-${i}`, studioId: 'e1', tipoClaseId: 'reformer', salaId: 's1', instructorId: 'i1', inicio: diasAntes(i), fin: diasAntes(i), aforoMaximo: 8, cancelada: false, notas: null, precioPuntual: null });
  const sesionMat = (i: number): Sesion =>
    ({ id: `se-mat-${i}`, studioId: 'e1', tipoClaseId: 'mat', salaId: 's1', instructorId: 'i1', inicio: diasAntes(i), fin: diasAntes(i), aforoMaximo: 8, cancelada: false, notas: null, precioPuntual: null });
  const asistidaEn = (sesionId: string, hace: number): Reserva =>
    ({ id: `r-${++n}`, studioId: 'e1', socioId: '1', sesionId, estado: 'ASISTIDA', spotId: null, posicionEspera: null, ofertaExpiraEn: null, checkInEn: null, creadoEn: diasAntes(hace) });

  const diasReformer = Array.from({ length: 8 }, (_, i) => i * 7);
  const diasMat = Array.from({ length: 24 }, (_, i) => i * 2.3);
  const sesionesReformer = diasReformer.map(d => sesionReformer(d));
  const sesionesMat = diasMat.map(d => sesionMat(d));
  const s = snap({
    socios: [socio({ id: '1' })],
    sesiones: [...sesionesReformer, ...sesionesMat],
    reservas: [
      ...sesionesReformer.map((se, i) => asistidaEn(se.id, diasReformer[i])),
      ...sesionesMat.map((se, i) => asistidaEn(se.id, diasMat[i])),
    ],
    planesTarifa: [
      plan({ id: 'b', tipo: 'BONO', nombre: 'Bono 4 Reformer', precio: 40, sesiones: 4, tiposClaseIds: ['reformer'] }),
      // Mensual carísimo: a la frecuencia REAL de Reformer (1x/semana) no compensaría.
      plan({ id: 'm', tipo: 'MENSUAL', nombre: 'Mensual Reformer', precio: 90, sesiones: null, tiposClaseIds: ['reformer'] }),
    ],
    suscripciones: [
      sus('1', 'b', { fechaInicio: diasAntes(20), sesionesRestantes: 3 }),
      sus('1', 'b', { fechaInicio: diasAntes(50), estado: 'CANCELADA', sesionesRestantes: 0 }),
    ],
  });
  // A 1x/semana real en Reformer: 90/(1*4.33) ≈ 20,8€/sesión > 10€/sesión del bono — no ahorra, no dispara.
  assert.equal(finanzas.detectar(s, M, NOW).filter(x => x.tipo === 'PROPONER_SUSCRIPCION_MENSUAL').length, 0);
});

test('FINANZAS F2: frecuencia insuficiente (menos de 4 asistencias recientes) → sin dato fiable, no dispara', () => {
  const s = snap({
    socios: [socio({ id: '1' })],
    reservas: [asistida('1', 1), asistida('1', 8)],
    planesTarifa: [
      plan({ id: 'b', tipo: 'BONO', nombre: 'Bono 4', precio: 40, sesiones: 4 }),
      plan({ id: 'm', tipo: 'MENSUAL', nombre: 'Mensual libre', precio: 60, sesiones: null }),
    ],
    suscripciones: [
      sus('1', 'b', { fechaInicio: diasAntes(20), sesionesRestantes: 3 }),
      sus('1', 'b', { fechaInicio: diasAntes(50), estado: 'CANCELADA', sesionesRestantes: 0 }),
    ],
  });
  assert.equal(finanzas.detectar(s, M, NOW).filter(x => x.tipo === 'PROPONER_SUSCRIPCION_MENSUAL').length, 0);
});

test('MARKETING: 5+ inactivas (asistieron y pararon 30d+) → PREPARAR_CAMPANA; menos → nada', () => {
  const inactivas = Array.from({ length: 5 }, (_, i) => socio({ id: `i${i}` }));
  const reserva = (socioId: string): Reserva =>
    ({ id: `r-${++n}`, studioId: 'e1', socioId, sesionId: 's', estado: 'ASISTIDA', spotId: null, posicionEspera: null, ofertaExpiraEn: null, checkInEn: null, creadoEn: diasAntes(40) });
  const reservas = inactivas.map(x => reserva(x.id));
  const c = marketing.detectar(snap({ socios: inactivas, reservas }), M, NOW);
  assert.equal(c.length, 1);
  assert.equal(c[0].tipo, 'PREPARAR_CAMPANA');
  assert.equal((c[0].datosUsados.publico as number), 5);
  // Con 4, no.
  assert.equal(marketing.detectar(snap({ socios: inactivas.slice(0, 4), reservas: reservas.slice(0, 4) }), M, NOW).length, 0);
});

test('EQUIPO: instructor con clases recientes pero ninguna futura → REVISAR_CARGA_EQUIPO', () => {
  const s = snap({
    instructores: [instructor('i1'), instructor('i2')],
    // i1: daba clases (2 en el último mes), 0 futuras. i2: tiene futuras (el estudio sigue vivo).
    sesiones: [sesion('i1', diasAntes(5)), sesion('i1', diasAntes(12)), sesion('i2', diasDespues(3))],
  });
  const c = equipo.detectar(s, M, NOW);
  assert.equal(c.length, 1);
  assert.equal(c[0].especialista, 'EQUIPO');
  assert.equal(c[0].datosUsados.instructora, 'Insi1');
});

test('EQUIPO: si el estudio no tiene NINGUNA clase futura, no dispara (cierre/vacaciones)', () => {
  const s = snap({ instructores: [instructor('i1')], sesiones: [sesion('i1', diasAntes(5)), sesion('i1', diasAntes(12))] });
  assert.equal(equipo.detectar(s, M, NOW).length, 0);
});

// P2-5, punto ciego original: EQUIPO nunca miraba `sustituciones`.
test('EQUIPO: sustitución en "contactando" desde hace más de 3h → REVISAR_CARGA_EQUIPO', () => {
  const s = snap({
    instructores: [instructor('i1', { nombre: 'Marta' })],
    sustituciones: [sustitucion({ sesionId: 'se1', instructorOriginalId: 'i1', creadoEn: horasAntes(4) })],
  });
  const c = equipo.detectar(s, M, NOW);
  assert.equal(c.length, 1);
  assert.equal(c[0].tipo, 'REVISAR_CARGA_EQUIPO');
  assert.equal(c[0].instructorId, 'i1');
  assert.ok(c[0].motivoMotor.includes('Marta'));
});

test('EQUIPO: sustitución reciente (menos de 3h) no dispara todavía', () => {
  const s = snap({ sustituciones: [sustitucion({ sesionId: 'se1', creadoEn: horasAntes(1) })] });
  assert.equal(equipo.detectar(s, M, NOW).length, 0);
});

test('EQUIPO: sustitución ya resuelta (confirmada) no dispara aunque sea antigua', () => {
  const s = snap({ sustituciones: [sustitucion({ sesionId: 'se1', estado: 'confirmada', creadoEn: horasAntes(48) })] });
  assert.equal(equipo.detectar(s, M, NOW).length, 0);
});

// Informe de producto (22-sep-2026): sin impacto, esta situación nunca podía
// subir de confianza MEDIA en "Mi Equipo" — un verde "Bueno" sobre una clase
// de verdad sin cubrir. El valor sale de las reservas YA CONFIRMADAS de esa
// sesión concreta, no de la capacidad teórica.
test('EQUIPO: sustitución sin resolver lleva impacto en € de las reservas confirmadas de esa sesión', () => {
  const s = snap({
    instructores: [instructor('i1', { nombre: 'Marta' })],
    socios: [socio({ id: 'a' }), socio({ id: 'b' })],
    planesTarifa: [plan({ id: 'b', tipo: 'BONO', precio: 64, sesiones: 8 })], // 8€/sesión
    suscripciones: [sus('a', 'b'), sus('b', 'b')],
    reservas: [
      { id: 'r1', studioId: 'e1', socioId: 'a', sesionId: 'se1', estado: 'CONFIRMADA', spotId: null, posicionEspera: null, ofertaExpiraEn: null, checkInEn: null, creadoEn: diasAntes(1) },
      { id: 'r2', studioId: 'e1', socioId: 'b', sesionId: 'se1', estado: 'CONFIRMADA', spotId: null, posicionEspera: null, ofertaExpiraEn: null, checkInEn: null, creadoEn: diasAntes(1) },
      // De otra sesión: no debe contar.
      { id: 'r3', studioId: 'e1', socioId: 'a', sesionId: 'se-otra', estado: 'CONFIRMADA', spotId: null, posicionEspera: null, ofertaExpiraEn: null, checkInEn: null, creadoEn: diasAntes(1) },
    ] as Reserva[],
    sustituciones: [sustitucion({ sesionId: 'se1', instructorOriginalId: 'i1', creadoEn: horasAntes(4) })],
  });
  const c = equipo.detectar(s, M, NOW);
  assert.equal(c.length, 1);
  assert.deepEqual(c[0].impacto, { valor: 16, unidad: 'EUR', formula: '2 reservas confirmadas × 8€/sesión' });
});

// Regresión: el early-return de E1 ("sin clases futuras = vacaciones") no
// debe descartar candidatas de E2 ya detectadas — son señales independientes.
test('EQUIPO: sustitución sin resolver dispara AUNQUE el estudio no tenga ninguna clase futura', () => {
  const s = snap({
    instructores: [instructor('i1')],
    sesiones: [sesion('i1', diasAntes(5))], // sin clases futuras: el gate de E1 cortaría en `return []`
    sustituciones: [sustitucion({ sesionId: 'se1', instructorOriginalId: 'i1', creadoEn: horasAntes(4) })],
  });
  const c = equipo.detectar(s, M, NOW);
  assert.equal(c.length, 1);
  assert.equal(c[0].datosUsados.sustitucionId, s.sustituciones[0].id);
});
