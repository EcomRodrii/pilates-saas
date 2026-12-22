import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Socio, Reserva, Suscripcion, PlanTarifa, Sesion } from '@/lib/types';
import type { SnapshotEstudio, MemoriaEstudio, HechoMemoria } from '../tipos.ts';
import { retencion } from './retencion.ts';

const NOW = new Date('2026-07-11T12:00:00.000Z');
const diasAntes = (n: number) => new Date(NOW.getTime() - n * 86400000).toISOString();

let n = 0;
function socio(p: Partial<Socio> & Pick<Socio, 'id'>): Socio {
  return { studioId: 'e1', nombre: 'Ana', apellidos: 'B', email: 'a@b.c', telefono: null, nif: null, fechaAlta: '2025-01-01', activo: true, ...p };
}
function reserva(p: Partial<Reserva> & Pick<Reserva, 'socioId' | 'estado'>): Reserva {
  return { id: `res-${++n}`, studioId: 'e1', sesionId: 'ses-1', spotId: null, posicionEspera: null, ofertaExpiraEn: null, checkInEn: null, creadoEn: diasAntes(1), ...p };
}
function suscripcion(p: Partial<Suscripcion> & Pick<Suscripcion, 'socioId' | 'planId'>): Suscripcion {
  return { id: `sus-${++n}`, studioId: 'e1', estado: 'ACTIVA', fechaInicio: '2025-01-01', fechaFin: null, sesionesRestantes: null, stripeSubscriptionId: null, ...p };
}
function plan(p: Partial<PlanTarifa> & Pick<PlanTarifa, 'id'>): PlanTarifa {
  return { studioId: 'e1', nombre: 'Mensual', descripcion: null, precio: 89, tipo: 'MENSUAL', sesiones: null, activo: true, ...p };
}
function sesion(p: Partial<Sesion> & Pick<Sesion, 'id' | 'inicio'>): Sesion {
  return { studioId: 'e1', tipoClaseId: 'tc1', salaId: 's1', instructorId: 'i1', fin: p.inicio, aforoMaximo: 8, cancelada: false, notas: null, precioPuntual: null, ...p };
}
function snapshot(over: Partial<SnapshotEstudio>): SnapshotEstudio {
  return {
    studioId: 'e1', socios: [], reservas: [], sesiones: [], salas: [], recibos: [],
    suscripciones: [suscripcion({ socioId: 'a', planId: 'p1' })], planesTarifa: [plan({ id: 'p1' })],
    tiposClase: [], instructores: [], automationLogs: [], campanas: [], sustituciones: [], instructorTarifas: [], intentosFallidos: [], bloqueosAgenda: [], widgetEventosCheckout: [], contactosManuales: [], contexto: { nSociasActivas: 0, antiguedadDatosDias: 999, cadenaId: null, nSedesCadena: 1 },
    ...over,
  };
}
function asistenciasHabituales(socioId: string, cadaDias: number, cuantas: number, offsetDias = 0): Reserva[] {
  return Array.from({ length: cuantas }, (_, i) => reserva({ socioId, estado: 'ASISTIDA', creadoEn: diasAntes(offsetDias + i * cadaDias) }));
}
function memoriaVacia(): MemoriaEstudio { return new Map(); }
function memoriaCon(hechos: HechoMemoria[]): MemoriaEstudio {
  const m: MemoriaEstudio = new Map();
  for (const h of hechos) { const arr = m.get(h.socioId) ?? []; arr.push(h); m.set(h.socioId, arr); }
  return m;
}

test('R1: ausencia anomala moderada, cliente 3x/semana, 18 dias sin venir → RECUPERAR_SOCIA', () => {
  const socios = [socio({ id: 'a' })];
  // 3x/semana, última asistencia hace 18 días (umbral ~14, crítico ~28 → R1 dispara, no R2).
  const reservas = asistenciasHabituales('a', 2, 24, 18);
  const snap = snapshot({ socios, reservas });
  const [c] = retencion.detectar(snap, memoriaVacia(), NOW);
  assert.ok(c);
  assert.equal(c.tipo, 'RECUPERAR_SOCIA');
  assert.equal(c.accion.tipo, 'CONTACTO_MANUAL');
  assert.equal(c.riesgo, 'PERDIDA');
});

test('un contacto apuntado a mano hace 3 días cuenta como contacto: R1 no vuelve a pedir que se le escriba', () => {
  const socios = [socio({ id: 'a' })];
  const reservas = asistenciasHabituales('a', 2, 24, 18);
  const snap = snapshot({ socios, reservas, contactosManuales: [{ socioId: 'a', en: diasAntes(3), resultado: 'SE_LO_PIENSA' }] });
  assert.deepEqual(retencion.detectar(snap, memoriaVacia(), NOW), []);
  // El de OTRA socia no la silencia.
  const ajeno = snapshot({ socios, reservas, contactosManuales: [{ socioId: 'b', en: diasAntes(3), resultado: 'SE_LO_PIENSA' }] });
  assert.equal(retencion.detectar(ajeno, memoriaVacia(), NOW).length, 1);
});

test('si su último contacto apuntado dice que no quiere seguir, ninguna regla de retención insiste; si después cambió de idea, sí', () => {
  const socios = [socio({ id: 'a' })];
  // R2 (ausencia crítica) no mira los 14 días de R1: aquí lo que la calla es el «no quiere seguir».
  const reservas = asistenciasHabituales('a', 2, 24, 40);
  const suscripciones = [suscripcion({ socioId: 'a', planId: 'p1', fechaFin: diasAntes(-10) })];
  const noQuiere = snapshot({ socios, reservas, suscripciones, contactosManuales: [{ socioId: 'a', en: diasAntes(35), resultado: 'NO_QUIERE_SEGUIR' }] });
  assert.deepEqual(retencion.detectar(noQuiere, memoriaVacia(), NOW), []);
  const cambio = snapshot({ socios, reservas, suscripciones, contactosManuales: [
    { socioId: 'a', en: diasAntes(35), resultado: 'NO_QUIERE_SEGUIR' },
    { socioId: 'a', en: diasAntes(31), resultado: 'SE_LO_PIENSA' },
  ] });
  assert.equal(retencion.detectar(cambio, memoriaVacia(), NOW).length, 1);
});

test('R2: ausencia critica + renovacion en 10 dias → ENVIAR_REACTIVACION', () => {
  const socios = [socio({ id: 'a' })];
  const reservas = asistenciasHabituales('a', 2, 24, 40); // 3x/semana, hace 40 días (crítico ~28 → dispara R2)
  const suscripciones = [suscripcion({ socioId: 'a', planId: 'p1', fechaFin: diasAntes(-10) })];
  const snap = snapshot({ socios, reservas, suscripciones });
  const [c] = retencion.detectar(snap, memoriaVacia(), NOW);
  assert.ok(c);
  assert.equal(c.tipo, 'ENVIAR_REACTIVACION');
  assert.equal(c.accion.tipo, 'ENVIAR_EMAIL');
});

test('R3: renovacion en 5 dias + enganche cae a la mitad → CONTACTO_MANUAL (llamada), gana a R1/R2', () => {
  const socios = [socio({ id: 'a' })];
  // Frecuencia habitual 4x/semana en semanas 5-12 atrás; últimas 4 semanas solo 1 asistencia (cae mucho).
  const historicas = asistenciasHabituales('a', 1.75, 32, 30); // ~4/semana en ventana de 8 semanas antes de la última
  const reciente = [reserva({ socioId: 'a', estado: 'ASISTIDA', creadoEn: diasAntes(3) })];
  const suscripciones = [suscripcion({ socioId: 'a', planId: 'p1', fechaFin: diasAntes(-5) })];
  const snap = snapshot({ socios, reservas: [...historicas, ...reciente], suscripciones });
  const [c] = retencion.detectar(snap, memoriaVacia(), NOW);
  assert.ok(c);
  assert.equal(c.tipo, 'RECUPERAR_SOCIA');
  assert.equal(c.accion.tipo === 'CONTACTO_MANUAL' && c.accion.canal, 'LLAMADA');
  assert.equal(c.urgencia, 1);
  assert.equal(retencion.detectar(snap, memoriaVacia(), NOW).length, 1); // una sola candidata por socia
});

// R4 usa el score graduado de riesgoNoShowDeSocio (lib/no-show.ts), que pesa
// por la fecha de la CLASE (sesión), no por creadoEn — de ahí que las reservas
// referencien sesiones con `inicio` real en vez de solo variar `creadoEn`.
test('R4: patrón claro de no-shows recientes (score ALTO) → CONTACTO_MANUAL', () => {
  const socios = [socio({ id: 'a' })];
  const sesiones = [
    sesion({ id: 'ses-a', inicio: diasAntes(5) }),
    sesion({ id: 'ses-b', inicio: diasAntes(10) }),
    sesion({ id: 'ses-c', inicio: diasAntes(15) }),
    sesion({ id: 'ses-d', inicio: diasAntes(20) }),
  ];
  const reservas = [
    reserva({ socioId: 'a', estado: 'NO_ASISTIO', sesionId: 'ses-a' }),
    reserva({ socioId: 'a', estado: 'NO_ASISTIO', sesionId: 'ses-b' }),
    reserva({ socioId: 'a', estado: 'NO_ASISTIO', sesionId: 'ses-c' }),
    reserva({ socioId: 'a', estado: 'ASISTIDA', sesionId: 'ses-d' }),
  ];
  const snap = snapshot({ socios, sesiones, reservas });
  const [c] = retencion.detectar(snap, memoriaVacia(), NOW);
  assert.ok(c);
  assert.equal(c.tipo, 'RECUPERAR_SOCIA');
  assert.equal(c.datosUsados.noShows, 3);
  assert.equal(c.datosUsados.resueltas, 4);
});

test('R4: sin sesiones en el snapshot (fecha de clase desconocida) no dispara — no se inventa el dato', () => {
  const socios = [socio({ id: 'a' })];
  // Mismas reservas de arriba, pero SIN el array de sesiones: riesgoNoShowDeSocio
  // no puede resolver la fecha de clase y las omite → SIN_DATOS, no ALTO.
  const reservas = [
    reserva({ socioId: 'a', estado: 'NO_ASISTIO', sesionId: 'ses-a' }),
    reserva({ socioId: 'a', estado: 'NO_ASISTIO', sesionId: 'ses-b' }),
    reserva({ socioId: 'a', estado: 'NO_ASISTIO', sesionId: 'ses-c' }),
  ];
  const snap = snapshot({ socios, reservas });
  assert.equal(retencion.detectar(snap, memoriaVacia(), NOW).length, 0);
});

test('elegibilidad: cliente inactivo no genera candidatas', () => {
  const socios = [socio({ id: 'a', activo: false })];
  const reservas = asistenciasHabituales('a', 2, 24, 40);
  const snap = snapshot({ socios, reservas });
  assert.equal(retencion.detectar(snap, memoriaVacia(), NOW).length, 0);
});

test('elegibilidad: antiguedad menor a 30 dias no genera candidatas', () => {
  const socios = [socio({ id: 'a', fechaAlta: diasAntes(10) })];
  const reservas = asistenciasHabituales('a', 2, 24, 40);
  const snap = snapshot({ socios, reservas });
  assert.equal(retencion.detectar(snap, memoriaVacia(), NOW).length, 0);
});

test('elegibilidad: bono agotado (0 sesiones restantes) no genera candidatas', () => {
  const socios = [socio({ id: 'a' })];
  const suscripciones = [suscripcion({ socioId: 'a', planId: 'p1', sesionesRestantes: 0 })];
  const planes = [plan({ id: 'p1', tipo: 'BONO', sesiones: 10 })];
  const reservas = asistenciasHabituales('a', 2, 24, 40);
  const snap = snapshot({ socios, reservas, suscripciones, planesTarifa: planes });
  assert.equal(retencion.detectar(snap, memoriaVacia(), NOW).length, 0);
});

test('memoria: NO_OFRECER_DESCUENTOS baja la confianza de R2 (no puede ser ALTA)', () => {
  const socios = [socio({ id: 'a' })];
  const reservas = asistenciasHabituales('a', 2, 24, 40);
  const suscripciones = [suscripcion({ socioId: 'a', planId: 'p1', fechaFin: diasAntes(-10) })];
  const snap = snapshot({ socios, reservas, suscripciones });
  const memoria = memoriaCon([{
    id: 'h1', studioId: 'e1', socioId: 'a', clave: 'NO_OFRECER_DESCUENTOS', valor: {},
    nivel: 'LARGO', confianza: 'ALTA', origen: 'MANUAL', creadoPor: 'u1', evidencia: '', activa: true, expiraEn: null,
  }]);
  const [c] = retencion.detectar(snap, memoria, NOW);
  assert.ok(c);
  assert.equal(c.tipo, 'ENVIAR_REACTIVACION'); // el especialista aún la emite; el veto/degradación lo aplica memoria.ts (motor.ts)
  assert.notEqual(c.confianza.nivel, 'ALTA');
});

test('R5: baja sin renovar hace 10 días, con asistencias previas → RECUPERAR_SOCIA', () => {
  const socios = [socio({ id: 'a' })];
  const suscripciones = [suscripcion({ socioId: 'a', planId: 'p1', estado: 'EXPIRADA', fechaFin: diasAntes(10) })];
  const reservas = asistenciasHabituales('a', 3, 6, 20); // se enganchó antes de irse
  const snap = snapshot({ socios, reservas, suscripciones });
  const [c] = retencion.detectar(snap, memoriaVacia(), NOW);
  assert.ok(c);
  assert.equal(c.tipo, 'RECUPERAR_SOCIA');
  assert.equal(c.accion.tipo, 'CONTACTO_MANUAL');
  assert.equal(c.riesgo, 'PERDIDA');
  assert.equal(c.datosUsados.diasDesdeVencimiento, 10);
  assert.equal(c.confianza.nivel, 'ALTA'); // vencida reciente + sin contacto
});

test('R5: baja sin ninguna asistencia previa (alta fantasma) → sin candidata', () => {
  const socios = [socio({ id: 'a' })];
  const suscripciones = [suscripcion({ socioId: 'a', planId: 'p1', estado: 'EXPIRADA', fechaFin: diasAntes(10) })];
  const snap = snapshot({ socios, suscripciones }); // sin reservas ASISTIDA
  assert.equal(retencion.detectar(snap, memoriaVacia(), NOW).length, 0);
});

test('R5: baja demasiado antigua (>45 días) → sin candidata', () => {
  const socios = [socio({ id: 'a' })];
  const suscripciones = [suscripcion({ socioId: 'a', planId: 'p1', estado: 'EXPIRADA', fechaFin: diasAntes(60) })];
  const reservas = asistenciasHabituales('a', 3, 6, 65);
  const snap = snapshot({ socios, reservas, suscripciones });
  assert.equal(retencion.detectar(snap, memoriaVacia(), NOW).length, 0);
});

test('R5: con suscripción ACTIVA vigente no entra por la rama de baja (la cubren R1-R4)', () => {
  const socios = [socio({ id: 'a' })];
  // Activa vigente + histórico de asistencia estable reciente → ni R1-R4 ni R5.
  const reservas = asistenciasHabituales('a', 2, 12, 1);
  const snap = snapshot({ socios, reservas }); // suscripción ACTIVA por defecto
  const candidatas = retencion.detectar(snap, memoriaVacia(), NOW);
  assert.equal(candidatas.find(c => c.datosUsados.diasDesdeVencimiento !== undefined), undefined);
});

test('R7: 3 intentos de reserva fallidos en 14 días, cliente elegible sin otra señal → RIESGO_RESERVA_FALLIDA', () => {
  const socios = [socio({ id: 'a' })];
  const intentosFallidos = Array.from({ length: 3 }, (_, i) => ({
    id: `if-${i}`, socioId: 'a', sesionId: null, tipoClaseId: null, motivo: 'AFORO_LLENO_SIN_ESPERA', creadoEn: diasAntes(i + 1),
  }));
  const snap = snapshot({ socios, intentosFallidos });
  const [c] = retencion.detectar(snap, memoriaVacia(), NOW);
  assert.ok(c);
  assert.equal(c.tipo, 'RIESGO_RESERVA_FALLIDA');
  assert.equal(c.confianza.nivel, 'MEDIA');
  assert.equal(c.datosUsados.intentosFallidos, 3);
});

test('R7: 1 solo intento fallido → sin candidata (por debajo del suelo de emisión)', () => {
  const socios = [socio({ id: 'a' })];
  const intentosFallidos = [{ id: 'if-1', socioId: 'a', sesionId: null, tipoClaseId: null, motivo: 'SIN_PLAN', creadoEn: diasAntes(1) }];
  const snap = snapshot({ socios, intentosFallidos });
  assert.equal(retencion.detectar(snap, memoriaVacia(), NOW).length, 0);
});

test('R7: 2 intentos fallidos pero fuera de la ventana de 14 días → sin candidata', () => {
  const socios = [socio({ id: 'a' })];
  const intentosFallidos = [
    { id: 'if-1', socioId: 'a', sesionId: null, tipoClaseId: null, motivo: 'SIN_PLAN', creadoEn: diasAntes(20) },
    { id: 'if-2', socioId: 'a', sesionId: null, tipoClaseId: null, motivo: 'SIN_PLAN', creadoEn: diasAntes(25) },
  ];
  const snap = snapshot({ socios, intentosFallidos });
  assert.equal(retencion.detectar(snap, memoriaVacia(), NOW).length, 0);
});

test('R7: SIN suscripción activa (motivo SIN_PLAN), ≥30 días de antigüedad → RIESGO_RESERVA_FALLIDA (no la tapa la rama de R5)', () => {
  const socios = [socio({ id: 'a', fechaAlta: diasAntes(60) })];
  const intentosFallidos = [
    { id: 'if-1', socioId: 'a', sesionId: null, tipoClaseId: null, motivo: 'SIN_PLAN', creadoEn: diasAntes(1) },
    { id: 'if-2', socioId: 'a', sesionId: null, tipoClaseId: null, motivo: 'SIN_PLAN', creadoEn: diasAntes(2) },
  ];
  // Sin suscripciones en absoluto: la socia nunca tuvo plan (esElegible nunca
  // la alcanza), pero sigue intentando reservar sin conseguirlo.
  const snap = snapshot({ socios, suscripciones: [], intentosFallidos });
  const [c] = retencion.detectar(snap, memoriaVacia(), NOW);
  assert.ok(c);
  assert.equal(c.tipo, 'RIESGO_RESERVA_FALLIDA');
});

test('R7: SIN suscripción activa pero antigüedad < 30 días → sin candidata (la cubre ONBOARDING)', () => {
  const socios = [socio({ id: 'a', fechaAlta: diasAntes(10) })];
  const intentosFallidos = [
    { id: 'if-1', socioId: 'a', sesionId: null, tipoClaseId: null, motivo: 'SIN_PLAN', creadoEn: diasAntes(1) },
    { id: 'if-2', socioId: 'a', sesionId: null, tipoClaseId: null, motivo: 'SIN_PLAN', creadoEn: diasAntes(2) },
  ];
  const snap = snapshot({ socios, suscripciones: [], intentosFallidos });
  assert.equal(retencion.detectar(snap, memoriaVacia(), NOW).length, 0);
});

test('silencio: estudio sin datos suficientes no genera candidatas (ni error)', () => {
  const socios = [socio({ id: 'a' })];
  const snap = snapshot({ socios });
  assert.equal(retencion.detectar(snap, memoriaVacia(), NOW).length, 0);
});

test('plaza fija: no propone recuperar a quien vino ayer, aunque reservara hace meses y renueve esta semana', () => {
  // Una clase por semana, todas reservadas el mismo día hace 85: con la fecha de la reserva
  // salían «Lleva 85 días sin venir» (R2/R6) y «este mes ha venido la mitad» (R3).
  const dias = [78, 71, 64, 57, 50, 43, 36, 29, 22, 15, 8, 1];
  const sesiones = dias.map(d => sesion({ id: `pf-${d}`, inicio: diasAntes(d) }));
  const reservas = sesiones.map(se => reserva({ socioId: 'a', estado: 'ASISTIDA', sesionId: se.id, creadoEn: diasAntes(85) }));
  for (const fechaFin of [diasAntes(-5), diasAntes(-25), null]) {
    const snap = snapshot({ socios: [socio({ id: 'a' })], sesiones, reservas, suscripciones: [suscripcion({ socioId: 'a', planId: 'p1', fechaFin })] });
    assert.deepEqual(retencion.detectar(snap, memoriaVacia(), NOW), [], `fin ${fechaFin}`);
  }
});

test('plaza fija: a quien dejó de venir de verdad sí se la detecta, con los días de su última clase', () => {
  const dias = [81, 74, 67, 60, 53, 46, 39, 32, 25];
  const sesiones = dias.map(d => sesion({ id: `pf-${d}`, inicio: diasAntes(d) }));
  const reservas = sesiones.map(se => reserva({ socioId: 'a', estado: 'ASISTIDA', sesionId: se.id, creadoEn: diasAntes(88) }));
  const [c] = retencion.detectar(snapshot({ socios: [socio({ id: 'a' })], sesiones, reservas }), memoriaVacia(), NOW);
  assert.equal(c?.tipo, 'RECUPERAR_SOCIA');
  assert.equal(c?.datosUsados.diasSinVenir, 25);
});
