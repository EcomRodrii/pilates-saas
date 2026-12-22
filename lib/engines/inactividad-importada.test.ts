// Importar un historial no puede disparar de golpe los avisos de inactividad, y una
// ausencia que empieza en Tentare se avisa una sola vez por paso. Se demuestra pasando
// los dos motores día a día, como el cron, con datos ficticios: aquí no sale nada; cada
// candidato se apunta en el registro igual que lo hace el ejecutor tras enviarlo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Automatizacion, AutomationLog, AutomationRule, Reserva, Sesion, Socio, Suscripcion, PlanTarifa } from '@/lib/types';
import type { SnapshotEstudio } from '../decision/tipos.ts';
import { computeAutomationCandidatos } from './automation-engine.ts';
import { computeAutomatizacionMktCandidatos } from './marketing-automation-engine.ts';
import { MARCA_INACTIVIDAD, apuntadaDespuesDeLaClase, ausenciasSinAviso, ultimaAsistidaPorSocio } from './senales-inactividad.ts';
import { retencion } from '../decision/especialistas/retencion.ts';
import { AUTONOMIA_CONFIG_DEFAULT, MODOS_DEFAULT, seleccionarAutonomas, yaEscritaEnEstaAusencia } from '../decision/autonomia.ts';
import { resolverNivelAutonomiaPorTipo } from '../decision/confianza.ts';

const DIA = 86400000;
const IMPORTACION = new Date('2026-03-02T09:00:00.000Z');
/** El día `n` desde la importación, a la hora de una clase (18:00 UTC). */
const dia = (n: number) => new Date(IMPORTACION.getTime() + n * DIA + 9 * 3600000).toISOString();

const TEXTO = 'texto-vigente';
const socio = (id: string): Socio =>
  ({ id, studioId: 'e1', nombre: id, apellidos: 'F', email: `${id}@ejemplo.test`, telefono: '600000000', nif: null, fechaAlta: '2025-01-01', activo: true });

const sesiones: Sesion[] = [];
let n = 0;
/** Vino a la clase del día `en`; `creadoEn` es cuándo se apuntó la reserva en Tentare. */
function vino(socioId: string, en: number, creadoEn: string): Reserva {
  const sesionId = `clase-${en}`;
  if (!sesiones.some(s => s.id === sesionId)) {
    sesiones.push({ id: sesionId, studioId: 'e1', tipoClaseId: 't', salaId: 's', instructorId: 'i', inicio: dia(en), fin: new Date(Date.parse(dia(en)) + 3600000).toISOString(), aforoMaximo: 8, cancelada: false, notas: null, precioPuntual: null });
  }
  return { id: `r-${++n}`, studioId: 'e1', socioId, sesionId, estado: 'ASISTIDA', spotId: null, posicionEspera: null, ofertaExpiraEn: null, checkInEn: null, creadoEn };
}
const importada = (id: string, en: number) => vino(id, en, IMPORTACION.toISOString());
const enTentare = (id: string, en: number) => vino(id, en, dia(en - 2));

const REGLA: AutomationRule = {
  id: 'regla-ausencia', studioId: 'e1', nombre: 'Cliente ausente', descripcion: '', icono: '', trigger: 'AUSENCIA_DIAS',
  condicion: { dias: 7, diasCheckin: 14, diasCritico: 25 }, pasos: [], activa: true, ejecutadaVeces: 0, ultimaEjecucion: null, creadaEn: '2026-01-01',
};
const mkt = (accion: Automatizacion['accion']): Automatizacion =>
  ({ id: `auto-${accion}`, studioId: 'e1', nombre: 'Inactividad', trigger: 'INACTIVIDAD_30D', accion, asunto: 'Vuelve', mensaje: 'Hola {nombre}', activa: true, ejecutadas: 0, creadaEn: '2026-01-01' });

interface Aviso { dia: number; socio: string; que: string }

/** El cron diario de `desde` a `hasta`. El día `d` solo existe lo apuntado hasta entonces. */
function simular(socios: Socio[], reservas: Reserva[], desde: number, hasta: number, automatizaciones = [mkt('EMAIL')], falla: (d: number) => boolean = () => false): Aviso[] {
  const avisos: Aviso[] = [];
  const logs: AutomationLog[] = [];
  const consentimientosMarketing = new Map(socios.map(s => [s.id, TEXTO]));
  for (let d = desde; d <= hasta; d++) {
    const now = new Date(IMPORTACION.getTime() + d * DIA + 12 * 3600000);
    const comun = {
      socios, sesiones, consentimientosMarketing, textoConsentimientoVigente: TEXTO, automationLogsHistorico: [], suscripciones: [],
      reservas: reservas.filter(r => new Date(r.creadoEn) <= now && new Date(sesiones.find(s => s.id === r.sesionId)!.inicio) <= now),
      automationLogs: logs.filter(l => now.getTime() - new Date(l.ejecutadoEn).getTime() < 330 * DIA),
    };
    const apuntar = (origen: Pick<AutomationLog, 'ruleId' | 'automatizacionId'>, socioId: string, accion: AutomationLog['accion'], que: string) => {
      avisos.push({ dia: d, socio: socioId, que });
      logs.push({
        id: `log-${++n}`, studioId: 'e1', ...origen, ruleName: '', socioId, socioNombre: '', pasoIndex: 0, accion,
        resultado: falla(d) ? 'FALLIDO' : accion === 'OFRECER_DESCUENTO' ? 'PENDIENTE_ADMIN' : 'EJECUTADO',
        detalle: `${MARCA_INACTIVIDAD} Email enviado a ${socioId}@ejemplo.test: "${que}"`, ejecutadoEn: now.toISOString(), proximaAccionEn: null, reciboId: null,
      });
    };
    for (const c of computeAutomationCandidatos({ ...comun, automationRules: [REGLA], recibos: [], tiposClase: [], planesTarifa: [] }, now)) {
      apuntar({ ruleId: REGLA.id, automatizacionId: null }, c.socio!.id, c.accion, c.titulo);
    }
    for (const c of computeAutomatizacionMktCandidatos({ ...comun, automatizaciones, citas: [] }, now)) {
      apuntar({ ruleId: null, automatizacionId: c.automatizacion.id }, c.socio.id, 'ENVIAR_EMAIL', c.canal);
    }
  }
  return avisos;
}

/** Los cuatro pasos de una ausencia, contados desde la última clase (la del día 0). */
const UNA_AUSENCIA = [
  { dia: 7, que: 'Te echamos de menos' },
  { dia: 14, que: '¿Todo bien por el estudio?' },
  { dia: 25, que: '¿Le ofrecemos una vuelta con descuento?' },
  { dia: 45, que: 'EMAIL' },
];

test('60 clientas importadas de golpe, unas de ayer y otras de hace dos años: 0 avisos en 400 días', () => {
  const socios = Array.from({ length: 60 }, (_, i) => socio(`importada${i}`));
  const reservas = socios.flatMap((s, i) => [importada(s.id, -1 - i * 12), importada(s.id, -8 - i * 12)]);
  assert.deepEqual(simular(socios, reservas, 0, 400, [mkt('EMAIL'), mkt('WHATSAPP'), mkt('NOTIFICACION')]), []);
});

test('detectar no cambia: de las importadas se sigue sabiendo desde cuándo no vienen', () => {
  const reservas = [importada('a', -40), importada('a', -47)];
  assert.equal(ultimaAsistidaPorSocio(reservas, sesiones).get('a'), dia(-40));
  assert.deepEqual([...ausenciasSinAviso(reservas, sesiones, IMPORTACION)], ['a']);
});

test('una ausencia que empieza en Tentare se avisa una vez por paso y nunca más', () => {
  const avisos = simular([socio('nativa')], [enTentare('nativa', -7), enTentare('nativa', 0)], 1, 700);
  assert.deepEqual(avisos.map(({ dia, que }) => ({ dia, que })), UNA_AUSENCIA);
});

test('la importada que viene una vez con Tentare y luego deja de venir sí se avisa, una sola vez', () => {
  const reservas = [importada('vuelve', -60), importada('vuelve', -3), enTentare('vuelve', 20)];
  const avisos = simular([socio('vuelve')], reservas, 0, 400);
  assert.deepEqual(avisos.map(({ dia, que }) => ({ dia: dia - 20, que })), UNA_AUSENCIA);
});

test('dos ausencias distintas son dos avisos, no uno', () => {
  const avisos = simular([socio('nativa')], [enTentare('nativa', 0), enTentare('nativa', 60)], 1, 300);
  assert.deepEqual(avisos.map(a => a.dia), [7, 14, 25, 45, 67, 74, 85, 105]);
});

test('importar no silencia a las que ya estaban: solo se avisa a la que toca', () => {
  const importadas = Array.from({ length: 20 }, (_, i) => socio(`imp${i}`));
  const reservas = [...importadas.map((s, i) => importada(s.id, -5 - i)), enTentare('nativa', 0)];
  const avisos = simular([...importadas, socio('nativa')], reservas, 1, 100);
  assert.deepEqual([...new Set(avisos.map(a => a.socio))], ['nativa']);
  assert.equal(avisos.length, UNA_AUSENCIA.length);
});

test('apuntarla con la clase en marcha no es importar; con la clase terminada, sí, aunque sea el mismo día', () => {
  const FIN = '2026-03-02T19:00:00+00:00';
  assert.equal(apuntadaDespuesDeLaClase('2026-03-01T10:00:00Z', FIN), false);
  assert.equal(apuntadaDespuesDeLaClase('2026-03-02T18:10:00Z', FIN), false);
  assert.equal(apuntadaDespuesDeLaClase('2026-03-02T20:00:00Z', FIN), true);
});

test('importar por la noche las clases de esa misma mañana tampoco dispara nada', () => {
  const socios = Array.from({ length: 25 }, (_, i) => socio(`hoy${i}`));
  const reservas = socios.map(s => vino(s.id, 0, new Date(Date.parse(dia(0)) + 2 * 3600000).toISOString()));
  assert.deepEqual(simular(socios, reservas, 0, 120), []);
});

test('un envío que falla se reintenta hasta que sale, y entonces no se repite', () => {
  const avisos = simular([socio('nativa')], [enTentare('nativa', 0)], 1, 13, [], d => d < 10);
  assert.deepEqual(avisos.map(a => a.dia), [7, 8, 9, 10]);
});

test('«Cliente nuevo sin actividad» no salta con las importadas, que conservan su alta de hace años; con una nueva, una vez', () => {
  const regla: AutomationRule = { ...REGLA, id: 'regla-nueva', trigger: 'NUEVA_SOCIA', condicion: {} };
  const migradas = Array.from({ length: 40 }, (_, i): Socio => ({ ...socio(`mig${i}`), leadStage: 'ACTIVA' }));
  const nueva = { ...socio('nueva'), fechaAlta: dia(-15).slice(0, 10) };
  const c = computeAutomationCandidatos({
    socios: [...migradas, nueva], sesiones, reservas: [], automationRules: [regla], automationLogs: [], automationLogsHistorico: [], recibos: [], tiposClase: [],
    suscripciones: [], planesTarifa: [], consentimientosMarketing: new Map([...migradas, nueva].map(s => [s.id, TEXTO])), textoConsentimientoVigente: TEXTO,
  }, IMPORTACION);
  assert.deepEqual(c.map(x => [x.socio!.id, x.accion]), [['nueva', 'NOTIFICAR_ADMIN']]);
});

// ── Autopilot ───────────────────────────────────────────────────────────────
test('Autopilot: a la importada se la recomienda a la propietaria, pero no se le escribe solo; a la de Tentare, sí', () => {
  const now = new Date(IMPORTACION.getTime() + 12 * 3600000);
  // R2: 50 días sin venir y renueva en 10 → oferta de vuelta, la que podría salir sola.
  const visitas = [50, 53, 57, 60, 64, 67, 71, 74];
  const recomendadas = (id: string, vez: (id: string, en: number) => Reserva) => {
    const reservas = visitas.map(v => vez(id, -v));
    const snap = {
      studioId: 'e1', socios: [socio(id)], reservas, sesiones: [...sesiones], salas: [], recibos: [],
      suscripciones: [{ id: `sus-${id}`, studioId: 'e1', socioId: id, planId: 'p', estado: 'ACTIVA', fechaInicio: '2025-01-01', fechaFin: dia(10), sesionesRestantes: null, stripeSubscriptionId: null } as Suscripcion],
      planesTarifa: [{ id: 'p', studioId: 'e1', nombre: 'Mensual', descripcion: null, precio: 89, tipo: 'MENSUAL', sesiones: null, activo: true } as PlanTarifa],
      tiposClase: [], instructores: [], automationLogs: [], campanas: [], sustituciones: [], instructorTarifas: [], intentosFallidos: [], bloqueosAgenda: [],
      widgetEventosCheckout: [], contactosManuales: [], contexto: { nSociasActivas: 1, antiguedadDatosDias: 999, cadenaId: null, nSedesCadena: 1 },
    } as SnapshotEstudio;
    return retencion.detectar(snap, new Map(), now).map(c => ({
      ...c, id: `rec-${id}`, estado: 'PENDIENTE', score: 1, nivelAutonomia: resolverNivelAutonomiaPorTipo(c.tipo, c.confianza),
    })) as unknown as Parameters<typeof seleccionarAutonomas>[0];
  };
  const config = { ...AUTONOMIA_CONFIG_DEFAULT, activa: true, maxDiario: 50, modos: { ...MODOS_DEFAULT, RIESGO: 'AUTO' as const, OFERTAS: 'AUTO' as const } };

  const deTentare = recomendadas('nativa', enTentare);
  const deFuera = recomendadas('importada', importada);
  assert.deepEqual([deTentare, deFuera].map(r => r.map(x => x.tipo)), [['ENVIAR_REACTIVACION'], ['ENVIAR_REACTIVACION']], 'las dos se detectan');
  assert.equal(seleccionarAutonomas(deTentare, config, 0).length, 1);
  assert.equal(seleccionarAutonomas(deFuera, config, 0).length, 0);
});

test('Autopilot: tras escribirle una vez no vuelve a salir sola en la misma ausencia; en otra posterior, sí', () => {
  const now = new Date('2026-06-01T06:00:00Z');
  const r = { dedupeKey: 'RETENCION:ENVIAR_REACTIVACION:a', datosUsados: { diasSinVenir: 72 } };
  const hace = (d: number) => new Map([[r.dedupeKey, new Date(now.getTime() - d * DIA).toISOString()]]);
  assert.equal(yaEscritaEnEstaAusencia(r, hace(30), now), true, 'la oferta salió hace 30 días, ya sin venir');
  assert.equal(yaEscritaEnEstaAusencia(r, hace(100), now), false, 'era de una ausencia anterior: luego volvió');
  assert.equal(yaEscritaEnEstaAusencia(r, new Map(), now), false);
  assert.equal(yaEscritaEnEstaAusencia({ ...r, datosUsados: {} }, hace(30), now), false, 'no es por ausencia');
});
