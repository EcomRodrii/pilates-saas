import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Socio, Suscripcion, PlanTarifa, Recibo } from '@/lib/types';
import type { SnapshotEstudio, Candidata } from './tipos.ts';
import { finanzas } from './especialistas/finanzas.ts';
import { ingresos } from './especialistas/ingresos.ts';
import { mensajeParaSocia, motivoDeCobro, deudaAlEnviar, datosConDeudaComprobada, esDeudaPorComprobar, enlaceWhatsAppDeDeudaAlPulsar } from './mensajes-socia.ts';
import { deudasPorSocia } from './deuda-vigente.ts';
import { efectoAlAprobar } from './efecto-aprobar.ts';
import { resolverNivelAutonomiaPorTipo } from './confianza.ts';

// Los tres COBRAR_PENDIENTE que genera el motor, con datos ficticios y desde los
// especialistas de verdad (no con datosUsados escritos a mano): una deuda
// (Ingresos I3), una tarjeta que caduca (Finanzas F4) y una predicción de que el
// próximo cobro falle (Finanzas F5). Antes los tres le decían a la clienta «te
// quedó un pago pendiente», aunque solo el primero fuera una deuda.

const NOW = new Date('2026-07-11T12:00:00.000Z');
const en = (dias: number) => new Date(NOW.getTime() + dias * 86400000).toISOString();
let n = 0;
const socio = (p: Partial<Socio> & Pick<Socio, 'id'>): Socio => ({
  studioId: 'e1', nombre: 'Ficticia', apellidos: 'Prueba', email: 'ficticia@example.test', telefono: null, nif: null,
  fechaAlta: '2025-01-01', activo: true, ...p,
});
const suscripcion = (p: Partial<Suscripcion> & Pick<Suscripcion, 'socioId' | 'planId'>): Suscripcion => ({
  id: `sus-${++n}`, studioId: 'e1', estado: 'ACTIVA', fechaInicio: '2026-01-01', fechaFin: null, sesionesRestantes: null,
  stripeSubscriptionId: null, ...p,
});
const MENSUAL: PlanTarifa = { id: 'mensual', studioId: 'e1', nombre: 'Mensual', descripcion: null, precio: 89, tipo: 'MENSUAL', sesiones: null, activo: true };
const recibo = (p: Partial<Recibo> & Pick<Recibo, 'estado' | 'socioId'>): Recibo => ({
  id: `rec-${++n}`, studioId: 'e1', suscripcionId: null, concepto: 'Cuota', importe: 89, fechaVencimiento: en(-30),
  fechaCobro: null, fechaDevolucion: null, intentosReintento: 0, ...p,
});
const snapshot = (o: Partial<SnapshotEstudio>): SnapshotEstudio => ({
  studioId: 'e1', socios: [], reservas: [], sesiones: [], salas: [], recibos: [], suscripciones: [], planesTarifa: [],
  tiposClase: [], instructores: [], automationLogs: [], campanas: [], sustituciones: [], instructorTarifas: [],
  intentosFallidos: [], bloqueosAgenda: [], widgetEventosCheckout: [], contactosManuales: [],
  contexto: { nSociasActivas: 0, antiguedadDatosDias: 999, cadenaId: null, nSedesCadena: 1 }, ...o,
});
const una = (cs: Candidata[], dedupe: string): Candidata => {
  const c = cs.find(x => x.dedupeKey.includes(dedupe));
  assert.ok(c, `el motor no ha generado ${dedupe}`);
  return c;
};

const deuda = () => una(ingresos.detectar(snapshot({
  socios: [socio({ id: 'ana', nombre: 'Ana' })],
  recibos: [recibo({ estado: 'PENDIENTE', socioId: 'ana', importe: 95, fechaVencimiento: en(-20) })],
}), new Map(), NOW), 'COBRAR_PENDIENTE');

const tarjeta = (expMes: number, expAnio: number) => una(finanzas.detectar(snapshot({
  socios: [socio({ id: 'bea', nombre: 'Bea', stripeCustomerId: 'cus_ficticio', stripePaymentMethodId: 'pm_ficticio', tarjetaExpMes: expMes, tarjetaExpAnio: expAnio, tarjetaMarca: 'visa', tarjetaUltimos4: '4242' })],
  planesTarifa: [MENSUAL],
  suscripciones: [suscripcion({ socioId: 'bea', planId: 'mensual', fechaFin: en(25) })],
}), new Map(), NOW), 'TARJETA_CADUCA');

const riesgo = () => {
  const suyos = [...Array(6)].map((_, i) => recibo({ estado: 'FALLIDO', socioId: 'carla', fechaVencimiento: en(-30 * (i + 1)) }))
    .concat([recibo({ estado: 'COBRADO', socioId: 'carla', fechaVencimiento: en(-200) }), recibo({ estado: 'COBRADO', socioId: 'carla', fechaVencimiento: en(-230) })]);
  const resto = [...Array(30)].map((_, i) => recibo({ estado: 'COBRADO', socioId: 'otra', fechaVencimiento: en(-10 * (i + 1)) }));
  return una(finanzas.detectar(snapshot({
    socios: [socio({ id: 'carla', nombre: 'Carla' }), socio({ id: 'otra' })],
    planesTarifa: [MENSUAL],
    suscripciones: [suscripcion({ socioId: 'carla', planId: 'mensual', fechaFin: en(10) })],
    recibos: [...suyos, ...resto],
  }), new Map(), NOW), 'RIESGO_COBRO');
};

const mensaje = (c: Candidata) => mensajeParaSocia(c.tipo, c.datosUsados, 'Estudio Ficticio');
const paraEfecto = (c: Candidata) => ({ tipo: c.tipo, accion: c.accion, socioId: c.socioId ?? null, datosUsados: c.datosUsados });

test('los tres casos son COBRAR_PENDIENTE y se distinguen por sus datos', () => {
  assert.deepEqual([deuda(), tarjeta(7, 2026), riesgo()].map(c => [c.tipo, motivoDeCobro(c.datosUsados)]), [
    ['COBRAR_PENDIENTE', 'DEUDA'], ['COBRAR_PENDIENTE', 'TARJETA_CADUCA'], ['COBRAR_PENDIENTE', 'RIESGO_COBRO'],
  ]);
});

test('deuda: le recuerda el pago pendiente con su importe, como aviso de servicio', () => {
  const m = mensaje(deuda());
  assert.ok(m);
  assert.match(m.cuerpo, /pago pendiente de 95€/);
  assert.equal(m.comercial, false);
});

test('tarjeta que caduca: le pide actualizarla y no le habla de ninguna deuda', () => {
  for (const [c, cuando] of [[tarjeta(7, 2026), /caduca en 07\/2026/], [tarjeta(1, 2026), /ha caducado \(01\/2026\)/]] as const) {
    const m = mensaje(c);
    assert.ok(m);
    assert.match(m.cuerpo, cuando);
    assert.match(m.cuerpo, /visa ···4242/);
    assert.match(m.cuerpo, /actualizarla/);
    assert.doesNotMatch(m.cuerpo + m.asunto, /pendiente|debe|deuda/i);
    assert.equal(m.comercial, false);
  }
});

test('predicción de fallo: solo interna, no hay mensaje para la clienta y aprobar es «Hecho»', () => {
  const c = riesgo();
  assert.equal(mensaje(c), null);
  assert.equal(efectoAlAprobar(paraEfecto(c)), 'MARCAR');
  // Los otros dos sí escriben al aprobar.
  assert.equal(efectoAlAprobar(paraEfecto(deuda())), 'ENVIAR_MENSAJE');
  assert.equal(efectoAlAprobar(paraEfecto(tarjeta(7, 2026))), 'ENVIAR_MENSAJE');
});

test('ninguno de los tres sale solo: el motor los genera con autonomía 1 y el piloto exige 2', () => {
  for (const c of [deuda(), tarjeta(7, 2026), tarjeta(1, 2026), riesgo()]) {
    assert.ok(resolverNivelAutonomiaPorTipo(c.tipo, c.confianza) < 2, `${c.dedupeKey} con confianza ${c.confianza.nivel}`);
  }
});

test('sin motivo reconocible no se le escribe nada (mejor nada que afirmar una deuda)', () => {
  assert.equal(mensajeParaSocia('COBRAR_PENDIENTE', { nombre: 'Ana' }, 'X'), null);
});

// ── La deuda se comprueba al enviar ──────────────────────────────────────────

const PENALIZ = 'rec-penaliz-';
const r = (id: string, estado: string, importe: number, vence: number) => ({ id, estado, importe, fechaVencimiento: en(vence) });

test('deudaAlEnviar: si ya ha pagado, 0 (no se le escribe)', () => {
  assert.equal(deudaAlEnviar([r('a', 'COBRADO', 95, -20)], NOW, PENALIZ), 0);
  assert.equal(deudaAlEnviar([], NOW, PENALIZ), 0);
});

test('deudaAlEnviar: si ha pagado una parte, solo lo que queda', () => {
  assert.equal(deudaAlEnviar([r('a', 'COBRADO', 95, -50), r('b', 'PENDIENTE', 49.5, -20)], NOW, PENALIZ), 49.5);
});

test('deudaAlEnviar: no cuenta lo que aún no ha vencido, lo anulado ni la penalización por aprobar', () => {
  assert.equal(deudaAlEnviar([
    r('a', 'PENDIENTE', 89, -20), r('b', 'PENDIENTE', 89, 5), r('c', 'ANULADO', 89, -20), r(`${PENALIZ}x`, 'PENDIENTE', 10, -3),
  ], NOW, PENALIZ), 89);
});

test('el ejecutor comprueba la deuda antes de redactar y la reescritura conserva el importe', () => {
  const src = readFileSync(join(import.meta.dirname, '../inngest/decision.ts'), 'utf8');
  const fn = src.slice(src.indexOf('async function ejecutarContactoSocia('), src.indexOf('async function ejecutarContactoSocia(') + 6000);
  assert.ok(fn.indexOf('deudasVigentesDeSocias(r.studioId, [r.socioId])') > 0 && fn.indexOf('deudasVigentesDeSocias(') < fn.indexOf('mensajeParaSocia('));
  assert.match(fn, /codigo: 'CONTACTO_DEUDA_SALDADA'/);
  assert.match(readFileSync(join(import.meta.dirname, '../inngest/decision-ids.ts'), 'utf8'), /Ya no tiene pagos pendientes: no se le ha enviado nada/);
  assert.match(fn, /literalesObligatorios: r\.tipo === 'COBRAR_PENDIENTE'/);
});

// ── El WhatsApp que abre la propietaria desde el Centro de Control ──────────
//
// La deuda se comprueba AL PULSAR (`whatsappAlPulsar` en
// components/rendimiento/usar-situaciones.ts → GET /api/decisiones/[id]/deuda),
// no con lo que vino al cargar el panel. Aquí, `leerDeudaVigente` hace de esa
// ruta con datos ficticios.

const TELEFONO_FICTICIO = '600 000 000';
const textoDe = (href: string | null): string => {
  assert.ok(href);
  return new URL(href).searchParams.get('text') ?? '';
};
const alPulsar = (c: Candidata, leerDeudaVigente: () => Promise<number | null>) =>
  enlaceWhatsAppDeDeudaAlPulsar({ tipo: c.tipo, datos: c.datosUsados, telefono: TELEFONO_FICTICIO, estudio: 'Estudio Ficticio', leerDeudaVigente });

test('pagó después de cargar el panel: al pulsar se vuelve a leer y el chat se abre sin texto', async () => {
  // Al cargar el panel debía 95 € (lo que guarda la recomendación)...
  const c = deuda();
  assert.equal(c.datosUsados.total, 95);
  // ...y paga antes de que la propietaria pulse «WhatsApp».
  let lecturas = 0;
  const texto = textoDe(await alPulsar(c, async () => { lecturas++; return 0; }));
  assert.equal(lecturas, 1, 'la deuda se lee al pulsar');
  assert.equal(texto, '');
});

test('al pulsar, deuda vigente: el importe comprobado', async () => {
  assert.match(textoDe(await alPulsar(deuda(), async () => 95)), /pago pendiente de 95€/);
});

test('al pulsar, pagada en parte: lo que queda, nunca el importe guardado', async () => {
  const texto = textoDe(await alPulsar(deuda(), async () => 49.5));
  assert.match(texto, /pago pendiente de 49\.5€/);
  assert.doesNotMatch(texto, /95€/);
});

test('al pulsar, sin poder comprobarla: sin texto, ni deuda ni importe antiguo', async () => {
  assert.equal(textoDe(await alPulsar(deuda(), async () => null)), '');
  assert.equal(textoDe(await alPulsar(deuda(), async () => { throw new Error('sin red'); })), '');
});

test('datosConDeudaComprobada: solo toca las deudas', () => {
  const t = tarjeta(7, 2026);
  assert.equal(datosConDeudaComprobada(t.tipo, t.datosUsados, undefined), t.datosUsados);
  assert.equal(esDeudaPorComprobar(t.tipo, t.datosUsados), false);
  assert.equal(esDeudaPorComprobar(deuda().tipo, deuda().datosUsados), true);
});

test('deudasPorSocia: cada clienta pedida con su cifra; sin recibos, 0; las demás no cuentan', () => {
  const filas = [
    { id: 'r1', socio_id: 'ana', estado: 'PENDIENTE', importe: '49.50', fecha_vencimiento: en(-20) },
    { id: 'r2', socio_id: 'ana', estado: 'PENDIENTE', importe: 30, fecha_vencimiento: en(4) },
    { id: 'r3', socio_id: 'otra', estado: 'PENDIENTE', importe: 99, fecha_vencimiento: en(-20) },
  ];
  assert.deepEqual([...deudasPorSocia(['ana', 'bea'], filas, NOW)], [['ana', 49.5], ['bea', 0]]);
});

test('la deuda del WhatsApp se pide al pulsar, a una ruta acotada al estudio, y el enlace de partida no lleva texto', () => {
  const leer = (ruta: string) => readFileSync(join(import.meta.dirname, ruta), 'utf8');
  const ruta = leer('../../app/api/decisiones/[id]/deuda/route.ts');
  assert.match(ruta, /sesion\.rol !== 'PROPIETARIO'/);
  assert.match(ruta, /bloqueoPorPlan\(sesion\.studioId\)/);
  assert.match(ruta, /dbGetRecomendacion\(id, sesion\.studioId\)/);
  assert.match(ruta, /deudasVigentesDeSocias\(sesion\.studioId, \[r\.socioId\]\)/);
  assert.match(ruta, /'Cache-Control': 'no-store'/);
  assert.match(leer('deuda-vigente.ts'), /\.from\('recibos'\)[\s\S]*?\.eq\('studio_id', studioId\)/);
  // Ya no viaja una foto de la deuda al cargar el panel.
  assert.doesNotMatch(leer('../../app/api/decisiones/route.ts'), /deudaVigente/);

  const pagina = leer('../../components/rendimiento/usar-situaciones.ts');
  const href = pagina.slice(pagina.indexOf('function whatsappHref('), pagina.indexOf('function whatsappAlPulsar('));
  assert.match(href, /esDeudaPorComprobar\(r\.tipo, r\.datosUsados\) \? '' : mensaje\.cuerpo/);
  const alPulsarSrc = pagina.slice(pagina.indexOf('function whatsappAlPulsar('), pagina.indexOf('function whatsappAlPulsar(') + 1800);
  // Solo se intercepta el clic si la pestaña se abrió: bloqueada, abre el enlace sin texto del botón.
  assert.match(alPulsarSrc, /const ventana = window\.open\('', '_blank'\);\s*if \(!ventana\) return;\s*e\.preventDefault\(\);/);
  assert.match(alPulsarSrc, /leerDeudaVigente: \(\) => leerDeudaVigente\(r\.id\)/);
  // Un solo sitio reparte las acciones, y el mensaje del día, la lista y Autopilot las toman de ahí.
  assert.equal([...pagina.matchAll(/onWhatsapp: whatsappAlPulsar\(r\)/g)].length, 1);
  for (const f of ['hoy', 'oportunidades', 'autopilot']) {
    const vista = leer(`../../components/rendimiento/${f}.tsx`);
    assert.match(vista, /s\.accionesDe\(r\)/, f);
    assert.doesNotMatch(vista, /onWhatsapp=|whatsappHref=/, `${f} no pone su propio enlace`);
  }
  assert.match(leer('../../components/decision/acciones-recomendacion.tsx'), /<a href=\{whatsappHref\}[^>]*onClick=\{onWhatsapp\}/);
  const hook = leer('../../components/decision/use-decisiones.ts');
  assert.match(hook, /\/api\/decisiones\/\$\{encodeURIComponent\(id\)\}\/deuda`, \{ headers: \{ \.\.\.\(await authHeader\(\)\) \}, cache: 'no-store' \}/);
});
