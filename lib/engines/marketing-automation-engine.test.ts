import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Automatizacion, AutomationLog, AutomationLogHistoricoIndice, Socio, Suscripcion, Reserva, Sesion, Cita } from '@/lib/types';
import { readFileSync } from 'node:fs';
import { computeAutomatizacionMktCandidatos } from './marketing-automation-engine.ts';
import { exigirHistorialCompleto } from './senales-inactividad.ts';

const NOW = new Date('2026-07-13T12:00:00.000Z');
const diasAntes = (n: number) => new Date(NOW.getTime() - n * 86400000).toISOString();
const diasDespues = (n: number) => new Date(NOW.getTime() + n * 86400000).toISOString();

let n = 0;
const socio = (p: Partial<Socio> & Pick<Socio, 'id'>): Socio =>
  ({ studioId: 'e1', nombre: 'Ana', apellidos: 'G', email: `a${p.id}@x.com`, telefono: null, nif: null, fechaAlta: diasAntes(100), activo: true, ...p });
const auto = (trigger: Automatizacion['trigger'], p: Partial<Automatizacion> = {}): Automatizacion =>
  ({ id: `auto-${trigger}`, studioId: 'e1', nombre: trigger, trigger, accion: 'EMAIL', asunto: 'Hola {nombre}', mensaje: 'Mensaje para {nombre}', activa: true, ejecutadas: 0, creadaEn: diasAntes(1), ...p });
const sus = (socioId: string, p: Partial<Suscripcion> = {}): Suscripcion =>
  ({ id: `sus-${++n}`, studioId: 'e1', socioId, planId: 'p', estado: 'ACTIVA', fechaInicio: diasAntes(30), fechaFin: null, sesionesRestantes: null, stripeSubscriptionId: null, ...p });
// Reserva para la clase de hace `hace` días; todas hechas de golpe hace 100 (plaza fija).
const reserva = (socioId: string, estado: Reserva['estado'], hace: number): Reserva =>
  ({ id: `r-${++n}`, studioId: 'e1', socioId, sesionId: `hace-${hace}`, estado, spotId: null, posicionEspera: null, ofertaExpiraEn: null, checkInEn: null, creadoEn: diasAntes(100) });
const CLASES: Sesion[] = [1, 3, 40, 50].map(d => (
  { id: `hace-${d}`, studioId: 'e1', tipoClaseId: 't', salaId: 'sa', instructorId: 'i', inicio: diasAntes(d), fin: diasAntes(d), aforoMaximo: 8, cancelada: false, notas: null, precioPuntual: null }));
// S-2: el log de marketing lleva el id en `automatizacionId`, su columna propia.
// Antes iba en `ruleId`, que tenía FK a automation_rules y rechazaba el insert.
const log = (automatizacionId: string, socioId: string, ejecutadoEn: string): AutomationLog =>
  ({ id: `l-${++n}`, studioId: 'e1', ruleId: null, automatizacionId, ruleName: '', socioId, socioNombre: '', pasoIndex: 0, accion: 'ENVIAR_EMAIL', resultado: 'EJECUTADO', detalle: '', ejecutadoEn, proximaAccionEn: null, reciboId: null });
// Fila del índice "de por vida" (AU-3) — mismo par (automatizacionId|socioId)
// que `log`, sin fecha: es justo lo que sobrevive cuando el log real se cae
// de la ventana de `automationLogs`.
const logHistorico = (automatizacionId: string, socioId: string, resultado: AutomationLogHistoricoIndice['resultado'] = 'EJECUTADO'): AutomationLogHistoricoIndice =>
  ({ ruleId: null, automatizacionId, socioId, accion: 'ENVIAR_EMAIL', resultado });

// Por defecto, TODAS las socias del test tienen consentimiento vigente —
// así los tests existentes (escritos antes del guard de consentimiento)
// siguen probando lo que probaban. Los tests del guard en sí pasan su
// propio `consentimientosMarketing`/`textoConsentimientoVigente`.
const TEXTO_CONSENTIMIENTO_TEST = 'texto-consentimiento-vigente-en-el-test';
function consentirTodas(socios: Socio[]): Map<string, string> {
  return new Map(socios.map(s => [s.id, TEXTO_CONSENTIMIENTO_TEST]));
}

function run(input: Partial<Parameters<typeof computeAutomatizacionMktCandidatos>[0]>) {
  const socios = input.socios ?? [];
  return computeAutomatizacionMktCandidatos({
    automatizaciones: [], automationLogs: [], automationLogsHistorico: [], socios, suscripciones: [], reservas: [], sesiones: CLASES, citas: [] as Cita[],
    consentimientosMarketing: consentirTodas(socios),
    textoConsentimientoVigente: TEXTO_CONSENTIMIENTO_TEST,
    ...input,
  }, NOW);
}

test('CUMPLEANOS: cliente que cumple hoy dispara, con {nombre} personalizado', () => {
  const s = socio({ id: '1', nombre: 'Lucía', fechaNacimiento: '1990-07-13' });
  const c = run({ automatizaciones: [auto('CUMPLEANOS')], socios: [s] });
  assert.equal(c.length, 1);
  assert.equal(c[0].asunto, 'Hola Lucía');
  assert.equal(c[0].mensaje, 'Mensaje para Lucía');
});

test('SUSCRIPCION_EXPIRA_7D: activa que vence en 5 días dispara; en 20 no', () => {
  const s1 = socio({ id: '1' }), s2 = socio({ id: '2' });
  const c = run({ automatizaciones: [auto('SUSCRIPCION_EXPIRA_7D')], socios: [s1, s2], suscripciones: [sus('1', { fechaFin: diasDespues(5) }), sus('2', { fechaFin: diasDespues(20) })] });
  assert.deepEqual(c.map(x => x.socio.id), ['1']);
});

test('INACTIVIDAD_30D: última asistencia hace 50 días dispara; hace 40 no (umbral subido a 45)', () => {
  const s1 = socio({ id: '1' }), s2 = socio({ id: '2' });
  const c = run({ automatizaciones: [auto('INACTIVIDAD_30D')], socios: [s1, s2], reservas: [reserva('1', 'ASISTIDA', 50), reserva('2', 'ASISTIDA', 40)] });
  assert.deepEqual(c.map(x => x.socio.id), ['1']);
  assert.equal(c[0].marcaInactividad, true, 'INACTIVIDAD_30D debe marcarse para el dedup cruzado');
});

test('INACTIVIDAD_30D: plaza fija reservada hace 100 días que vino hace 3 → no se le escribe', () => {
  const c = run({ automatizaciones: [auto('INACTIVIDAD_30D')], socios: [socio({ id: '1' })], reservas: [50, 40, 3].map(d => reserva('1', 'ASISTIDA', d)) });
  assert.deepEqual(c, []);
});

test('PRIMERA_CLASE: se manda al venir por primera vez, aunque la reservara hace 100 días', () => {
  const s1 = socio({ id: '1' }), s2 = socio({ id: '2' });
  const c = run({ automatizaciones: [auto('PRIMERA_CLASE')], socios: [s1, s2], reservas: [reserva('1', 'ASISTIDA', 1), reserva('2', 'ASISTIDA', 1), reserva('2', 'ASISTIDA', 40)] });
  assert.deepEqual(c.map(x => x.socio.id), ['1']);
});

test('PRIMERA_CLASE: no se felicita a una veterana, ni migrada ni con clases en las que nadie pasó lista', () => {
  const socios = ['migrada', 'dudosa', 'sin-marcar', 'falto'].map(id => socio({ id, ...(id === 'migrada' ? { leadStage: 'ACTIVA' as const } : {}) }));
  const reservas = [
    ...socios.map(s => reserva(s.id, 'ASISTIDA', 1)),
    { ...reserva('dudosa', 'NO_ASISTIO', 40), asistenciaOrigen: 'SISTEMA' as const },
    reserva('sin-marcar', 'CONFIRMADA', 40),
    { ...reserva('falto', 'NO_ASISTIO', 40), asistenciaOrigen: 'PERSONA' as const },
  ];
  const c = run({ automatizaciones: [auto('PRIMERA_CLASE')], socios, reservas });
  assert.deepEqual(c.map(x => x.socio.id), ['falto'], 'solo quien faltó entonces viene hoy por primera vez');
});

test('con las clases o las reservas leídas a medias no se calcula nada', () => {
  assert.throws(() => exigirHistorialCompleto(['recibos', 'sesiones']), /sesiones/);
  assert.throws(() => exigirHistorialCompleto(['reservas']), /reservas/);
  assert.doesNotThrow(() => exigirHistorialCompleto(['ventas_pos']));
  for (const ruta of ['../inngest/automatizaciones.ts', '../../app/api/automatizaciones/run/route.ts']) {
    const codigo = readFileSync(new URL(ruta, import.meta.url), 'utf8');
    const guardia = codigo.indexOf('exigirHistorialCompleto(d');
    assert.ok(guardia > 0 && guardia < codigo.indexOf('= computeAutomationCandidatos('), `${ruta}: la guardia va antes de calcular`);
  }
});

// ── Dedup CRUZADO con AUSENCIA_DIAS (motor clásico) ────────────────────────────
// docs/marketing-solape-motores-diseno.md §2: los dos motores comparten
// automation_logs, marcados con el prefijo [INACTIVIDAD] en `detalle`.
test('INACTIVIDAD_30D: NO dispara si AUSENCIA_DIAS (motor clásico) ya avisó hace <72h', () => {
  const s = socio({ id: '1' });
  // Log del OTRO motor: con ruleId (no automatizacionId) — igual que escribe
  // procesarCandidato — y marcado con el prefijo compartido.
  const logCruzado: AutomationLog = {
    id: 'l-cruzado', studioId: 'e1', ruleId: 'rule-AUSENCIA_DIAS', automatizacionId: null,
    ruleName: '', socioId: '1', socioNombre: '', pasoIndex: 0, accion: 'ENVIAR_EMAIL', resultado: 'EJECUTADO',
    detalle: '[INACTIVIDAD] Email enviado a a1@x.com: "Te echamos de menos"',
    ejecutadoEn: diasAntes(0), proximaAccionEn: null, reciboId: null,
  };
  const c = run({
    automatizaciones: [auto('INACTIVIDAD_30D')], socios: [s],
    reservas: [reserva('1', 'ASISTIDA', 50)],
    automationLogs: [logCruzado],
  });
  assert.equal(c.length, 0, 'el motor de marketing no debe pisar un aviso de inactividad reciente del motor clásico');
});

test('INACTIVIDAD_30D: SÍ dispara si el aviso de inactividad cruzado es antiguo (>72h)', () => {
  const s = socio({ id: '1' });
  const logCruzado: AutomationLog = {
    id: 'l-cruzado', studioId: 'e1', ruleId: 'rule-AUSENCIA_DIAS', automatizacionId: null,
    ruleName: '', socioId: '1', socioNombre: '', pasoIndex: 0, accion: 'ENVIAR_EMAIL', resultado: 'EJECUTADO',
    detalle: '[INACTIVIDAD] Email enviado a a1@x.com: "Te echamos de menos"',
    ejecutadoEn: diasAntes(30), proximaAccionEn: null, reciboId: null,
  };
  const c = run({
    automatizaciones: [auto('INACTIVIDAD_30D')], socios: [s],
    reservas: [reserva('1', 'ASISTIDA', 50)],
    automationLogs: [logCruzado],
  });
  assert.equal(c.length, 1, 'pasada la ventana de gracia, las dos secuencias pueden convivir (caso de uso legítimo)');
});

test('BONO_QUEDA_1 y BONO_AGOTADO leen sesionesRestantes', () => {
  const c1 = run({ automatizaciones: [auto('BONO_QUEDA_1')], socios: [socio({ id: '1' })], suscripciones: [sus('1', { sesionesRestantes: 1 })] });
  assert.equal(c1.length, 1);
  const c0 = run({ automatizaciones: [auto('BONO_AGOTADO')], socios: [socio({ id: '1' })], suscripciones: [sus('1', { sesionesRestantes: 0 })] });
  assert.equal(c0.length, 1);
});

test('dedup: no reenvía si ya hay log reciente de esa automatización+cliente', () => {
  const s = socio({ id: '1', fechaNacimiento: '1990-07-13' });
  const c = run({ automatizaciones: [auto('CUMPLEANOS')], socios: [s], automationLogs: [log('auto-CUMPLEANOS', '1', diasAntes(10))] });
  assert.equal(c.length, 0);
});

// AU-3 (auditoría 22-sep-2026): NUEVA_ALTA es UNA_VEZ (DEDUP_DIAS=3650) — el
// log que demuestra que ya se envió puede haber caído de la ventana de
// `automationLogs` (fetchCriticalStudioDataCon) sin que eso signifique que hay
// que reenviarlo. `automationLogs` aquí trae solo ruido de OTRA socia/automatización
// (simula las cientos de filas de un estudio real entre medias); el único log
// real de esta socia vive SOLO en `automationLogsHistorico`.
test('NUEVA_ALTA (UNA_VEZ): log real solo en el histórico (fuera de ventana) → no se repite (AU-3)', () => {
  const s = socio({ id: '1', fechaAlta: diasAntes(0) });
  const ruido = Array.from({ length: 20 }, (_, i) => log('otra-auto', `ruido-${i}`, diasAntes(1)));
  const c = run({
    automatizaciones: [auto('NUEVA_ALTA')], socios: [s],
    automationLogs: ruido,
    automationLogsHistorico: [logHistorico('auto-NUEVA_ALTA', '1')],
  });
  assert.equal(c.length, 0);
});

test('NUEVA_ALTA (UNA_VEZ): sin log ni en la ventana ni en el histórico → SÍ dispara', () => {
  const s = socio({ id: '1', fechaAlta: diasAntes(0) });
  const c = run({ automatizaciones: [auto('NUEVA_ALTA')], socios: [s] });
  assert.equal(c.length, 1);
});

// Ventanas FINITAS (no UNA_VEZ): un log que solo esté en el histórico (y no en
// `automationLogs`) NO debe deduplicar — la ventana finita es intencionadamente
// más corta, y `yaEnviado` solo consulta el histórico cuando ventanaDias===UNA_VEZ.
test('CUMPLEANOS (ventana finita, no UNA_VEZ): log solo en el histórico → SÍ dispara igual', () => {
  const s = socio({ id: '1', fechaNacimiento: '1990-07-13' });
  const c = run({
    automatizaciones: [auto('CUMPLEANOS')], socios: [s],
    automationLogs: [],
    automationLogsHistorico: [logHistorico('auto-CUMPLEANOS', '1')],
  });
  assert.equal(c.length, 1);
});

test('solo dispara automatizaciones ACTIVAS; NOTIFICACION genera candidata de canal interno', () => {
  const s = socio({ id: '1', fechaNacimiento: '1990-07-13' });
  assert.equal(run({ automatizaciones: [auto('CUMPLEANOS', { activa: false })], socios: [s] }).length, 0);
  // NOTIFICACION no exige email/teléfono: el envío real crea un aviso interno,
  // no toca a la socia (ver lib/inngest/automatizaciones.ts).
  const c = run({ automatizaciones: [auto('CUMPLEANOS', { accion: 'NOTIFICACION' })], socios: [s] });
  assert.equal(c.length, 1);
  assert.equal(c[0].canal, 'NOTIFICACION');
});

test('canal WHATSAPP: emite con canal WHATSAPP solo si el cliente tiene teléfono', () => {
  const sinTel = socio({ id: '1', fechaNacimiento: '1990-07-13', telefono: null });
  assert.equal(run({ automatizaciones: [auto('CUMPLEANOS', { accion: 'WHATSAPP' })], socios: [sinTel] }).length, 0);

  const conTel = socio({ id: '2', fechaNacimiento: '1990-07-13', telefono: '612345678' });
  const c = run({ automatizaciones: [auto('CUMPLEANOS', { accion: 'WHATSAPP' })], socios: [conTel] });
  assert.equal(c.length, 1);
  assert.equal(c[0].canal, 'WHATSAPP');
  assert.equal(c[0].asunto, 'Hola Ana');
});

test('canal EMAIL (por defecto) exige email, no teléfono', () => {
  const s = socio({ id: '1', fechaNacimiento: '1990-07-13' });
  const c = run({ automatizaciones: [auto('CUMPLEANOS')], socios: [s] });
  assert.equal(c.length, 1);
  assert.equal(c[0].canal, 'EMAIL');
});

test('CITA_RECORDATORIO: cita de mañana dispara', () => {
  const s = socio({ id: '1' });
  const cita: Cita = { id: 'c1', studioId: 'e1', socioId: '1', instructorId: 'i', tipo: 'PRIVADA', inicio: diasDespues(1), fin: diasDespues(1), notas: null, estado: 'CONFIRMADA', precio: null, pagada: false, creadoEn: diasAntes(1) };
  const c = run({ automatizaciones: [auto('CITA_RECORDATORIO')], socios: [s], citas: [cita] });
  assert.equal(c.length, 1);
});

// ── Guard de consentimiento de marketing (art. 7.4 RGPD) ───────────────────────
// docs/marketing-integrations-arquitectura.md §7: sin consentimiento vigente,
// EMAIL/WHATSAPP nunca disparan — NOTIFICACION (aviso interno) sí, porque no
// toca a la socia.
test('sin consentimiento de marketing → EMAIL no dispara', () => {
  const s = socio({ id: '1', fechaNacimiento: '1990-07-13' });
  const c = computeAutomatizacionMktCandidatos({
    automatizaciones: [auto('CUMPLEANOS')], automationLogs: [], automationLogsHistorico: [], socios: [s], suscripciones: [], reservas: [], sesiones: CLASES, citas: [],
    consentimientosMarketing: new Map(), // nadie ha consentido
    textoConsentimientoVigente: 'texto vigente',
  }, NOW);
  assert.equal(c.length, 0);
});

test('consentimiento con texto DESACTUALIZADO (cambió la cláusula) → no dispara', () => {
  const s = socio({ id: '1', fechaNacimiento: '1990-07-13' });
  const c = computeAutomatizacionMktCandidatos({
    automatizaciones: [auto('CUMPLEANOS')], automationLogs: [], automationLogsHistorico: [], socios: [s], suscripciones: [], reservas: [], sesiones: CLASES, citas: [],
    consentimientosMarketing: new Map([['1', 'texto viejo, antes de añadir una cláusula']]),
    textoConsentimientoVigente: 'texto nuevo, con la cláusula añadida',
  }, NOW);
  assert.equal(c.length, 0, 'un cambio en el texto de consentimiento invalida el consentimiento anterior, igual que AceptacionContrato.versionTexto');
});

test('consentimiento vigente (texto coincide) → EMAIL SÍ dispara', () => {
  const s = socio({ id: '1', fechaNacimiento: '1990-07-13' });
  const c = computeAutomatizacionMktCandidatos({
    automatizaciones: [auto('CUMPLEANOS')], automationLogs: [], automationLogsHistorico: [], socios: [s], suscripciones: [], reservas: [], sesiones: CLASES, citas: [],
    consentimientosMarketing: new Map([['1', 'texto vigente']]),
    textoConsentimientoVigente: 'texto vigente',
  }, NOW);
  assert.equal(c.length, 1);
});

test('sin consentimiento de marketing → NOTIFICACION (aviso interno) SÍ dispara, no toca al cliente', () => {
  const s = socio({ id: '1', fechaNacimiento: '1990-07-13' });
  const c = computeAutomatizacionMktCandidatos({
    automatizaciones: [auto('CUMPLEANOS', { accion: 'NOTIFICACION' })], automationLogs: [], automationLogsHistorico: [], socios: [s], suscripciones: [], reservas: [], sesiones: CLASES, citas: [],
    consentimientosMarketing: new Map(),
    textoConsentimientoVigente: 'texto vigente',
  }, NOW);
  assert.equal(c.length, 1);
  assert.equal(c[0].canal, 'NOTIFICACION');
});

// Mismo criterio que «Felicitar el cumpleaños» (P3.10, `felicitableHoy`): el día de
// Madrid y solo mayores de edad con la fecha completa.
test('CUMPLEANOS: a una menor o sin fecha completa no; el día es el de Madrid', () => {
  const menor = socio({ id: 'm', fechaNacimiento: '2012-07-13' });
  const sinAnio = socio({ id: 'x', fechaNacimiento: null, cumpleMmDd: '07-13' });
  assert.equal(run({ automatizaciones: [auto('CUMPLEANOS')], socios: [menor, sinAnio] }).length, 0);
  // 23:30 UTC del 12-jul = 01:30 del 13-jul en Madrid: ya es su día.
  const s = socio({ id: '1', fechaNacimiento: '1990-07-13' });
  const madrugada = computeAutomatizacionMktCandidatos({
    automatizaciones: [auto('CUMPLEANOS')], automationLogs: [], automationLogsHistorico: [], socios: [s], suscripciones: [], reservas: [], sesiones: CLASES, citas: [] as Cita[],
    consentimientosMarketing: consentirTodas([s]), textoConsentimientoVigente: TEXTO_CONSENTIMIENTO_TEST,
  }, new Date('2026-07-12T23:30:00.000Z'));
  assert.equal(madrugada.length, 1);
});
