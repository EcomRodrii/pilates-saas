// Tests del motor de automatizaciones (el diferenciador). Runner nativo de Node.
// Blindan que la optimización P0-19 (índices compartidos + ventana) no cambia
// qué candidatos se detectan.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AutomationRule, AutomationLog, AutomationLogHistoricoIndice, Socio, Reserva, Sesion, TipoClase, Recibo, Suscripcion, PlanTarifa } from '@/lib/types';
import { minimizarSocios } from '../socios/minimizar-socio.ts';
import { computeAutomationCandidatos, loCobraElSistemaSolo, type AutomationEngineInput } from './automation-engine.ts';
import { idsDeCopiasIdenticas } from './reglas-identicas.ts';

const NOW = new Date('2026-07-10T12:00:00.000Z');
const diasAntes = (n: number) => new Date(NOW.getTime() - n * 86400000).toISOString();

let n = 0;
function socio(p: Partial<Socio> & Pick<Socio, 'id'>): Socio {
  return { studioId: 'e1', nombre: 'A', apellidos: 'B', email: 'a@b.c', telefono: null, nif: null, fechaAlta: '2026-01-01', activo: true, ...p };
}
function reserva(p: Partial<Reserva> & Pick<Reserva, 'socioId' | 'sesionId' | 'estado'>): Reserva {
  return { id: `res-${++n}`, studioId: 'e1', spotId: null, posicionEspera: null, ofertaExpiraEn: null, checkInEn: null, creadoEn: diasAntes(1), ...p };
}
function sesion(p: Partial<Sesion> & Pick<Sesion, 'id' | 'inicio'>): Sesion {
  return { studioId: 'e1', tipoClaseId: 'tc1', salaId: 's1', instructorId: 'i1', fin: p.inicio, aforoMaximo: 8, cancelada: false, notas: null, precioPuntual: null, ...p };
}
const tipo: TipoClase = { id: 'tc1', studioId: 'e1', nombre: 'Reformer', color: '#000', duracionMinutos: 60, descripcion: '', nivel: 'TODOS', fotoUrl: null, logoUrl: null, ventanaCancelacionHoras: null, reservaExigirPlan: null, reservaVentanaMinimaMinutos: null, reservaAntelacionMaximaDias: null, permiteListaEspera: null, requiereAprobacion: null, listaEsperaPlazoAceptacionMinutos: null, minimoAsistentesPorClase: null, penalizacionImporteEur: null, especialidadNetwork: null, esOnline: false, aforoPorDefecto: null, requiereAutorizacion: false };
function rule(p: Partial<AutomationRule> & Pick<AutomationRule, 'trigger'>): AutomationRule {
  return { id: `rule-${p.trigger}`, studioId: 'e1', nombre: 'R', descripcion: '', icono: '', condicion: {}, pasos: [], activa: true, ejecutadaVeces: 0, ultimaEjecucion: null, creadaEn: '2026-01-01', ...p };
}
function log(p: Partial<AutomationLog> & Pick<AutomationLog, 'ruleId' | 'resultado'>): AutomationLog {
  return { id: `log-${++n}`, studioId: 'e1', automatizacionId: null, ruleName: 'R', socioId: null, socioNombre: null, pasoIndex: 0, accion: 'ENVIAR_EMAIL', detalle: '', ejecutadoEn: diasAntes(1), proximaAccionEn: null, ...p };
}
// Fila del índice "de por vida" (AU-3) — mismo contrato que `log`, pero sin
// fecha: solo lo que usan los checks sin ventana (BONO_SESIONES_BAJAS/NUEVA_SOCIA).
function logHistorico(p: Partial<AutomationLogHistoricoIndice> & Pick<AutomationLogHistoricoIndice, 'ruleId' | 'resultado'>): AutomationLogHistoricoIndice {
  return { automatizacionId: null, socioId: null, accion: 'ENVIAR_EMAIL', ...p };
}
function recibo(p: Partial<Recibo> & Pick<Recibo, 'socioId' | 'estado'>): Recibo {
  return {
    id: `rec-${++n}`, studioId: 'e1', suscripcionId: null, concepto: 'Mensualidad', importe: 50,
    fechaVencimiento: diasAntes(0), fechaCobro: null, fechaDevolucion: null, intentosReintento: 0, ...p,
  };
}
function suscripcion(p: Partial<Suscripcion> & Pick<Suscripcion, 'socioId' | 'planId'>): Suscripcion {
  return {
    id: `sus-${++n}`, studioId: 'e1', estado: 'ACTIVA', fechaInicio: diasAntes(30), fechaFin: null,
    sesionesRestantes: null, stripeSubscriptionId: null, ...p,
  };
}
function planTarifa(p: Partial<PlanTarifa> & Pick<PlanTarifa, 'id' | 'tipo'>): PlanTarifa {
  return { studioId: 'e1', nombre: 'Plan', descripcion: null, precio: 50, sesiones: null, validezDias: null, limiteSemanal: null, activo: true, ...p };
}
// Clases por los días que hace que se dieron. Se reservaron TODAS de golpe hace 60
// (plaza fija): la ausencia se cuenta desde la clase, nunca desde la reserva.
const RESERVADA = diasAntes(60);
const CLASES = [3, 5, 10, 14, 25, 30].map(d => sesion({ id: `hace-${d}`, inicio: diasAntes(d) }));
const TEXTO_CONSENTIMIENTO_TEST = 'texto-vigente-test';
// Por defecto, cada socia que el test provea YA tiene consentimiento vigente
// (I-5) — así los tests existentes de AUSENCIA_DIAS/NUEVA_SOCIA no tienen que
// saber nada de consentimiento salvo los que prueban el guard explícitamente
// (esos pasan su propio `consentimientosMarketing`).
function input(over: Partial<AutomationEngineInput>): AutomationEngineInput {
  const socios = over.socios ?? [];
  return {
    automationRules: [], automationLogs: [], automationLogsHistorico: [], socios: [], reservas: [], recibos: [] as Recibo[], sesiones: CLASES, tiposClase: [tipo],
    suscripciones: [], planesTarifa: [],
    consentimientosMarketing: new Map(socios.map(s => [s.id, TEXTO_CONSENTIMIENTO_TEST])),
    textoConsentimientoVigente: TEXTO_CONSENTIMIENTO_TEST,
    ...over,
  };
}

// Inngest solo guarda la ficha minimizada de la socia (lib/socios/minimizar-socio.ts): el motor debe dar EXACTAMENTE
// los mismos candidatos con la ficha completa y con la minimizada.
test('minimizar la ficha de la socia no cambia los candidatos del motor', () => {
  const r = rule({ trigger: 'AUSENCIA_DIAS', condicion: { dias: 7, diasCritico: 21 } });
  const completa = socio({
    id: 'a', nif: '00000000T', direccion: 'Calle Falsa 1', camposExtra: { alergia: 'x' }, fotoUrl: 'f.png', avatar: 'a.png',
    aceptacionContrato: { fecha: '2026-01-01', versionTexto: 't', registradoPor: 'u' } as Socio['aceptacionContrato'],
    consentimientoSalud: { fecha: '2026-01-01', registradoPor: 'u' }, usuario: 'ana', origenLead: 'ig', objetivoClasesMes: 8,
  });
  const res = reserva({ socioId: 'a', sesionId: 'hace-10', estado: 'ASISTIDA', creadoEn: RESERVADA });
  const conCompleta = computeAutomationCandidatos(input({ automationRules: [r], socios: [completa], reservas: [res] }), NOW);
  const conMinima = computeAutomationCandidatos(input({ automationRules: [r], socios: minimizarSocios([completa]), reservas: [res] }), NOW);
  assert.equal(conCompleta.length, 1);
  const sinFicha = (cs: typeof conCompleta) => cs.map(({ socio, ...resto }) => ({ ...resto, socioId: socio?.id, nombre: socio?.nombre, email: socio?.email }));
  assert.deepEqual(sinFicha(conMinima), sinFicha(conCompleta));
});

// ── AUSENCIA_DIAS ─────────────────────────────────────────────────────────────
test('AUSENCIA_DIAS: cliente con última asistencia hace 10d → recordatorio (ENVIAR_EMAIL)', () => {
  const r = rule({ trigger: 'AUSENCIA_DIAS', condicion: { dias: 7, diasCritico: 21 } });
  const s = socio({ id: 'a' });
  const res = reserva({ socioId: 'a', sesionId: 'hace-10', estado: 'ASISTIDA', creadoEn: RESERVADA });
  const c = computeAutomationCandidatos(input({ automationRules: [r], socios: [s], reservas: [res] }), NOW);
  assert.equal(c.length, 1);
  assert.equal(c[0].accion, 'ENVIAR_EMAIL');
  assert.equal(c[0].socio?.id, 'a');
  // ENVIAR_EMAIL se manda tal cual: debe llevar mensajeCliente, nunca notaInterna.
  assert.ok(c[0].mensajeCliente, 'ENVIAR_EMAIL debe traer mensajeCliente');
  assert.equal(c[0].notaInterna, undefined);
  // I-5: es un re-enganche comercial de verdad, y por tanto exige consentimiento.
  assert.equal(c[0].comercial, true);
});

// I-5 (auditoría 19-ago): el ENVIAR_EMAIL de re-enganche es COMERCIAL — sin
// consentimiento vigente no debe generarse candidato en absoluto (ni
// intentarlo ni loguear un fallo), igual criterio que ya aplica el motor de
// marketing (marketing-automation-engine.ts).
test('AUSENCIA_DIAS: cliente sin consentimiento de marketing vigente → sin candidato', () => {
  const r = rule({ trigger: 'AUSENCIA_DIAS', condicion: { dias: 7, diasCritico: 21 } });
  const s = socio({ id: 'a' });
  const res = reserva({ socioId: 'a', sesionId: 'hace-10', estado: 'ASISTIDA', creadoEn: RESERVADA });
  const c = computeAutomationCandidatos(
    input({ automationRules: [r], socios: [s], reservas: [res], consentimientosMarketing: new Map() }),
    NOW,
  );
  assert.equal(c.length, 0);
});

test('AUSENCIA_DIAS: consentimiento guardado pero con un texto DISTINTO al vigente → sin candidato', () => {
  // El texto legal cambió desde que la socia aceptó — mismo criterio que
  // AceptacionContrato.versionTexto: deja de contar como vigente.
  const r = rule({ trigger: 'AUSENCIA_DIAS', condicion: { dias: 7, diasCritico: 21 } });
  const s = socio({ id: 'a' });
  const res = reserva({ socioId: 'a', sesionId: 'hace-10', estado: 'ASISTIDA', creadoEn: RESERVADA });
  const c = computeAutomationCandidatos(
    input({
      automationRules: [r], socios: [s], reservas: [res],
      consentimientosMarketing: new Map([['a', 'un texto legal antiguo, ya no vigente']]),
    }),
    NOW,
  );
  assert.equal(c.length, 0);
});

test('AUSENCIA_DIAS: hace 25d (>= crítico) → OFRECER_DESCUENTO', () => {
  const r = rule({ trigger: 'AUSENCIA_DIAS', condicion: { dias: 7, diasCritico: 21, descuentoPct: 15 } });
  const s = socio({ id: 'a' });
  const res = reserva({ socioId: 'a', sesionId: 'hace-25', estado: 'ASISTIDA', creadoEn: RESERVADA });
  const c = computeAutomationCandidatos(input({ automationRules: [r], socios: [s], reservas: [res] }), NOW);
  assert.equal(c.length, 1);
  assert.equal(c[0].accion, 'OFRECER_DESCUENTO');
  // OFRECER_DESCUENTO requiere aprobación humana: la nota es SIEMPRE interna
  // (para la propietaria) — nunca debe traer mensajeCliente ya listo, porque
  // ese texto lo redacta aparte lib/inngest/automatizaciones.ts antes de
  // poder enviarse (regresión del bug: la nota interna llegando a la socia).
  assert.ok(c[0].notaInterna, 'OFRECER_DESCUENTO debe traer notaInterna');
  assert.equal(c[0].mensajeCliente, undefined);
});

test('AUSENCIA_DIAS: reciente (3d < umbral), inactiva, y sin asistencias → sin candidatos', () => {
  const r = rule({ trigger: 'AUSENCIA_DIAS', condicion: { dias: 7 } });
  const socios = [
    socio({ id: 'reciente' }),
    socio({ id: 'inactiva', activo: false }),
    socio({ id: 'sinasist' }),
  ];
  const reservas = [
    reserva({ socioId: 'reciente', sesionId: 'hace-3', estado: 'ASISTIDA', creadoEn: RESERVADA }),
    reserva({ socioId: 'inactiva', sesionId: 'hace-30', estado: 'ASISTIDA', creadoEn: RESERVADA }),
  ];
  const c = computeAutomationCandidatos(input({ automationRules: [r], socios, reservas }), NOW);
  assert.equal(c.length, 0);
});

test('AUSENCIA_DIAS: NO reenvía si ya hay un ENVIAR_EMAIL ejecutado (A-11)', () => {
  const r = rule({ trigger: 'AUSENCIA_DIAS', condicion: { dias: 7 } });
  const s = socio({ id: 'a' });
  const res = reserva({ socioId: 'a', sesionId: 'hace-10', estado: 'ASISTIDA', creadoEn: RESERVADA });
  // 'EJECUTADO' es lo que escriben AMBOS caminos de ejecución (antes se
  // deduplicaba por 'ESPERANDO', que nunca se persiste → reenvío diario).
  const l = log({ ruleId: r.id, socioId: 'a', accion: 'ENVIAR_EMAIL', resultado: 'EJECUTADO' });
  const c = computeAutomationCandidatos(input({ automationRules: [r], socios: [s], reservas: [res], automationLogs: [l] }), NOW);
  assert.equal(c.length, 0);
});

test('AUSENCIA_DIAS: SÍ reintenta si el último envío FALLÓ', () => {
  const r = rule({ trigger: 'AUSENCIA_DIAS', condicion: { dias: 7 } });
  const s = socio({ id: 'a' });
  const res = reserva({ socioId: 'a', sesionId: 'hace-10', estado: 'ASISTIDA', creadoEn: RESERVADA });
  const l = log({ ruleId: r.id, socioId: 'a', accion: 'ENVIAR_EMAIL', resultado: 'FALLIDO' });
  const c = computeAutomationCandidatos(input({ automationRules: [r], socios: [s], reservas: [res], automationLogs: [l] }), NOW);
  assert.equal(c.length, 1);
  assert.equal(c[0].accion, 'ENVIAR_EMAIL');
});

test('AUSENCIA_DIAS: plaza fija reservada hace 60 días que vino hace 3 → no se le escribe', () => {
  const r = rule({ trigger: 'AUSENCIA_DIAS', condicion: { dias: 7, diasCheckin: 14, diasCritico: 25 } });
  const s = socio({ id: 'a' });
  const reservas = [30, 25, 14, 10, 3].map(d => reserva({ socioId: 'a', sesionId: `hace-${d}`, estado: 'ASISTIDA', creadoEn: RESERVADA }));
  assert.deepEqual(computeAutomationCandidatos(input({ automationRules: [r], socios: [s], reservas }), NOW), []);
});

test('AUSENCIA_DIAS: a quien trae su última clase importada no se le escribe ni se propone oferta (ver inactividad-importada.test.ts)', () => {
  const r = rule({ trigger: 'AUSENCIA_DIAS', condicion: { dias: 7, diasCheckin: 14, diasCritico: 25 } });
  const con = (creadoEn: string) => computeAutomationCandidatos(input({
    automationRules: [r], socios: [socio({ id: 'a' })],
    reservas: [reserva({ socioId: 'a', sesionId: 'hace-30', estado: 'ASISTIDA', creadoEn })],
  }), NOW);
  assert.deepEqual(con(diasAntes(0)), []);
  assert.equal(con(RESERVADA)[0]?.accion, 'OFRECER_DESCUENTO');
});

// ── Dedup CRUZADO con INACTIVIDAD_30D (motor de marketing) ────────────────────
// docs/marketing-solape-motores-diseno.md §2: los dos motores comparten
// automation_logs, marcados con el prefijo [INACTIVIDAD] en `detalle`.
test('AUSENCIA_DIAS: NO dispara si INACTIVIDAD_30D (motor de marketing) ya avisó hace <72h', () => {
  const r = rule({ trigger: 'AUSENCIA_DIAS', condicion: { dias: 7 } });
  const s = socio({ id: 'a' });
  const res = reserva({ socioId: 'a', sesionId: 'hace-10', estado: 'ASISTIDA', creadoEn: RESERVADA });
  // Log del OTRO motor: sin ruleId, con automatizacionId — igual que escribe
  // procesarCandidatoMkt — y marcado con el prefijo compartido.
  const l = log({
    ruleId: null, automatizacionId: 'auto-inactividad', socioId: 'a',
    accion: 'ENVIAR_EMAIL', resultado: 'EJECUTADO',
    detalle: '[INACTIVIDAD] Email enviado a a@b.c: "Te echamos de menos"',
    ejecutadoEn: diasAntes(0),
  });
  const c = computeAutomationCandidatos(input({ automationRules: [r], socios: [s], reservas: [res], automationLogs: [l] }), NOW);
  assert.equal(c.length, 0, 'el motor clásico no debe pisar un aviso de inactividad reciente del motor de marketing');
});

test('AUSENCIA_DIAS: SÍ dispara si el aviso de inactividad cruzado es antiguo (>72h)', () => {
  const r = rule({ trigger: 'AUSENCIA_DIAS', condicion: { dias: 7 } });
  const s = socio({ id: 'a' });
  const res = reserva({ socioId: 'a', sesionId: 'hace-10', estado: 'ASISTIDA', creadoEn: RESERVADA });
  const l = log({
    ruleId: null, automatizacionId: 'auto-inactividad', socioId: 'a',
    accion: 'ENVIAR_EMAIL', resultado: 'EJECUTADO',
    detalle: '[INACTIVIDAD] Email enviado a a@b.c: "Te echamos de menos"',
    ejecutadoEn: diasAntes(10), // fuera de la ventana de gracia de 72h
  });
  const c = computeAutomationCandidatos(input({ automationRules: [r], socios: [s], reservas: [res], automationLogs: [l] }), NOW);
  assert.equal(c.length, 1, 'pasada la ventana de gracia, las dos secuencias pueden convivir (caso de uso legítimo)');
});

// ── CLASE_LLENA_RECURRENTE ────────────────────────────────────────────────────
// Franja: mismos día/hora/tipo, 3 semanas seguidas. inicio a la misma hora local.
function slot(diasAtras: number): Sesion {
  // 08:00 UTC en semanas consecutivas (mismo getDay/getHours).
  const d = new Date(NOW.getTime() - diasAtras * 86400000);
  d.setUTCHours(8, 0, 0, 0);
  return sesion({ id: `ses-${diasAtras}`, inicio: d.toISOString(), aforoMaximo: 8 });
}

test('CLASE_LLENA_RECURRENTE: 3 semanas seguidas llenas → NOTIFICAR_ADMIN', () => {
  const r = rule({ trigger: 'CLASE_LLENA_RECURRENTE', condicion: { semanasConsecutivas: 3, ocupacionMinima: 0.95 } });
  const sesiones = [slot(7), slot(14), slot(21)]; // 3 semanas
  // 8/8 en cada una.
  const reservas = sesiones.flatMap(se =>
    Array.from({ length: 8 }, (_, i) => reserva({ socioId: `soc${i}`, sesionId: se.id, estado: 'CONFIRMADA' })));
  const c = computeAutomationCandidatos(input({ automationRules: [r], sesiones, reservas }), NOW);
  assert.equal(c.length, 1);
  assert.equal(c[0].accion, 'NOTIFICAR_ADMIN');
  // Insight sin cliente asociado: nota interna sí, mensajeCliente nunca.
  assert.ok(c[0].notaInterna, 'NOTIFICAR_ADMIN debe traer notaInterna');
  assert.equal(c[0].mensajeCliente, undefined);
});

test('CLASE_LLENA_RECURRENTE: una semana no llena → sin candidato', () => {
  const r = rule({ trigger: 'CLASE_LLENA_RECURRENTE', condicion: { semanasConsecutivas: 3, ocupacionMinima: 0.95 } });
  const sesiones = [slot(7), slot(14), slot(21)];
  const reservas = [
    ...Array.from({ length: 8 }, (_, i) => reserva({ socioId: `a${i}`, sesionId: 'ses-7', estado: 'CONFIRMADA' })),
    ...Array.from({ length: 8 }, (_, i) => reserva({ socioId: `b${i}`, sesionId: 'ses-14', estado: 'CONFIRMADA' })),
    ...Array.from({ length: 4 }, (_, i) => reserva({ socioId: `c${i}`, sesionId: 'ses-21', estado: 'CONFIRMADA' })), // 4/8
  ];
  const c = computeAutomationCandidatos(input({ automationRules: [r], sesiones, reservas }), NOW);
  assert.equal(c.length, 0);
});

test('CLASE_LLENA_RECURRENTE: sesiones fuera de la ventana no cuentan (P0-19)', () => {
  const r = rule({ trigger: 'CLASE_LLENA_RECURRENTE', condicion: { semanasConsecutivas: 3, ocupacionMinima: 0.95 } });
  // 3 llenas pero muy antiguas (fuera de (3+3) semanas = 42 días): 60/67/74 días.
  const sesiones = [slot(60), slot(67), slot(74)];
  const reservas = sesiones.flatMap(se =>
    Array.from({ length: 8 }, (_, i) => reserva({ socioId: `s${se.id}${i}`, sesionId: se.id, estado: 'CONFIRMADA' })));
  const c = computeAutomationCandidatos(input({ automationRules: [r], sesiones, reservas }), NOW);
  assert.equal(c.length, 0);
});

// ── AUSENCIA_DIAS: paso intermedio + dedup por episodio ───────────────────────
test('AUSENCIA_DIAS: 14d (entre umbral y check-in) → check-in, SIN oferta', () => {
  const r = rule({ trigger: 'AUSENCIA_DIAS', condicion: { dias: 7, diasCheckin: 14, diasCritico: 25 } });
  const s = socio({ id: 'a' });
  const res = reserva({ socioId: 'a', sesionId: 'hace-14', estado: 'ASISTIDA', creadoEn: RESERVADA });
  const c = computeAutomationCandidatos(input({ automationRules: [r], socios: [s], reservas: [res] }), NOW);
  assert.equal(c.length, 1);
  assert.equal(c[0].accion, 'ENVIAR_EMAIL');
  assert.match(c[0].mensajeCliente ?? '', /todo bien|molestia/i);
});

test('AUSENCIA_DIAS: episodio nuevo tras volver → SÍ vuelve a avisar (no "una vez en la vida")', () => {
  const r = rule({ trigger: 'AUSENCIA_DIAS', condicion: { dias: 7, diasCheckin: 14, diasCritico: 25 } });
  const s = socio({ id: 'a' });
  // Primera racha, ya resuelta: aviso de hace 20 días.
  const logAntiguo = log({ ruleId: r.id, socioId: 'a', accion: 'ENVIAR_EMAIL', resultado: 'EJECUTADO', ejecutadoEn: diasAntes(20) });
  // Volvió a asistir hace 10 días (después del aviso antiguo) — nueva racha empieza ahí.
  const res = reserva({ socioId: 'a', sesionId: 'hace-10', estado: 'ASISTIDA', creadoEn: RESERVADA });
  const c = computeAutomationCandidatos(input({ automationRules: [r], socios: [s], reservas: [res], automationLogs: [logAntiguo] }), NOW);
  assert.equal(c.length, 1, 'debe generar un aviso nuevo para la nueva racha, no quedar bloqueado por el log antiguo');
  assert.equal(c[0].accion, 'ENVIAR_EMAIL');
});

// ── PAGO_PENDIENTE_DIAS: escalada ──────────────────────────────────────────────
test('PAGO_PENDIENTE_DIAS: 3d sin tarjeta → primer aviso', () => {
  const r = rule({ trigger: 'PAGO_PENDIENTE_DIAS', condicion: { dias: 3, diasSegundo: 8, diasEscalada: 15 } });
  const s = socio({ id: 'a', stripeCustomerId: null, stripePaymentMethodId: null });
  const rec = recibo({ socioId: 'a', estado: 'PENDIENTE', fechaVencimiento: diasAntes(3) });
  const c = computeAutomationCandidatos(input({ automationRules: [r], socios: [s], recibos: [rec] }), NOW);
  assert.equal(c.length, 1);
  assert.equal(c[0].accion, 'ENVIAR_EMAIL');
  assert.match(c[0].mensajeCliente ?? '', /tienes un pago pendiente/i);
});

test('PAGO_PENDIENTE_DIAS: 8d con el primer aviso ya mandado → segundo aviso, no repite el primero', () => {
  const r = rule({ trigger: 'PAGO_PENDIENTE_DIAS', condicion: { dias: 3, diasSegundo: 8, diasEscalada: 15 } });
  const s = socio({ id: 'a', stripeCustomerId: null, stripePaymentMethodId: null });
  const rec = recibo({ socioId: 'a', estado: 'PENDIENTE', fechaVencimiento: diasAntes(8) });
  const logPrimero = log({
    ruleId: r.id, socioId: 'a', accion: 'ENVIAR_EMAIL', resultado: 'EJECUTADO', reciboId: rec.id,
    detalle: 'Email enviado a a@b.c: "Tienes un pago pendiente"',
  });
  const c = computeAutomationCandidatos(input({ automationRules: [r], socios: [s], recibos: [rec], automationLogs: [logPrimero] }), NOW);
  assert.equal(c.length, 1);
  assert.match(c[0].mensajeCliente ?? '', /segundo aviso|sigue pendiente/i);
});

test('PAGO_PENDIENTE_DIAS: 15d sin tarjeta → escalada a NOTIFICAR_ADMIN, no más emails', () => {
  const r = rule({ trigger: 'PAGO_PENDIENTE_DIAS', condicion: { dias: 3, diasSegundo: 8, diasEscalada: 15 } });
  const s = socio({ id: 'a', stripeCustomerId: null, stripePaymentMethodId: null });
  const rec = recibo({ socioId: 'a', estado: 'PENDIENTE', fechaVencimiento: diasAntes(15) });
  const c = computeAutomationCandidatos(input({ automationRules: [r], socios: [s], recibos: [rec] }), NOW);
  assert.equal(c.length, 1);
  assert.equal(c[0].accion, 'NOTIFICAR_ADMIN');
  assert.equal(c[0].mensajeCliente, undefined);
});

// ── CLASE_MANANA: canal según teléfono ─────────────────────────────────────────
function mananaSlot(): Sesion {
  const d = new Date(NOW.getTime() + 20 * 3600000); // ~mañana
  return sesion({ id: 'ses-manana', inicio: d.toISOString() });
}

test('CLASE_MANANA: cliente con teléfono → ENVIAR_WHATSAPP', () => {
  const r = rule({ trigger: 'CLASE_MANANA', condicion: {} });
  const s = socio({ id: 'a', telefono: '+34600000000' });
  const se = mananaSlot();
  const res = reserva({ socioId: 'a', sesionId: se.id, estado: 'CONFIRMADA' });
  const c = computeAutomationCandidatos(input({ automationRules: [r], socios: [s], sesiones: [se], reservas: [res] }), NOW);
  assert.equal(c.length, 1);
  assert.equal(c[0].accion, 'ENVIAR_WHATSAPP');
});

test('CLASE_MANANA: cliente sin teléfono → ENVIAR_EMAIL', () => {
  const r = rule({ trigger: 'CLASE_MANANA', condicion: {} });
  const s = socio({ id: 'a', telefono: null });
  const se = mananaSlot();
  const res = reserva({ socioId: 'a', sesionId: se.id, estado: 'CONFIRMADA' });
  const c = computeAutomationCandidatos(input({ automationRules: [r], socios: [s], sesiones: [se], reservas: [res] }), NOW);
  assert.equal(c.length, 1);
  assert.equal(c[0].accion, 'ENVIAR_EMAIL');
});

// ── BONO_SESIONES_BAJAS: cross-sell ────────────────────────────────────────────
test('BONO_SESIONES_BAJAS: 3 bonos seguidos + sin sesiones + hay plan mensual → PROPONER_PLAN', () => {
  const r = rule({ trigger: 'BONO_SESIONES_BAJAS', condicion: { comprasSeguidas: 3 } });
  const s = socio({ id: 'a' });
  const bono = planTarifa({ id: 'plan-bono', tipo: 'BONO', nombre: 'Bono 10' });
  const mensual = planTarifa({ id: 'plan-mensual', tipo: 'MENSUAL', nombre: 'Ilimitado', precio: 79 });
  const subs = [
    suscripcion({ socioId: 'a', planId: 'plan-bono', estado: 'ACTIVA', sesionesRestantes: 0, fechaInicio: diasAntes(1) }),
    suscripcion({ socioId: 'a', planId: 'plan-bono', estado: 'CANCELADA', sesionesRestantes: 0, fechaInicio: diasAntes(30) }),
    suscripcion({ socioId: 'a', planId: 'plan-bono', estado: 'CANCELADA', sesionesRestantes: 0, fechaInicio: diasAntes(60) }),
  ];
  const c = computeAutomationCandidatos(input({ automationRules: [r], socios: [s], suscripciones: subs, planesTarifa: [bono, mensual] }), NOW);
  assert.equal(c.length, 1);
  assert.equal(c[0].accion, 'PROPONER_PLAN');
  assert.equal(c[0].contextoIA?.planSugerido, 'Ilimitado');
});

// AU-3 (auditoría 22-sep-2026): antes esta dedup vivía sobre `automationLogs`,
// que llega ACOTADO a una ventana de tiempo (fetchCriticalStudioDataCon) — un
// PROPONER_PLAN de hace más de esa ventana se caía del array y la propuesta se
// repetía. `automationLogs` aquí SOLO trae ruido de OTRA regla/socia (simula
// las cientos de filas que se cuelan entre medias en un estudio real); el
// único log real de esta regla vive SOLO en `automationLogsHistorico`.
test('BONO_SESIONES_BAJAS: ya propuesto hace tiempo (fuera de la ventana de automationLogs) → no se repite (AU-3)', () => {
  const r = rule({ trigger: 'BONO_SESIONES_BAJAS', condicion: { comprasSeguidas: 3 } });
  const s = socio({ id: 'a' });
  const bono = planTarifa({ id: 'plan-bono', tipo: 'BONO', nombre: 'Bono 10' });
  const mensual = planTarifa({ id: 'plan-mensual', tipo: 'MENSUAL', nombre: 'Ilimitado', precio: 79 });
  const subs = [
    suscripcion({ socioId: 'a', planId: 'plan-bono', estado: 'ACTIVA', sesionesRestantes: 0, fechaInicio: diasAntes(1) }),
    suscripcion({ socioId: 'a', planId: 'plan-bono', estado: 'CANCELADA', sesionesRestantes: 0, fechaInicio: diasAntes(30) }),
    suscripcion({ socioId: 'a', planId: 'plan-bono', estado: 'CANCELADA', sesionesRestantes: 0, fechaInicio: diasAntes(60) }),
  ];
  const ruidoDeOtraRegla = Array.from({ length: 20 }, () => log({ ruleId: 'otra-regla', socioId: 'a', resultado: 'EJECUTADO' }));
  const c = computeAutomationCandidatos(input({
    automationRules: [r], socios: [s], suscripciones: subs, planesTarifa: [bono, mensual],
    automationLogs: ruidoDeOtraRegla, // el log real de esta regla NO está aquí
    automationLogsHistorico: [logHistorico({ ruleId: r.id, socioId: 'a', accion: 'PROPONER_PLAN', resultado: 'EJECUTADO' })],
  }), NOW);
  assert.equal(c.length, 0);
});

test('BONO_SESIONES_BAJAS: sin plan mensual en la casa → sin candidato (nada que proponer)', () => {
  const r = rule({ trigger: 'BONO_SESIONES_BAJAS', condicion: { comprasSeguidas: 3 } });
  const s = socio({ id: 'a' });
  const bono = planTarifa({ id: 'plan-bono', tipo: 'BONO', nombre: 'Bono 10' });
  const subs = [
    suscripcion({ socioId: 'a', planId: 'plan-bono', estado: 'ACTIVA', sesionesRestantes: 0, fechaInicio: diasAntes(1) }),
    suscripcion({ socioId: 'a', planId: 'plan-bono', estado: 'CANCELADA', sesionesRestantes: 0, fechaInicio: diasAntes(30) }),
    suscripcion({ socioId: 'a', planId: 'plan-bono', estado: 'CANCELADA', sesionesRestantes: 0, fechaInicio: diasAntes(60) }),
  ];
  const c = computeAutomationCandidatos(input({ automationRules: [r], socios: [s], suscripciones: subs, planesTarifa: [bono] }), NOW);
  assert.equal(c.length, 0);
});

// ── NUEVA_SOCIA: seguimiento de onboarding ─────────────────────────────────────
test('NUEVA_SOCIA: alta hace 3 días, sin reservar → ENVIAR_EMAIL suave', () => {
  const r = rule({ trigger: 'NUEVA_SOCIA', condicion: { diasSinReservar: 2, diasSinAsistir: 10 } });
  const s = socio({ id: 'a', fechaAlta: diasAntes(3) });
  const c = computeAutomationCandidatos(input({ automationRules: [r], socios: [s] }), NOW);
  assert.equal(c.length, 1);
  assert.equal(c[0].accion, 'ENVIAR_EMAIL');
  assert.match(c[0].mensajeCliente ?? '', /horarios/i);
  // I-5: mismo criterio que AUSENCIA_DIAS — es una invitación a comprar/reservar.
  assert.equal(c[0].comercial, true);
});

test('NUEVA_SOCIA: alta hace 3 días, sin consentimiento vigente → sin candidato (el NOTIFICAR_ADMIN de otras ramas no exige consentimiento)', () => {
  const r = rule({ trigger: 'NUEVA_SOCIA', condicion: { diasSinReservar: 2, diasSinAsistir: 10 } });
  const s = socio({ id: 'a', fechaAlta: diasAntes(3) });
  const c = computeAutomationCandidatos(
    input({ automationRules: [r], socios: [s], consentimientosMarketing: new Map() }),
    NOW,
  );
  assert.equal(c.length, 0);
});

test('NUEVA_SOCIA: alta hace 10 días, nunca asistió → NOTIFICAR_ADMIN', () => {
  const r = rule({ trigger: 'NUEVA_SOCIA', condicion: { diasSinReservar: 2, diasSinAsistir: 10 } });
  const s = socio({ id: 'a', fechaAlta: diasAntes(10) });
  const c = computeAutomationCandidatos(input({ automationRules: [r], socios: [s] }), NOW);
  assert.equal(c.length, 1);
  assert.equal(c[0].accion, 'NOTIFICAR_ADMIN');
});

// AU-3: mismo patrón que BONO_SESIONES_BAJAS de arriba, para las dos ramas de
// NUEVA_SOCIA que tampoco tienen ventana propia.
test('NUEVA_SOCIA: NOTIFICAR_ADMIN ya avisado hace tiempo → no se repite (AU-3)', () => {
  const r = rule({ trigger: 'NUEVA_SOCIA', condicion: { diasSinReservar: 2, diasSinAsistir: 10 } });
  const s = socio({ id: 'a', fechaAlta: diasAntes(10) });
  const c = computeAutomationCandidatos(input({
    automationRules: [r], socios: [s],
    automationLogs: [], // el log real se cayó de la ventana — solo queda en el histórico
    automationLogsHistorico: [logHistorico({ ruleId: r.id, socioId: 'a', accion: 'NOTIFICAR_ADMIN', resultado: 'EJECUTADO' })],
  }), NOW);
  assert.equal(c.length, 0);
});

test('NUEVA_SOCIA: ENVIAR_EMAIL ya avisado hace tiempo → no se repite (AU-3)', () => {
  const r = rule({ trigger: 'NUEVA_SOCIA', condicion: { diasSinReservar: 2, diasSinAsistir: 10 } });
  const s = socio({ id: 'a', fechaAlta: diasAntes(3) });
  const c = computeAutomationCandidatos(input({
    automationRules: [r], socios: [s],
    automationLogs: [],
    automationLogsHistorico: [logHistorico({ ruleId: r.id, socioId: 'a', accion: 'ENVIAR_EMAIL', resultado: 'EJECUTADO' })],
  }), NOW);
  assert.equal(c.length, 0);
});

test('NUEVA_SOCIA: ya asistió → sin candidatos', () => {
  const r = rule({ trigger: 'NUEVA_SOCIA', condicion: { diasSinReservar: 2, diasSinAsistir: 10 } });
  const s = socio({ id: 'a', fechaAlta: diasAntes(10) });
  const res = reserva({ socioId: 'a', sesionId: 'hace-5', estado: 'ASISTIDA', creadoEn: RESERVADA });
  const c = computeAutomationCandidatos(input({ automationRules: [r], socios: [s], reservas: [res] }), NOW);
  assert.equal(c.length, 0);
});

// ── RENOVACION_COBRADA: confirmación automática ────────────────────────────────
test('RENOVACION_COBRADA: recibo cobrado con suscripción → confirma, y no se repite para el mismo recibo', () => {
  const r = rule({ trigger: 'RENOVACION_COBRADA', condicion: { hitoMeses: 6 } });
  const s = socio({ id: 'a', fechaAlta: diasAntes(400) }); // no cae justo en un múltiplo de 6 meses
  const rec = recibo({ socioId: 'a', estado: 'COBRADO', suscripcionId: 'sus-1', esRenovacion: true, fechaCobro: diasAntes(0) });
  const c1 = computeAutomationCandidatos(input({ automationRules: [r], socios: [s], recibos: [rec] }), NOW);
  assert.equal(c1.length, 1);
  assert.equal(c1[0].accion, 'ENVIAR_EMAIL');

  const logYaConfirmado = log({ ruleId: r.id, socioId: 'a', accion: 'ENVIAR_EMAIL', resultado: 'EJECUTADO', reciboId: rec.id });
  const c2 = computeAutomationCandidatos(input({ automationRules: [r], socios: [s], recibos: [rec], automationLogs: [logYaConfirmado] }), NOW);
  assert.equal(c2.length, 0, 'no debe repetirse para el mismo recibo ya confirmado');
});

test('RENOVACION_COBRADA: una VENTA (bono, clase suelta, plaza fija) con suscripción no es una renovación → no manda «Renovación confirmada»', () => {
  // 24-nov-2026: 476 de 484 correos de este tipo en 30 días eran ventas, que ya reciben su «Pago confirmado».
  const r = rule({ trigger: 'RENOVACION_COBRADA', condicion: {} });
  const s = socio({ id: 'a' });
  const venta = recibo({ socioId: 'a', estado: 'COBRADO', suscripcionId: 'sus-1', esRenovacion: false, fechaCobro: diasAntes(0) });
  const sinMarcar = recibo({ socioId: 'a', estado: 'COBRADO', suscripcionId: 'sus-2', fechaCobro: diasAntes(0) });
  const c = computeAutomationCandidatos(input({ automationRules: [r], socios: [s], recibos: [venta, sinMarcar] }), NOW);
  assert.equal(c.length, 0);
});

test('RENOVACION_COBRADA: recibo sin suscripcionId (venta suelta) → no genera candidato', () => {
  const r = rule({ trigger: 'RENOVACION_COBRADA', condicion: {} });
  const s = socio({ id: 'a' });
  const rec = recibo({ socioId: 'a', estado: 'COBRADO', suscripcionId: null, fechaCobro: diasAntes(0) });
  const c = computeAutomationCandidatos(input({ automationRules: [r], socios: [s], recibos: [rec] }), NOW);
  assert.equal(c.length, 0);
});

test('RENOVACION_COBRADA: recibo cobrado hace tiempo (fuera de la ventana de recencia) → no genera candidato', () => {
  // I-1: sin ventana de recencia, activar la regla por primera vez mandaba
  // "Renovación confirmada" por cada recibo cobrado de toda la historia del
  // estudio. Un cobro de hace un año no debe generar nada hoy.
  const r = rule({ trigger: 'RENOVACION_COBRADA', condicion: {} });
  const s = socio({ id: 'a' });
  const rec = recibo({ socioId: 'a', estado: 'COBRADO', suscripcionId: 'sus-1', fechaCobro: diasAntes(365) });
  const c = computeAutomationCandidatos(input({ automationRules: [r], socios: [s], recibos: [rec] }), NOW);
  assert.equal(c.length, 0);
});

test('RENOVACION_COBRADA: recibo cobrado sin fechaCobro → no genera candidato (dato incompleto, no se asume reciente)', () => {
  const r = rule({ trigger: 'RENOVACION_COBRADA', condicion: {} });
  const s = socio({ id: 'a' });
  const rec = recibo({ socioId: 'a', estado: 'COBRADO', suscripcionId: 'sus-1', fechaCobro: null });
  const c = computeAutomationCandidatos(input({ automationRules: [r], socios: [s], recibos: [rec] }), NOW);
  assert.equal(c.length, 0);
});

// ── P3.10 · CUMPLEANOS (regla opcional) ──────────────────────────────────────
// Solo corre con su interruptor de servidor encendido: el motor es la
// cerradura, la pantalla y el dispatcher solo ahorran.
const ENCENDIDAS = new Set(['CUMPLEANOS'] as const);

test('CUMPLEANOS: apagada por interruptor no felicita aunque la regla esté activa; encendida, sí (comercial, por correo)', () => {
  const r = rule({ trigger: 'CUMPLEANOS' });
  const s = socio({ id: 'a', nombre: 'Elena', fechaNacimiento: '1990-07-10', cumpleMmDd: '07-10' });
  assert.equal(computeAutomationCandidatos(input({ automationRules: [r], socios: [s] }), NOW).length, 0);
  assert.equal(computeAutomationCandidatos(input({ automationRules: [r], socios: [s], reglasOpcionalesEncendidas: new Set() }), NOW).length, 0);
  const c = computeAutomationCandidatos(input({ automationRules: [r], socios: [s], reglasOpcionalesEncendidas: ENCENDIDAS }), NOW);
  assert.equal(c.length, 1);
  assert.equal(c[0].accion, 'ENVIAR_EMAIL');
  assert.equal(c[0].comercial, true, 'comercial: consentimiento y enlace de baja');
  assert.equal(c[0].titulo, '¡Feliz cumpleaños!');
  assert.match(c[0].mensajeCliente ?? '', /Elena/);
  assert.equal(c[0].notaInterna, undefined);
});

test('CUMPLEANOS: el día es el de Madrid — a las 00:30 de Madrid ya es su cumpleaños aunque en UTC sea la víspera', () => {
  const r = rule({ trigger: 'CUMPLEANOS' });
  const madrugada = new Date('2026-03-13T23:30:00.000Z'); // 00:30 del 14 en Madrid (CET)
  const hoy = socio({ id: 'a', fechaNacimiento: '1990-03-14', cumpleMmDd: '03-14' });
  const ayer = socio({ id: 'b', fechaNacimiento: '1990-03-13', cumpleMmDd: '03-13' });
  const c = computeAutomationCandidatos(input({ automationRules: [r], socios: [hoy, ayer], reglasOpcionalesEncendidas: ENCENDIDAS }), madrugada);
  assert.deepEqual(c.map(x => x.socio?.id), ['a']);
});

test('CUMPLEANOS: quien nació un 29 de febrero, en año no bisiesto, el 1 de marzo', () => {
  const r = rule({ trigger: 'CUMPLEANOS' });
  const s = socio({ id: 'a', fechaNacimiento: '1992-02-29', cumpleMmDd: '02-29' });
  const unoDeMarzo = new Date('2027-03-01T10:00:00.000Z');
  const veintiocho = new Date('2027-02-28T10:00:00.000Z');
  assert.equal(computeAutomationCandidatos(input({ automationRules: [r], socios: [s], reglasOpcionalesEncendidas: ENCENDIDAS }), unoDeMarzo).length, 1);
  assert.equal(computeAutomationCandidatos(input({ automationRules: [r], socios: [s], reglasOpcionalesEncendidas: ENCENDIDAS }), veintiocho).length, 0);
});

test('CUMPLEANOS: en horario de verano también — a las 00:30 de Madrid del 10-jul (22:30 UTC del 9) ya es su día', () => {
  const r = rule({ trigger: 'CUMPLEANOS' });
  const s = socio({ id: 'a', fechaNacimiento: '1990-07-10', cumpleMmDd: '07-10' });
  const c = computeAutomationCandidatos(input({ automationRules: [r], socios: [s], reglasOpcionalesEncendidas: ENCENDIDAS }), new Date('2026-07-09T22:30:00.000Z'));
  assert.equal(c.length, 1);
});

test('CUMPLEANOS: una fecha de relleno (1900-01-01, de una importación) no es un cumpleaños', () => {
  const r = rule({ trigger: 'CUMPLEANOS' });
  const s = socio({ id: 'a', fechaNacimiento: '1900-01-01', cumpleMmDd: '01-01' });
  assert.equal(computeAutomationCandidatos(input({ automationRules: [r], socios: [s], reglasOpcionalesEncendidas: ENCENDIDAS }), new Date('2026-01-01T10:00:00.000Z')).length, 0);
});

test('CUMPLEANOS: a una menor no se le escribe; sin fecha completa tampoco (no se sabe su edad); el día que cumple 18, sí', () => {
  const r = rule({ trigger: 'CUMPLEANOS' });
  const menor = socio({ id: 'menor', fechaNacimiento: '2010-07-10', cumpleMmDd: '07-10' });
  const diecisiete = socio({ id: 'casi', fechaNacimiento: '2008-07-11', cumpleMmDd: '07-10' }); // dato incoherente: manda la fecha completa
  const sinAnio = socio({ id: 'sin-anio', fechaNacimiento: null, cumpleMmDd: '07-10' });
  const dieciocho = socio({ id: 'dieciocho', fechaNacimiento: '2008-07-10', cumpleMmDd: '07-10' });
  const c = computeAutomationCandidatos(input({ automationRules: [r], socios: [menor, diecisiete, sinAnio, dieciocho], reglasOpcionalesEncendidas: ENCENDIDAS }), NOW);
  assert.deepEqual(c.map(x => x.socio?.id), ['dieciocho']);
});

test('CUMPLEANOS: sin consentimiento vigente, de baja o sin email, no sale', () => {
  const r = rule({ trigger: 'CUMPLEANOS' });
  const base = { fechaNacimiento: '1990-07-10', cumpleMmDd: '07-10' };
  const sinConsentimiento = socio({ id: 'a', ...base });
  const deBaja = socio({ id: 'b', ...base, activo: false });
  const sinEmail = socio({ id: 'c', ...base, email: '' });
  const conTextoViejo = socio({ id: 'd', ...base });
  const c = computeAutomationCandidatos(input({
    automationRules: [r], socios: [sinConsentimiento, deBaja, sinEmail, conTextoViejo], reglasOpcionalesEncendidas: ENCENDIDAS,
    consentimientosMarketing: new Map([['b', TEXTO_CONSENTIMIENTO_TEST], ['c', TEXTO_CONSENTIMIENTO_TEST], ['d', 'otro texto']]),
  }), NOW);
  assert.equal(c.length, 0);
});

test('CUMPLEANOS: una vez al año — lo enviado ayer (en UTC) cuenta; un fallo o lo de hace un año, no', () => {
  const r = rule({ trigger: 'CUMPLEANOS' });
  const s = socio({ id: 'a', fechaNacimiento: '1990-07-10', cumpleMmDd: '07-10' });
  const correr = (logs: AutomationLog[]) =>
    computeAutomationCandidatos(input({ automationRules: [r], socios: [s], automationLogs: logs, reglasOpcionalesEncendidas: ENCENDIDAS }), NOW).length;
  // «Ejecutar ahora» a las 00:30 de Madrid deja un log con el día de UTC anterior.
  assert.equal(correr([log({ ruleId: r.id, socioId: 'a', resultado: 'EJECUTADO', ejecutadoEn: '2026-07-09T22:30:00.000Z' })]), 0);
  assert.equal(correr([log({ ruleId: r.id, socioId: 'a', resultado: 'FALLIDO', ejecutadoEn: '2026-07-10T07:00:00.000Z' })]), 1);
  assert.equal(correr([log({ ruleId: r.id, socioId: 'a', resultado: 'EJECUTADO', ejecutadoEn: diasAntes(365) })]), 1);
  assert.equal(correr([log({ ruleId: 'otra-regla', socioId: 'a', resultado: 'EJECUTADO' })]), 1);
});

test('CUMPLEANOS: con dos reglas iguales en el estudio, una sola felicitación (ni en la misma pasada ni al día siguiente de otra)', () => {
  const r1 = rule({ trigger: 'CUMPLEANOS', id: 'cumple-1' });
  const r2 = rule({ trigger: 'CUMPLEANOS', id: 'cumple-2' });
  const s = socio({ id: 'a', fechaNacimiento: '1990-07-10', cumpleMmDd: '07-10' });
  const misma = computeAutomationCandidatos(input({ automationRules: [r1, r2], socios: [s], reglasOpcionalesEncendidas: ENCENDIDAS }), NOW);
  assert.equal(misma.length, 1);
  const otraYaEnvio = computeAutomationCandidatos(input({
    automationRules: [r1, r2], socios: [s], reglasOpcionalesEncendidas: ENCENDIDAS,
    automationLogs: [log({ ruleId: 'cumple-1', socioId: 'a', resultado: 'EJECUTADO', ejecutadoEn: '2026-07-10T07:00:00.000Z' })],
  }), NOW);
  assert.equal(otraYaEnvio.length, 0);
});


// ── PAGO_MENSUAL_DIA_10 ──────────────────────────────────────────────────────────────────────────────────────
// Recordatorio en la app, desde el día 10, de una cuota mensual pendiente. No cobra ni toca recibos.
const CON_TARJETA = { stripePaymentMethodId: 'pm_1' };
function escenarioCuota(over: { socio?: Partial<Socio>; recibo?: Partial<Recibo>; ahora?: Date; logs?: AutomationLog[] } = {}) {
  const s = socio({ id: 'm1', ...over.socio });
  const plan = planTarifa({ id: 'pm', tipo: 'MENSUAL' });
  const sus = suscripcion({ socioId: 'm1', planId: 'pm' });
  const r = recibo({ socioId: 'm1', estado: 'PENDIENTE', suscripcionId: sus.id, fechaVencimiento: '2026-07-01', ...over.recibo });
  return computeAutomationCandidatos(input({
    automationRules: [rule({ trigger: 'PAGO_MENSUAL_DIA_10' })], socios: [s], planesTarifa: [plan], suscripciones: [sus], recibos: [r],
    automationLogs: over.logs ?? [],
  }), over.ahora ?? NOW);
}

test('PAGO_MENSUAL_DIA_10: desde el día 10, una cuota mensual pendiente genera un aviso en la app', () => {
  const c = escenarioCuota();
  assert.equal(c.length, 1);
  assert.equal(c[0].accion, 'ENVIAR_PUSH');
});

test('PAGO_MENSUAL_DIA_10: antes del día 10 no avisa', () => {
  assert.equal(escenarioCuota({ ahora: new Date('2026-07-09T12:00:00.000Z') }).length, 0);
});

test('PAGO_MENSUAL_DIA_10: una vez al mes por cliente, y un FALLIDO no cuenta como avisada', () => {
  const avisada = log({ ruleId: 'rule-PAGO_MENSUAL_DIA_10', socioId: 'm1', accion: 'ENVIAR_PUSH', resultado: 'EJECUTADO', ejecutadoEn: '2026-07-10T08:00:00.000Z' });
  assert.equal(escenarioCuota({ logs: [avisada] }).length, 0);
  assert.equal(escenarioCuota({ logs: [{ ...avisada, resultado: 'FALLIDO' }] }).length, 1);
});

test('PAGO_MENSUAL_DIA_10: un recibo de un mes futuro no se recuerda', () => {
  assert.equal(escenarioCuota({ recibo: { fechaVencimiento: '2026-08-01' } }).length, 0);
});

test('⚠️ PAGO_MENSUAL_DIA_10: si el sistema la va a cobrar solo (reintento programado + tarjeta), no se avisa', () => {
  const programado = { proximoReintento: '2026-07-11T08:00:00.000Z' };
  assert.equal(escenarioCuota({ socio: CON_TARJETA, recibo: programado }).length, 0);
  // Sin método guardado el dunning no la cobrará nunca: le toca pagarla a ella, y SÍ se le recuerda.
  assert.equal(escenarioCuota({ recibo: programado }).length, 1);
  // La marca «sin reintentos» saca el recibo del dunning: también se le recuerda.
  assert.equal(escenarioCuota({ socio: CON_TARJETA, recibo: { ...programado, trasCancelarCuota: 'SIN_REINTENTOS' } }).length, 1);
  // Con tarjeta pero sin reintento programado, nadie la cobra solo: se le recuerda.
  assert.equal(escenarioCuota({ socio: CON_TARJETA }).length, 1);
});

test('loCobraElSistemaSolo: un cobro ya en marcha (pago abierto o datáfono) tampoco se recuerda', () => {
  const s = socio({ id: 'm1' });
  assert.equal(loCobraElSistemaSolo(recibo({ socioId: 'm1', estado: 'PENDIENTE', checkoutSessionId: 'cs_1' }), s), true);
  assert.equal(loCobraElSistemaSolo(recibo({ socioId: 'm1', estado: 'PENDIENTE', cobroMostradorPi: 'pi_1' }), s), true);
  assert.equal(loCobraElSistemaSolo(recibo({ socioId: 'm1', estado: 'PENDIENTE' }), s), false);
});

// ── Reglas repetidas ─────────────────────────────────────────────────────────────────────────────────────────
const renovacion = () => {
  const s = socio({ id: 'g1' });
  const r = recibo({ socioId: 'g1', estado: 'COBRADO', suscripcionId: 'sus', esRenovacion: true, fechaCobro: diasAntes(1) });
  return { s, r };
};
const copia = (id: string, p: Partial<AutomationRule> = {}) => rule({ trigger: 'RENOVACION_COBRADA', id, ...p });

test('dos reglas idénticas envían una sola vez, en cualquier orden, sin apagar ni quitar ninguna', () => {
  const { s, r } = renovacion();
  const vieja = copia('a', { creadaEn: '2026-01-01', condicion: { hitoMeses: 6 } });
  // Mismo contenido: el orden de las claves, un `mensajes` vacío o el nombre no la distinguen.
  const nueva = copia('b', { creadaEn: '2026-01-02', nombre: 'Otra', condicion: { mensajes: {}, hitoMeses: 6 } });
  for (const reglas of [[vieja, nueva], [nueva, vieja]]) {
    const c = computeAutomationCandidatos(input({ automationRules: reglas, socios: [s], recibos: [r] }), NOW);
    assert.deepEqual(c.map(x => x.rule.id), ['a']);
    assert.ok(reglas.every(x => x.activa));
  }
});

test('reglas del mismo disparador con ajustes, textos, pasos o estudio distintos siguen siendo independientes', () => {
  const { s, r } = renovacion();
  const distintas: Partial<AutomationRule>[] = [
    { condicion: { hitoMeses: 12 } },
    { condicion: { mensajes: { renovacion_confirmada: 'Texto propio' } } },
    { pasos: [{ orden: 1, diasEspera: 0, accion: 'ENVIAR_WHATSAPP', mensaje: 'x' }] as unknown as AutomationRule['pasos'] },
    { studioId: 'e2' },
  ];
  for (const d of distintas) {
    const c = computeAutomationCandidatos(input({ automationRules: [copia('a'), copia('b', d)], socios: [s], recibos: [r] }), NOW);
    assert.deepEqual(c.map(x => x.rule.id).sort(), ['a', 'b'], JSON.stringify(d));
  }
});

test('apagar la copia más antigua no repite lo ya enviado ni cambia el id con el que se forma el log', () => {
  const { s, r } = renovacion();
  const reglas = [copia('a', { activa: false, creadaEn: '2026-01-01' }), copia('b', { creadaEn: '2026-01-02' })];
  const sinHistorial = computeAutomationCandidatos(input({ automationRules: reglas, socios: [s], recibos: [r] }), NOW);
  assert.deepEqual(sinHistorial.map(x => [x.rule.id, x.idRegla]), [['b', 'a']]);
  const enviado = log({ ruleId: 'a', socioId: 'g1', resultado: 'EJECUTADO', reciboId: r.id });
  assert.equal(computeAutomationCandidatos(input({ automationRules: reglas, socios: [s], recibos: [r], automationLogs: [enviado] }), NOW).length, 0);
});

test('cambiar el texto a las copias idénticas a la vez no repite lo ya enviado, y no alcanza a las distintas', () => {
  const { s, r } = renovacion();
  const reglas = [copia('a', { creadaEn: '2026-01-01' }), copia('b', { creadaEn: '2026-01-02' }), copia('c', { condicion: { hitoMeses: 12 } })];
  const ids = idsDeCopiasIdenticas(reglas, reglas[1]);
  assert.deepEqual(ids, ['a', 'b']);
  const editadas = reglas.map(x => ids.includes(x.id) ? { ...x, condicion: { mensajes: { renovacion_confirmada: 'Nuevo texto' } } } : x);
  const enviado = log({ ruleId: 'a', socioId: 'g1', resultado: 'EJECUTADO', reciboId: r.id });
  const c = computeAutomationCandidatos(input({ automationRules: editadas, socios: [s], recibos: [r], automationLogs: [enviado] }), NOW);
  assert.deepEqual(c.map(x => x.rule.id), ['c']);
});

test('el historial de por vida también se hereda entre copias (bienvenida a clienta nueva)', () => {
  const s = socio({ id: 'n1', fechaAlta: diasAntes(3) });
  const reglas = [rule({ trigger: 'NUEVA_SOCIA', id: 'a' }), rule({ trigger: 'NUEVA_SOCIA', id: 'b' })];
  assert.equal(computeAutomationCandidatos(input({ automationRules: reglas, socios: [s] }), NOW).length, 1);
  const enviado = logHistorico({ ruleId: 'b', socioId: 'n1', resultado: 'EJECUTADO' });
  assert.equal(computeAutomationCandidatos(input({ automationRules: reglas, socios: [s], automationLogsHistorico: [enviado] }), NOW).length, 0);
});
