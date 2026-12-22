import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Socio, Reserva, Sesion, Sala, Recibo, Suscripcion, PlanTarifa } from '@/lib/types';
import type { SnapshotEstudio, MemoriaEstudio } from '../tipos.ts';
import { ingresos } from './ingresos.ts';

const NOW = new Date('2026-07-11T12:00:00.000Z');
const diasAntes = (n: number) => new Date(NOW.getTime() - n * 86400000).toISOString();

let n = 0;
function socio(p: Partial<Socio> & Pick<Socio, 'id'>): Socio {
  return { studioId: 'e1', nombre: 'Ana', apellidos: 'B', email: 'a@b.c', telefono: null, nif: null, fechaAlta: '2025-01-01', activo: true, ...p };
}
function reserva(p: Partial<Reserva> & Pick<Reserva, 'socioId' | 'estado' | 'sesionId'>): Reserva {
  return { id: `res-${++n}`, studioId: 'e1', spotId: null, posicionEspera: null, ofertaExpiraEn: null, checkInEn: null, creadoEn: diasAntes(1), ...p };
}
function sesion(p: Partial<Sesion> & Pick<Sesion, 'id' | 'inicio'>): Sesion {
  return { studioId: 'e1', tipoClaseId: 'tc1', salaId: 's1', instructorId: 'i1', fin: p.inicio, aforoMaximo: 8, cancelada: false, notas: null, precioPuntual: null, ...p };
}
function sala(p: Partial<Sala> & Pick<Sala, 'id'>): Sala {
  return { studioId: 'e1', nombre: 'Sala', capacidad: 8, color: '#000', ...p };
}
function recibo(p: Partial<Recibo> & Pick<Recibo, 'estado'>): Recibo {
  return { id: `rec-${++n}`, studioId: 'e1', socioId: null, suscripcionId: null, concepto: 'Cuota', importe: 90, fechaVencimiento: diasAntes(5), fechaCobro: null, fechaDevolucion: null, intentosReintento: 0, ...p };
}
function suscripcion(p: Partial<Suscripcion> & Pick<Suscripcion, 'socioId' | 'planId'>): Suscripcion {
  return { id: `sus-${++n}`, studioId: 'e1', estado: 'ACTIVA', fechaInicio: '2025-01-01', fechaFin: null, sesionesRestantes: null, stripeSubscriptionId: null, ...p };
}
function plan(p: Partial<PlanTarifa> & Pick<PlanTarifa, 'id'>): PlanTarifa {
  return { studioId: 'e1', nombre: 'Mensual', descripcion: null, precio: 89, tipo: 'MENSUAL', sesiones: null, activo: true, ...p };
}
function snapshot(over: Partial<SnapshotEstudio>): SnapshotEstudio {
  return {
    studioId: 'e1', socios: [], reservas: [], sesiones: [], salas: [], recibos: [],
    suscripciones: [], planesTarifa: [], tiposClase: [], instructores: [], automationLogs: [], campanas: [], sustituciones: [], instructorTarifas: [], intentosFallidos: [], bloqueosAgenda: [], widgetEventosCheckout: [], contactosManuales: [], contexto: { nSociasActivas: 0, antiguedadDatosDias: 999, cadenaId: null, nSedesCadena: 1 },
    ...over,
  };
}
function memoriaVacia(): MemoriaEstudio { return new Map(); }

function slot(diasAtras: number, salaId = 's1'): Sesion {
  const d = new Date(NOW.getTime() - diasAtras * 86400000);
  d.setUTCHours(19, 0, 0, 0);
  return sesion({ id: `ses-${diasAtras}`, inicio: d.toISOString(), aforoMaximo: 8, salaId });
}

test('I1: franja llena 3 semanas + lista de espera + sala libre → ABRIR_SESION', () => {
  const sesiones = [slot(7), slot(14), slot(21)];
  const reservasLlenas = sesiones.flatMap(se => Array.from({ length: 8 }, (_, i) => reserva({ socioId: `s${se.id}${i}`, estado: 'CONFIRMADA', sesionId: se.id })));
  const listaEspera = sesiones.flatMap(se => [0, 1].map(i => reserva({ socioId: `w${se.id}${i}`, estado: 'LISTA_ESPERA', sesionId: se.id })));
  const socios = Array.from({ length: 5 }, (_, i) => socio({ id: `soc${i}` }));
  const suscripciones = socios.map(s => suscripcion({ socioId: s.id, planId: 'p1' }));
  // Asistencia regular (1x/semana) para que frecuenciaHabitual sea válida y
  // precioMedioSesion pueda calcularse (Especialistas §2.2).
  const asistenciasSocios = socios.flatMap(s => Array.from({ length: 8 }, (_, i) => reserva({ socioId: s.id, estado: 'ASISTIDA', sesionId: 'otra', creadoEn: diasAntes(i * 7 + 40) })));
  const salas = [sala({ id: 's1', capacidad: 8 }), sala({ id: 's2', capacidad: 8 })];
  const snap = snapshot({
    sesiones, reservas: [...reservasLlenas, ...listaEspera, ...asistenciasSocios], salas, socios, suscripciones, planesTarifa: [plan({ id: 'p1', precio: 89 })],
  });
  const candidatas = ingresos.detectar(snap, memoriaVacia(), NOW);
  const abrir = candidatas.find(c => c.tipo === 'ABRIR_SESION');
  assert.ok(abrir);
  assert.equal(abrir.riesgo, 'OPORTUNIDAD');
  assert.ok(abrir.impacto && abrir.impacto.valor > 0);
});

test('I1: la misma franja llena, pero de un tipo ARCHIVADO → no propone abrir otra', () => {
  // No se pueden programar clases nuevas de un tipo archivado (trigger de
  // `sesiones`, migr 20260930215125): «abre otra» sería un consejo imposible.
  const sesiones = [slot(7), slot(14), slot(21)];
  const reservasLlenas = sesiones.flatMap(se => Array.from({ length: 8 }, (_, i) => reserva({ socioId: `s${se.id}${i}`, estado: 'CONFIRMADA', sesionId: se.id })));
  const listaEspera = sesiones.flatMap(se => [0, 1].map(i => reserva({ socioId: `w${se.id}${i}`, estado: 'LISTA_ESPERA', sesionId: se.id })));
  const salas = [sala({ id: 's1', capacidad: 8 }), sala({ id: 's2', capacidad: 8 })];
  const base = { sesiones, reservas: [...reservasLlenas, ...listaEspera], salas };
  const tipo = { id: 'tc1', studioId: 'e1', nombre: 'Reformer', color: '#000', duracionMinutos: 50, descripcion: null, nivel: 'TODOS', fotoUrl: null, logoUrl: null, ventanaCancelacionHoras: null, reservaExigirPlan: null, reservaVentanaMinimaMinutos: null, reservaAntelacionMaximaDias: null, permiteListaEspera: null, requiereAprobacion: null, requiereAutorizacion: false, listaEsperaPlazoAceptacionMinutos: null, minimoAsistentesPorClase: null, requiereCheckinQr: null, penalizacionImporteEur: null, especialidadNetwork: null, esOnline: false, aforoPorDefecto: null } as const;
  // Control: activo, sí la propone…
  assert.ok(ingresos.detectar(snapshot({ ...base, tiposClase: [{ ...tipo }] }), memoriaVacia(), NOW).some(c => c.tipo === 'ABRIR_SESION'));
  // …archivado, no.
  const archivado = snapshot({ ...base, tiposClase: [{ ...tipo, archivadoEn: diasAntes(2) }] });
  assert.equal(ingresos.detectar(archivado, memoriaVacia(), NOW).find(c => c.tipo === 'ABRIR_SESION'), undefined);
});

test('I1: sin sala libre (una sola sala, ya ocupada) → sin candidata', () => {
  const sesiones = [slot(7), slot(14), slot(21)];
  const reservasLlenas = sesiones.flatMap(se => Array.from({ length: 8 }, (_, i) => reserva({ socioId: `s${se.id}${i}`, estado: 'CONFIRMADA', sesionId: se.id })));
  const listaEspera = sesiones.map(se => reserva({ socioId: `w${se.id}`, estado: 'LISTA_ESPERA', sesionId: se.id }));
  const salas = [sala({ id: 's1', capacidad: 8 })]; // única sala, ya usada por la franja
  const snap = snapshot({ sesiones, reservas: [...reservasLlenas, ...listaEspera], salas });
  const candidatas = ingresos.detectar(snap, memoriaVacia(), NOW);
  assert.equal(candidatas.find(c => c.tipo === 'ABRIR_SESION'), undefined);
});

// P2-5: franja llena 3 semanas seguidas pero SIN lista de espera — antes
// devolvía null siempre (exigía lista de espera >=2 O 5 semanas llenas). Un
// estudio nuevo no puede tener 5 semanas de historial, así que se quedaba
// sin ninguna señal aunque la clase llevara 3 semanas provablemente llena.
test('I1: franja llena 3 semanas SIN lista de espera, estudio NUEVO → SÍ genera ABRIR_SESION', () => {
  const sesiones = [slot(7), slot(14), slot(21)];
  const reservasLlenas = sesiones.flatMap(se => Array.from({ length: 8 }, (_, i) => reserva({ socioId: `s${se.id}${i}`, estado: 'CONFIRMADA', sesionId: se.id })));
  const salas = [sala({ id: 's1', capacidad: 8 }), sala({ id: 's2', capacidad: 8 })];
  const snap = snapshot({
    sesiones, reservas: reservasLlenas, salas,
    contexto: { nSociasActivas: 10, antiguedadDatosDias: 20, cadenaId: null, nSedesCadena: 1 },
  });
  const candidatas = ingresos.detectar(snap, memoriaVacia(), NOW);
  const abrir = candidatas.find(c => c.tipo === 'ABRIR_SESION');
  assert.ok(abrir);
  // Sin patrón sostenido (solo 3 semanas, no 5) la confianza nunca llega a ALTA.
  assert.notEqual(abrir.confianza.nivel, 'ALTA');
});

test('I1: mismo escenario (llena, sin lista de espera) en estudio YA ESTABLECIDO → sigue sin candidata', () => {
  const sesiones = [slot(7), slot(14), slot(21)];
  const reservasLlenas = sesiones.flatMap(se => Array.from({ length: 8 }, (_, i) => reserva({ socioId: `s${se.id}${i}`, estado: 'CONFIRMADA', sesionId: se.id })));
  const salas = [sala({ id: 's1', capacidad: 8 }), sala({ id: 's2', capacidad: 8 })];
  const snap = snapshot({
    sesiones, reservas: reservasLlenas, salas,
    contexto: { nSociasActivas: 200, antiguedadDatosDias: 400, cadenaId: null, nSedesCadena: 1 },
  });
  assert.equal(ingresos.detectar(snap, memoriaVacia(), NOW).find(c => c.tipo === 'ABRIR_SESION'), undefined);
});

test('I1: solo 1 semana llena (no consecutivas suficientes) → sin candidata', () => {
  const sesiones = [slot(7), slot(14), slot(21)];
  const reservas = [
    ...Array.from({ length: 8 }, (_, i) => reserva({ socioId: `a${i}`, estado: 'CONFIRMADA', sesionId: sesiones[0].id })),
    ...Array.from({ length: 3 }, (_, i) => reserva({ socioId: `b${i}`, estado: 'CONFIRMADA', sesionId: sesiones[1].id })),
    ...Array.from({ length: 2 }, (_, i) => reserva({ socioId: `c${i}`, estado: 'CONFIRMADA', sesionId: sesiones[2].id })),
  ];
  const salas = [sala({ id: 's1' }), sala({ id: 's2' })];
  const snap = snapshot({ sesiones, reservas, salas });
  const candidatas = ingresos.detectar(snap, memoriaVacia(), NOW);
  assert.equal(candidatas.find(c => c.tipo === 'ABRIR_SESION'), undefined);
});

test('I2: pagos pendientes con tarjeta → una sola candidata agregada (nunca N tarjetas)', () => {
  const socios = [
    socio({ id: 'a', stripeCustomerId: 'cus_a', stripePaymentMethodId: 'pm_a' }),
    socio({ id: 'b', stripeCustomerId: 'cus_b', stripePaymentMethodId: 'pm_b' }),
  ];
  const recibos = [
    recibo({ estado: 'PENDIENTE', socioId: 'a', importe: 60, fechaVencimiento: diasAntes(3) }),
    recibo({ estado: 'PENDIENTE', socioId: 'b', importe: 120, fechaVencimiento: diasAntes(5) }),
  ];
  const snap = snapshot({ socios, recibos });
  const candidatas = ingresos.detectar(snap, memoriaVacia(), NOW);
  const pagos = candidatas.filter(c => c.tipo === 'RECUPERAR_PAGOS');
  assert.equal(pagos.length, 1);
  assert.equal(pagos[0].accion.tipo === 'COBRAR_RECIBOS' && pagos[0].accion.reciboIds.length, 2);
  assert.equal(pagos[0].impacto?.valor, 180);
  assert.equal(pagos[0].tituloMotor, 'Se quedaron 2 pagos sin completar');
  assert.equal(pagos[0].riesgo, 'PERDIDA');
});

test('⚠️ I2: el recibo de una penalización no entra en «pagos sin completar» ni suma al importe', () => {
  const socios = [socio({ id: 'a', stripeCustomerId: 'cus_a', stripePaymentMethodId: 'pm_a' })];
  const recibos = [
    recibo({ id: 'rec-cuota-a', estado: 'PENDIENTE', socioId: 'a', importe: 60, fechaVencimiento: diasAntes(3) }),
    recibo({ id: 'rec-penaliz-pen-1', estado: 'PENDIENTE', socioId: 'a', importe: 15, fechaVencimiento: diasAntes(0) }),
  ];
  const pagos = ingresos.detectar(snapshot({ socios, recibos }), memoriaVacia(), NOW).filter(c => c.tipo === 'RECUPERAR_PAGOS');
  assert.equal(pagos.length, 1);
  assert.deepEqual(pagos[0].accion.tipo === 'COBRAR_RECIBOS' && pagos[0].accion.reciboIds, ['rec-cuota-a']);
  assert.equal(pagos[0].impacto?.valor, 60);
  // Uno solo, en singular: decía «Se quedaron 1 pagos sin completar».
  assert.equal(pagos[0].tituloMotor, 'Se quedó 1 pago sin completar');
  assert.equal(pagos[0].motivoMotor, 'Nada raro, cosas de tarjetas. Lo tengo listo para reintentar — son 60 € que deberían estar en tu cuenta.');
  assert.equal(pagos[0].impacto?.formula, '1 recibo pendiente: 60 €');

  // Solo la penalización: ninguna candidata.
  const solo = ingresos.detectar(snapshot({ socios, recibos: [recibos[1]] }), memoriaVacia(), NOW);
  assert.equal(solo.find(c => c.tipo === 'RECUPERAR_PAGOS'), undefined);
});

test('I2: sin tarjeta guardada → sin candidata RECUPERAR_PAGOS', () => {
  const socios = [socio({ id: 'a' })];
  const recibos = [recibo({ estado: 'PENDIENTE', socioId: 'a', fechaVencimiento: diasAntes(3) })];
  const snap = snapshot({ socios, recibos });
  const candidatas = ingresos.detectar(snap, memoriaVacia(), NOW);
  assert.equal(candidatas.find(c => c.tipo === 'RECUPERAR_PAGOS'), undefined);
});

test('I3: impago SIN tarjeta, cliente activo → COBRAR_PENDIENTE (gestión manual), una por cliente', () => {
  const socios = [socio({ id: 'a' })]; // sin stripeCustomerId/paymentMethodId
  const recibos = [
    recibo({ estado: 'PENDIENTE', socioId: 'a', importe: 90, fechaVencimiento: diasAntes(20) }),
    recibo({ estado: 'PENDIENTE', socioId: 'a', importe: 90, fechaVencimiento: diasAntes(50) }),
  ];
  const snap = snapshot({ socios, recibos });
  const candidatas = ingresos.detectar(snap, memoriaVacia(), NOW);
  const pend = candidatas.filter(c => c.tipo === 'COBRAR_PENDIENTE');
  assert.equal(pend.length, 1); // una candidata por socia, no una por recibo
  assert.equal(pend[0].accion.tipo, 'CONTACTO_MANUAL');
  assert.equal(pend[0].riesgo, 'PERDIDA');
  assert.equal(pend[0].impacto?.valor, 180);
  assert.equal(pend[0].datosUsados.nRecibos, 2);
});

test('I3: con tarjeta guardada → NO COBRAR_PENDIENTE (es trabajo de RECUPERAR_PAGOS)', () => {
  const socios = [socio({ id: 'a', stripeCustomerId: 'cus_a', stripePaymentMethodId: 'pm_a' })];
  const recibos = [recibo({ estado: 'PENDIENTE', socioId: 'a', importe: 90, fechaVencimiento: diasAntes(10) })];
  const snap = snapshot({ socios, recibos });
  const candidatas = ingresos.detectar(snap, memoriaVacia(), NOW);
  assert.equal(candidatas.find(c => c.tipo === 'COBRAR_PENDIENTE'), undefined);
});

test('I3: cliente inactivo no genera COBRAR_PENDIENTE', () => {
  const socios = [socio({ id: 'a', activo: false })];
  const recibos = [recibo({ estado: 'PENDIENTE', socioId: 'a', importe: 90, fechaVencimiento: diasAntes(10) })];
  const snap = snapshot({ socios, recibos });
  assert.equal(ingresos.detectar(snap, memoriaVacia(), NOW).find(c => c.tipo === 'COBRAR_PENDIENTE'), undefined);
});

test('I3: importe por debajo del mínimo de ruido no genera candidata', () => {
  const socios = [socio({ id: 'a' })];
  const recibos = [recibo({ estado: 'PENDIENTE', socioId: 'a', importe: 5, fechaVencimiento: diasAntes(10) })];
  const snap = snapshot({ socios, recibos });
  assert.equal(ingresos.detectar(snap, memoriaVacia(), NOW).find(c => c.tipo === 'COBRAR_PENDIENTE'), undefined);
});

test('silencio: estudio sin datos suficientes no genera candidatas', () => {
  const snap = snapshot({});
  assert.equal(ingresos.detectar(snap, memoriaVacia(), NOW).length, 0);
});

// ── I1 en hora del ESTUDIO (Madrid), no en UTC ───────────────────────────────
// El título nombraba la franja con el día y la hora en UTC: en verano «tu clase
// de las 18:00» era la de las 20:00, y una de las 00:30 salía como del día antes.

/** La franja I1 (llena 3 semanas, con lista de espera y sala libre) a las hh:mm UTC, contada desde `ahora`. */
function franjaLlenaA(ahora: Date, hUtc: number, mUtc: number) {
  const sesiones = [7, 14, 21].map(dias => {
    const d = new Date(ahora.getTime() - dias * 86400000);
    d.setUTCHours(hUtc, mUtc, 0, 0);
    return sesion({ id: `ses-tz-${dias}`, inicio: d.toISOString(), aforoMaximo: 8, salaId: 's1' });
  });
  const reservas = [
    ...sesiones.flatMap(se => Array.from({ length: 8 }, (_, i) => reserva({ socioId: `s${se.id}${i}`, estado: 'CONFIRMADA', sesionId: se.id }))),
    ...sesiones.flatMap(se => [0, 1].map(i => reserva({ socioId: `w${se.id}${i}`, estado: 'LISTA_ESPERA', sesionId: se.id }))),
  ];
  const salas = [sala({ id: 's1', capacidad: 8 }), sala({ id: 's2', capacidad: 8 })];
  return ingresos.detectar(snapshot({ sesiones, reservas, salas }), memoriaVacia(), ahora).find(c => c.tipo === 'ABRIR_SESION');
}

test('I1 en verano: la clase de las 20:00 de Madrid (18:00 UTC) se nombra a las 20:00', () => {
  const abrir = franjaLlenaA(NOW, 18, 0); // NOW es sábado 11-jul-2026
  assert.ok(abrir);
  assert.equal(abrir.tituloMotor, 'Tu clase del sábado a las 20:00 se llena sola');
  assert.equal(abrir.datosUsados.hora, '20:00');
});

test('I1 cruzando la medianoche UTC: 22:30 UTC del sábado es el domingo a las 00:30 en Madrid (verano)', () => {
  const abrir = franjaLlenaA(NOW, 22, 30);
  assert.ok(abrir);
  assert.equal(abrir.datosUsados.diaSemana, 'domingo');
  assert.equal(abrir.datosUsados.hora, '00:30');
});

test('I1 en invierno: 23:30 UTC del sábado es el domingo a las 00:30 en Madrid', () => {
  const abrir = franjaLlenaA(new Date('2026-01-17T12:00:00.000Z'), 23, 30); // sábado 17-ene-2026
  assert.ok(abrir);
  assert.equal(abrir.datosUsados.diaSemana, 'domingo');
  assert.equal(abrir.datosUsados.hora, '00:30');
});
