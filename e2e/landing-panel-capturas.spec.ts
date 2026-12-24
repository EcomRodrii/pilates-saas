import { mkdirSync } from 'node:fs';
import { expect, test, type Page, type Route } from '@playwright/test';
import { ir, montar, STUDIO_ID } from './panel-sembrado';
import { fixtureSociaLista, SOCIO_ID } from './socia-lista';

// Capturas del panel para la home (components/home-nueva/secciones.tsx, Producto y Cambio). NO es una prueba: solo corre con
// LANDING_PANEL=<carpeta> y deja allí los PNG a 2x; scripts/landing-panel-capturas.mjs los pasa a AVIF + WebP.
//
//   LANDING_PANEL=/tmp/panel E2E_PORT=3127 npx playwright test e2e/landing-panel-capturas.spec.ts --project=chromium
// (E2E_CANAL=chrome usa el Chrome instalado si no está el Chromium de Playwright.)
//
// El andamiaje de siempre (panel-sembrado.ts) enseña un estudio con siete clases y cuatro clientes: sirve para probar, no para
// vender. Aquí va encima un estudio lleno, en una semana fija de enero de 2027 para que la captura no dependa del día en que se haga.
//
// ⚠️ TODO inventado: nombres, correos (@example.com) e importes. El repositorio es público: aquí nunca hay un estudio ni una persona reales.

const CARPETA = process.env.LANDING_PANEL;
test.skip(!CARPETA, 'Solo genera las capturas de la home con LANDING_PANEL=<carpeta>');
test.describe.configure({ timeout: 300_000 });
test.use({ channel: process.env.E2E_CANAL });

const HOY = '2027-01-19'; // martes
const AHORA = new Date(`${HOY}T10:20:00+01:00`);
const dia = (n: number) => new Date(Date.parse(`${HOY}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const instante = (n: number, hhmm: string) => new Date(`${dia(n)}T${hhmm}:00+01:00`).toISOString();
/** Aleatorio con semilla: la misma captura cada vez. */
const azar = (i: number) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

const EQUIPO = [
  { id: 'ins-cloe', nombre: 'Elena Vidal', rol: 'PROPIETARIO', color: '#5E7C6B', auth_user_id: 'auth-e2e-duena' },
  { id: 'ins-marta', nombre: 'Marta Ruiz', rol: 'INSTRUCTOR', color: '#D9C29E', auth_user_id: 'auth-marta' },
  { id: 'ins-hugo', nombre: 'Hugo Sanz', rol: 'INSTRUCTOR', color: '#7FB2E5', auth_user_id: 'auth-hugo' },
].map((e) => ({ ...e, studio_id: STUDIO_ID, activo: true }));

const NOMBRES = [
  ['Lucía', 'Gómez'], ['Carmen', 'Prieto'], ['Irene', 'Soler'], ['Nuria', 'Campos'], ['Paula', 'Rey'], ['Andrea', 'Molina'], ['Sofía', 'Ibáñez'],
  ['Javier', 'Lozano'], ['Marina', 'Costa'], ['Alba', 'Serrano'], ['Raquel', 'Nieto'], ['Diego', 'Pastor'], ['Clara', 'Vega'], ['Julia', 'Bravo'],
  ['Teresa', 'Olmo'], ['Inés', 'Robles'], ['Sara', 'Cano'], ['Noelia', 'Marín'], ['Pilar', 'Fuentes'], ['Rocío', 'Arias'], ['Laura', 'Peña'],
  ['Elisa', 'Duarte'], ['Mónica', 'Salas'], ['Beatriz', 'Leal'], ['Adriana', 'Mora'], ['Víctor', 'Roldán'], ['Celia', 'Ramos'], ['Natalia', 'Gil'],
] as const;
/** Un estudio con ~1.500 reservas al mes tiene del orden de 180 clientes: con 28, los ingresos y las reservas no cuadran entre sí. */
const N_SOCIOS = 184;
const esNueva = (i: number) => i % 12 === 4;
const SOCIOS = Array.from({ length: N_SOCIOS }, (_, i) => {
  const vuelta = Math.floor(i / NOMBRES.length);
  return [NOMBRES[i % NOMBRES.length][0], NOMBRES[(i + vuelta * 5) % NOMBRES.length][1]] as const;
}).map(([nombre, apellidos], i) => ({
  id: `soc-${i}`, studio_id: STUDIO_ID, nombre, apellidos, email: `cliente${i}@example.com`, telefono: `600 000 ${String(i).padStart(3, '0')}`,
  activo: true, fecha_alta: `${dia(esNueva(i) ? -3 - (i % 25) : -420 + (i * 12) % 360)}T09:00:00+00:00`, lead_stage: esNueva(i) ? null : 'ACTIVA', campos_extra: {}, tags: [],
  aceptacion_fecha: `${dia(-30)}T09:00:00+00:00`, aceptacion_version: '1', aceptacion_firma: `${nombre} ${apellidos}`,
  stripe_customer_id: `cus_ejemplo_${i}`, stripe_payment_method_id: `pm_ejemplo_${i}`, tarjeta_marca: i % 3 ? 'visa' : 'mastercard', tarjeta_ultimos4: String(1000 + (i * 137) % 9000), tarjeta_exp_mes: 9, tarjeta_exp_anio: 2029,
}));

const PLANES = [
  { id: 'pl-2', nombre: 'Reformer 2 por semana', precio: 119, tipo: 'MENSUAL', sesiones: 8, validez_dias: null, limite_semanal: 2 },
  { id: 'pl-ilim', nombre: 'Mensual ilimitado', precio: 149, tipo: 'MENSUAL', sesiones: null, validez_dias: null },
  { id: 'pl-mat', nombre: 'Mat 1 por semana', precio: 59, tipo: 'MENSUAL', sesiones: 4, validez_dias: null, limite_semanal: 1 },
  { id: 'pl-bono10', nombre: 'Bono 10 Reformer', precio: 165, tipo: 'BONO', sesiones: 10, validez_dias: 90 },
  { id: 'pl-bono10m', nombre: 'Bono 10 Mat', precio: 95, tipo: 'BONO', sesiones: 10, validez_dias: 90 },
  { id: 'pl-suelta', nombre: 'Clase suelta', precio: 19, tipo: 'PUNTUAL', sesiones: 1, validez_dias: 30 },
  { id: 'pl-prueba', nombre: 'Clase de prueba', precio: 10, tipo: 'PUNTUAL', sesiones: 1, validez_dias: 15, es_prueba: true },
].map((p) => ({ es_prueba: false, ...p, studio_id: STUDIO_ID, activo: true }));
const planDe = (i: number) => PLANES[[0, 1, 3, 0, 2, 3, 0, 1, 4, 0][i % 10]];

/** Las que empezaron este mes: su plan arranca en enero y no tienen clases antes. */
const inicioPlan = (i: number) => (esNueva(i) ? -3 - (i % 25) : -40 - (i * 11) % 400);
const SUSCRIPCIONES = SOCIOS.map((s, i) => {
  const p = planDe(i);
  const bono = p.tipo === 'BONO';
  return {
    id: `sus-${i}`, studio_id: STUDIO_ID, socio_id: s.id, plan_id: p.id, estado: 'ACTIVA', fecha_inicio: dia(inicioPlan(i)), fecha_fin: dia(bono ? 40 + (i % 30) : 2 + (i % 25)),
    sesiones_restantes: bono ? 2 + (i % 6) : p.sesiones === null ? null : 3 + (i % 4), stripe_subscription_id: bono ? null : `sub_${i}`,
  };
});

const SALAS = [
  { id: 'sala-1', nombre: 'Sala Reformer', capacidad: 8, color: '#5E7C6B' },
  { id: 'sala-2', nombre: 'Sala Mat', capacidad: 12, color: '#D9C29E' },
].map((s) => ({ ...s, studio_id: STUDIO_ID }));
const TIPOS = [
  { id: 'tc-reformer', nombre: 'Reformer', color: '#F7A6C4' },
  { id: 'tc-mat', nombre: 'Mat', color: '#7FB2E5' },
  { id: 'tc-barre', nombre: 'Barre', color: '#E8B45C' },
  { id: 'tc-yoga', nombre: 'Yoga', color: '#8FC98A' },
].map((t) => ({ ...t, studio_id: STUDIO_ID, duracion_min: 50, activo: true }));

// La parrilla de una semana de estudio: mañanas, un hueco a mediodía y tardes llenas. Domingo cerrado.
const PARRILLA: Array<[hora: string, tipos: string[]]> = [
  ['08:00', ['reformer', 'mat', 'reformer', 'yoga', 'reformer', '']],
  ['09:30', ['reformer', 'reformer', 'barre', 'reformer', 'mat', 'reformer']],
  ['11:00', ['mat', 'reformer', 'reformer', 'barre', 'reformer', 'yoga']],
  ['12:15', ['reformer', 'mat', 'reformer', 'reformer', 'yoga', '']],
  ['17:30', ['reformer', 'barre', 'reformer', 'reformer', 'reformer', '']],
  ['19:00', ['reformer', 'reformer', 'yoga', 'reformer', 'mat', '']],
  ['20:15', ['mat', 'reformer', 'reformer', 'barre', '', '']],
];
const LUNES = -1; // HOY es martes
const SESIONES = [-49, -42, -35, -28, -21, -14, -7, 0, 7].flatMap((semana) => PARRILLA.flatMap(([hora, tipos], f) => tipos.flatMap((t, d) => {
  if (!t) return [];
  const n = semana + LUNES + d;
  const [h, m] = hora.split(':').map(Number);
  const reformer = t === 'reformer';
  return [{
    id: `ses-${semana}-${f}-${d}`, studio_id: STUDIO_ID, tipo_clase_id: `tc-${t}`, sala_id: reformer ? 'sala-1' : 'sala-2',
    instructor_id: EQUIPO[(f + d) % 3].id, inicio: instante(n, hora), fin: instante(n, `${String(h + (m + 50 >= 60 ? 1 : 0)).padStart(2, '0')}:${String((m + 50) % 60).padStart(2, '0')}`),
    aforo_maximo: reformer ? 8 : 12, cancelada: false, notas: null, google_event_id: null, serie_id: null, incidencia_texto: null,
    precio_puntual: null, zoom_meeting_id: null, zoom_join_url: null,
  }];
})));
/** Se reserva entre uno y seis días antes (nunca después de «ahora»): de aquí sale «Reservas · últimos 30 días» del Inicio. */
const reservadaEl = (inicio: string, semilla: number) => {
  const cuando = Math.min(Date.parse(inicio) - (1 + azar(semilla) * 5) * 86_400_000, AHORA.getTime() - azar(semilla + 1) * 172_800_000);
  return new Date(cuando).toISOString();
};
const RESERVAS = SESIONES.flatMap((s, i) => {
  const [, , f, d] = s.id.match(/ses-(-?\d+)-(\d)-(\d)/)!.map(Number);
  // Ocupación de un estudio que va bien: tardes llenas, mañanas a dos tercios.
  const lleno = (f >= 4 ? 0.86 : 0.62) + azar(i) * 0.3;
  const n = Math.min(s.aforo_maximo, Math.round(s.aforo_maximo * lleno));
  const pasada = Date.parse(s.fin) < AHORA.getTime();
  const yaEsCliente = (x: number) => s.inicio.slice(0, 10) >= dia(inicioPlan(x)) || inicioPlan(x) < -40;
  const turno = SOCIOS.map((_, x) => (x * 3 + f * 37 + d * 11) % SOCIOS.length).filter(yaEsCliente);
  return Array.from({ length: n }, (_, j) => ({
    id: `res-${i}-${j}`, studio_id: STUDIO_ID, sesion_id: s.id, socio_id: SOCIOS[turno[j]].id,
    estado: pasada ? (azar(i * 31 + j) > 0.06 ? 'ASISTIDA' : 'NO_ASISTIO') : 'CONFIRMADA', spot_id: null, posicion_espera: null, oferta_expira_en: null,
    check_in_en: pasada ? s.inicio : null, creado_en: reservadaEl(s.inicio, i * 17 + j), confirmacion_pedida_en: null, confirmado_en: null,
    recordatorio_confirmacion_en: null, valoracion_experiencia: null, cancelada_tardia: false,
  }));
});

const recibo = (id: string, i: number, vence: number, estado: string, extra: Record<string, unknown> = {}) => {
  const p = planDe(i);
  return {
    id, studio_id: STUDIO_ID, socio_id: SOCIOS[i].id, suscripcion_id: `sus-${i}`, concepto: p.nombre, importe: p.precio, estado,
    fecha_vencimiento: dia(vence), fecha_cobro: estado === 'COBRADO' ? dia(vence) : null, fecha_devolucion: null, intentos_reintento: 0,
    metodo_cobro: estado === 'COBRADO' ? (i % 7 === 3 ? 'EFECTIVO' : 'TARJETA') : null, ...extra,
  };
};
const RECIBOS = [
  // Este mes: casi todo cobrado, uno que se reintenta y dos que vencen en breve.
  ...SOCIOS.slice(0, 118).map((_, i) => recibo(`rec-0-${i}`, i, -(i % 17), 'COBRADO')),
  recibo('rec-0-118', 118, -2, 'FALLIDO', { intentos_reintento: 1 }), recibo('rec-0-119', 119, -1, 'FALLIDO', { intentos_reintento: 2 }),
  ...Array.from({ length: 14 }, (_, k) => recibo(`rec-0-${120 + k}`, 120 + k, 1 + (k % 9), 'PENDIENTE')),
  // Los cinco meses anteriores, creciendo poco a poco.
  ...[1, 2, 3, 4, 5].flatMap((mes) => SOCIOS.slice(0, 150 - mes * 9).map((_, i) => recibo(`rec-${mes}-${i}`, i, -mes * 30 + 8 - (i % 27), 'COBRADO'))),
];

/** Las clases ya dadas de este mes: de aquí salen las horas de Equipo y de Tiempo trabajado, que así cuentan lo mismo que el calendario. */
const DADAS_ESTE_MES = SESIONES.filter((s) => s.inicio >= `${HOY.slice(0, 7)}-01` && Date.parse(s.fin) < AHORA.getTime()).sort((a, b) => a.inicio.localeCompare(b.inicio));
const TARIFAS = [
  { instructorId: 'ins-cloe', tarifaHora: null, baseMensualEur: null, recargoSustitucionPct: null, horasSemanalesContrato: null, relacionLaboral: null },
  { instructorId: 'ins-marta', tarifaHora: 18, baseMensualEur: null, recargoSustitucionPct: 20, horasSemanalesContrato: 20, relacionLaboral: 'CONTRATADA' },
  { instructorId: 'ins-hugo', tarifaHora: 20, baseMensualEur: null, recargoSustitucionPct: 20, horasSemanalesContrato: 20, relacionLaboral: 'CONTRATADA' },
];
/** Una jornada por turno: entra un cuarto de hora antes de su primera clase y sale diez minutos después de la última (con más de tres horas entre clases, dos turnos). */
const JORNADAS = ['ins-marta', 'ins-hugo'].flatMap((id) => {
  const turnos: (typeof DADAS_ESTE_MES)[] = [];
  for (const s of DADAS_ESTE_MES.filter((x) => x.instructor_id === id)) {
    const ultimo = turnos.at(-1);
    if (ultimo && Date.parse(s.inicio) - Date.parse(ultimo.at(-1)!.fin) < 3 * 3_600_000) ultimo.push(s); else turnos.push([s]);
  }
  return turnos.map((t, n) => {
    const entra = Date.parse(t[0].inicio) - (12 + Math.floor(azar(n) * 6)) * 60_000;
    const sale = Date.parse(t.at(-1)!.fin) + (8 + Math.floor(azar(n + 50) * 7)) * 60_000;
    return { id: `jor-${id}-${n}`, instructorId: id, checkInAt: new Date(entra).toISOString(), checkOutAt: new Date(sale).toISOString(), status: 'CLOSED', minutos: Math.round((sale - entra) / 60_000), requiereRevision: false, corregida: false };
  });
});
const CLASES_DEL_MES = DADAS_ESTE_MES.filter((s) => s.instructor_id !== 'ins-cloe').map((s) => ({
  sesionId: s.id, instructorId: s.instructor_id, nombre: TIPOS.find((t) => t.id === s.tipo_clase_id)!.nombre, inicio: s.inicio, fin: s.fin, estado: 'DADA', origen: 'BOTON',
  inicioReal: s.inicio, finReal: s.fin, retrasoMin: 0, porJornada: true, fueraDeJornada: false, revisada: false,
}));
const minutosDe = (s: { inicio: string; fin: string }) => (Date.parse(s.fin) - Date.parse(s.inicio)) / 60_000;
const hhmm = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' });
const etiquetaClase = (s: (typeof SESIONES)[number]) => `${TIPOS.find((t) => t.id === s.tipo_clase_id)!.nombre} · ${hhmm.format(new Date(s.inicio))} · ${SALAS.find((x) => x.id === s.sala_id)!.nombre}`;
const TARJETAS = EQUIPO.map((e, k) => {
  const suyas = SESIONES.filter((s) => s.instructor_id === e.id).sort((a, b) => a.inicio.localeCompare(b.inicio));
  const semana = Array.from({ length: 7 }, (_, d) => suyas.filter((s) => s.inicio.slice(0, 10) === dia(LUNES + d)));
  const ahora = suyas.find((s) => Date.parse(s.inicio) <= AHORA.getTime() && AHORA.getTime() <= Date.parse(s.fin));
  const proxima = suyas.find((s) => Date.parse(s.inicio) > AHORA.getTime());
  const mes = new Set(suyas.filter((s) => Date.parse(s.fin) < AHORA.getTime() && Date.parse(s.inicio) > AHORA.getTime() - 30 * 86_400_000).map((s) => s.id));
  const plazas = suyas.filter((s) => mes.has(s.id)).reduce((a, s) => a + s.aforo_maximo, 0);
  const horasMes = Math.round(DADAS_ESTE_MES.filter((s) => s.instructor_id === e.id).reduce((a, s) => a + minutosDe(s), 0) / 6) / 10;
  const tarifa = TARIFAS.find((t) => t.instructorId === e.id)!.tarifaHora;
  return {
    id: e.id, nombre: e.nombre, rol: e.rol, color: e.color, avatar: null, fotoUrl: null, activo: true, conAcceso: true, esYo: k === 0,
    semana: semana.map((d) => d.length), horasDia: semana.map((d) => (d.length ? d.map((s) => hhmm.format(new Date(s.inicio))).join(' · ') : null)),
    enClaseAhora: Boolean(ahora), claseHoyLabel: ahora ? etiquetaClase(ahora) : proxima?.inicio.slice(0, 10) === HOY ? etiquetaClase(proxima) : null,
    proximaClaseIso: proxima?.inicio ?? null, ultimaClaseIso: suyas.filter((s) => Date.parse(s.fin) < AHORA.getTime()).at(-1)?.inicio ?? null,
    email: `${e.nombre.split(' ')[0].toLowerCase()}@example.com`, telefono: `600 000 9${k}0`, ocupacionPct: Math.round((RESERVAS.filter((r) => mes.has(r.sesion_id)).length / plazas) * 100),
    valoracion: { media: [4.9, 4.8, 4.7][k], total: [64, 52, 47][k] }, clasesUltimos90Dias: suyas.filter((s) => Date.parse(s.fin) < AHORA.getTime()).length,
    horasMes, costeMes: tarifa === null ? null : Math.round(horasMes * tarifa), disponibilidadActualizadaEn: null, coincideContigo: null,
  };
});

const PRODUCTOS_POS = [
  ['Calcetines antideslizantes', 'Ropa', 12, 24], ['Botella de acero', 'Accesorios', 18, 9], ['Banda elástica', 'Accesorios', 9, 15], ['Esterilla de viaje', 'Accesorios', 35, 6], ['Agua', 'Bebidas', 1.5, 40],
].map(([nombre, categoria, precio, stock], i) => ({ id: `prod-${i}`, nombre, descripcion: null, categoria, precio, activo: true, stock, stockMinimo: 3, ivaPct: 21, imagenUrl: null, sku: null, codigoBarras: null }));
const VENTAS_HOY = [[41, 95, 'TARJETA', '09:42'], [40, 12, 'EFECTIVO', '09:20'], [39, 19, 'TARJETA', '08:55'], [38, 165, 'TARJETA', '08:03']] as const;
const CATALOGO_POS = {
  ivaDefecto: 21,
  cobro: { stripeConectado: true, datafonoEmparejado: true, datafonoProveedor: 'stripe', sumupDisponible: false },
  productos: PRODUCTOS_POS,
  planes: PLANES.map((p) => ({ id: p.id, nombre: p.nombre, descripcion: null, precio: p.precio, tipo: p.tipo, sesiones: p.sesiones, validezDias: p.validez_dias, ivaPct: 21 })),
  caja: { id: 'caja-1', fondoInicial: 100, abiertaEn: instante(0, '07:45'), abiertaPor: 'Elena Vidal' },
  hoy: {
    ventas: VENTAS_HOY.length, total: VENTAS_HOY.reduce((a, v) => a + v[1], 0), ticketMedio: VENTAS_HOY.reduce((a, v) => a + v[1], 0) / VENTAS_HOY.length,
    porMetodo: ['TARJETA', 'EFECTIVO'].map((m) => ({ metodo: m, n: VENTAS_HOY.filter((v) => v[2] === m).length, total: VENTAS_HOY.filter((v) => v[2] === m).reduce((a, v) => a + v[1], 0) })),
    ultimas: VENTAS_HOY.map(([numero, total, metodoPago, h], i) => ({ id: `vpos-${numero}`, numero, total, metodoPago, realizadaEn: instante(0, h), socioId: SOCIOS[i * 7].id })),
  },
};

const json = (r: Route, b: unknown) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });

async function estudioLleno(page: Page) {
  await page.clock.setFixedTime(AHORA);
  await montar(page);
  await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => json(r, { panelNuevo: true, shellNuevo: true, inicioAdaptativo: true, miWebNueva: true, miWebShopify: true }));
  await page.route((u) => u.pathname === '/api/notifications', (r) => json(r, { items: [], unread: 0 }));
  await page.route((u) => u.pathname === '/api/socios/solicitudes-derechos', (r) => json(r, { solicitudes: [] }));
  // La ruta real solo devuelve lo que cae entre `desde` y `hasta`: sin ese filtro el día del móvil junta nueve semanas.
  await page.route((u) => u.pathname === '/api/calendario', (r) => {
    const q = new URL(r.request().url()).searchParams;
    const [desde, hasta] = [Date.parse(q.get('desde') ?? '2000-01-01'), Date.parse(q.get('hasta') ?? '2100-01-01')];
    const enRango = SESIONES.filter((s) => Date.parse(s.inicio) >= desde && Date.parse(s.inicio) < hasta);
    const ids = new Set(enRango.map((s) => s.id));
    return json(r, {
    sesiones: enRango.map((s) => ({ id: s.id, studioId: STUDIO_ID, tipoClaseId: s.tipo_clase_id, salaId: s.sala_id, instructorId: s.instructor_id, inicio: s.inicio, fin: s.fin, aforoMaximo: s.aforo_maximo, cancelada: false, notas: null, precioPuntual: null, serieId: s.serie_id })),
    reservas: RESERVAS.filter((x) => ids.has(x.sesion_id)).map((x) => ({ id: x.id, studioId: STUDIO_ID, sesionId: x.sesion_id, socioId: x.socio_id, estado: x.estado, spotId: null, posicionEspera: null, ofertaExpiraEn: null, checkInEn: x.check_in_en, creadoEn: x.creado_en, confirmacionPedidaEn: null, confirmadoEn: null, recordatorioConfirmacionEn: null, valoracionExperiencia: null, canceladaTardia: false })),
    sustituciones: [], salas: SALAS.map((s) => ({ id: s.id, studioId: STUDIO_ID, nombre: s.nombre, capacidad: s.capacidad })),
    instructores: EQUIPO.map((e) => ({ id: e.id, studioId: STUDIO_ID, nombre: e.nombre, rol: e.rol, color: e.color, activo: true })),
    horaApertura: '07:00', horaCierre: '21:00', horarioSemana: [], rol: 'PROPIETARIO',
    });
  });
  await page.route('**/rest/v1/studios**', (r) => json(r, {
    id: STUDIO_ID, nombre: 'Estudio Alma', slug: 'estudio-alma', owner_auth_user_id: 'auth-e2e-duena', email: 'hola@example.com', moneda: 'EUR', iva_por_defecto: 21, nif: 'B00000000', stripe_account_id: 'acct_ejemplo', direccion: 'Calle del Olivo 12', ciudad: 'Madrid', onboarding_descartado_en: instante(-90, '10:00'),
  }));
  const tablas: Record<string, unknown[]> = {
    instructores: EQUIPO, socios: SOCIOS, planes_tarifa: PLANES, suscripciones: SUSCRIPCIONES, salas: SALAS, tipos_clase: TIPOS, sesiones: SESIONES, reservas: RESERVAS, recibos: RECIBOS, facturas: [], productos_pos: [],
  };
  // Con paginación, como PostgREST: el panel pide de mil en mil hasta que una página viene corta, y devolverle siempre la lista
  // entera (aquí hay más de mil reservas) lo deja pidiendo sin fin y en blanco.
  for (const [tabla, filas] of Object.entries(tablas)) await page.route(`**/rest/v1/${tabla}**`, (r) => {
    const q = new URL(r.request().url()).searchParams;
    const desde = Number(q.get('offset') ?? 0);
    return json(r, filas.slice(desde, desde + Number(q.get('limit') ?? filas.length)));
  });
  await page.route((u) => u.pathname === '/api/equipo/tarjetas', (r) => json(r, { items: TARJETAS, esInstructora: false }));
  await page.route((u) => u.pathname === '/api/equipo/tarifas', (r) => json(r, { items: TARIFAS }));
  await page.route((u) => u.pathname === '/api/equipo/jornadas', (r) => json(r, { jornadas: JORNADAS, cambios: {}, resumen: ['ins-marta', 'ins-hugo'].map((id) => {
    const suyas = JORNADAS.filter((j) => j.instructorId === id);
    return { instructorId: id, minutos: suyas.reduce((a, j) => a + j.minutos, 0), jornadas: suyas.length, abiertas: 0, aRevisar: 0 };
  }) }));
  await page.route((u) => u.pathname === '/api/equipo/clases', (r) => json(r, { clases: CLASES_DEL_MES, cambios: {}, resumen: ['ins-marta', 'ins-hugo'].map((id) => {
    const suyas = CLASES_DEL_MES.filter((c) => c.instructorId === id);
    return { instructorId: id, dadas: suyas.length, minutosDados: suyas.reduce((a, c) => a + minutosDe(c), 0), sinConfirmar: 0, noDadasPorRevisar: 0, fueraDeJornada: 0 };
  }) }));
  await page.route((u) => u.pathname === '/api/pos/catalogo', (r) => json(r, CATALOGO_POS));
  await page.route((u) => u.pathname === '/api/pos/venta/presupuesto', (r) => json(r, { total: 95, matricula: 0, matriculaPlanId: null }));
  await page.route((u) => u.pathname === '/api/pos/caja', (r) => json(r, { caja: CATALOGO_POS.caja, esperado: 112, movimientos: [] }));
  await page.route('**/rest/v1/rpc/socios_datos_privados**', (r) => json(r, SOCIOS.map((s) => ({ id: s.id, nif: null, aceptacion_firma: s.aceptacion_firma }))));
}

/**
 * El Inicio enseña la app del estudio DE VERDAD en un marco: aquí se le contestan los datos de una clienta de ejemplo, con las mismas
 * clases que el calendario del panel. Va después de `estudioLleno` (en Playwright gana la última ruta registrada).
 */
async function appDelEstudio(page: Page) {
  const semana = SESIONES.filter((s) => s.inicio >= dia(0) && s.inicio < dia(8));
  const suya = semana.find((s) => s.tipo_clase_id === 'tc-reformer' && s.inicio.startsWith(instante(0, '19:00').slice(0, 13)))!;
  const f = fixtureSociaLista() as unknown as Record<string, unknown>;
  Object.assign(f.studio as object, { nombre: 'Estudio Alma', slug: 'estudio-alma', ciudad: 'Madrid', direccion: 'Calle del Olivo 12', email: 'hola@example.com', telefono: '' });
  f.tiposClase = TIPOS.map((t) => ({ id: t.id, studioId: STUDIO_ID, nombre: t.nombre, color: t.color, nivel: 'TODOS', ventanaCancelacionHoras: null }));
  f.salas = SALAS.map((s) => ({ id: s.id, studioId: STUDIO_ID, nombre: s.nombre, capacidad: s.capacidad }));
  f.instructores = EQUIPO.map((e) => ({ id: e.id, studioId: STUDIO_ID, nombre: e.nombre, rol: e.rol }));
  f.planesTarifa = [{ id: 'pl-bono10', studioId: STUDIO_ID, nombre: 'Bono 10 Reformer', tipo: 'BONO', sesiones: 10, precio: 165, activo: true }];
  f.sesiones = semana.map((s) => ({ id: s.id, studioId: STUDIO_ID, tipoClaseId: s.tipo_clase_id, salaId: s.sala_id, instructorId: s.instructor_id, inicio: s.inicio, fin: s.fin, aforoMaximo: s.aforo_maximo, cancelada: false }));
  Object.assign((f.socia as { socio: object }).socio, { nombre: 'Lucía', apellidos: 'Gómez', email: 'cliente0@example.com' });
  Object.assign(f.socia as object, {
    reservas: [{ id: 'res-app', socioId: SOCIO_ID, sesionId: suya.id, estado: 'CONFIRMADA', creadoEn: instante(-3, '10:00') }],
    suscripciones: [{ id: 'sus-app', socioId: SOCIO_ID, planId: 'pl-bono10', estado: 'ACTIVA', sesionesRestantes: 6, fechaInicio: dia(-20), fechaFin: dia(60) }],
  });
  await page.route((u) => u.pathname === '/api/public/studio-data', (r) => json(r, f));
  await page.route((u) => u.pathname === '/api/public/session', (r) => json(r, { socioId: SOCIO_ID, nombre: 'Lucía Gómez', email: 'cliente0@example.com' }));
  await page.route((u) => u.pathname === '/api/public/aforo', (r) => json(r, { sesionIds: semana.map((s) => s.id), aforoReservas: [] }));
  await page.route((u) => u.pathname === '/api/onboarding/puede-reservar', (r) => json(r, { estado: 'SI' }));
  // `automatizaciones` y `listo`, aparcadas: es el Inicio de un estudio que ya trabaja, no el de uno que se está montando.
  const vista = { hasta: null, por: 'auth-e2e-duena', en: instante(-30, '10:00') };
  await page.route((u) => u.pathname === '/api/inicio', (r) => json(r, { aparcadas: { automatizaciones: vista, listo: vista }, edicion: null }));
  await page.route((u) => u.pathname === '/api/asistente/saldo', (r) => json(r, { disponible: true }));
  await page.route((u) => u.pathname === '/api/asistente/conversaciones', (r) => json(r, { conversaciones: [] }));
  await page.route('**/api/theme**', (r) => json(r, r.request().frame() === page.mainFrame()
    ? { primary: '#343825', secondary: '#5A6142', logoUrl: null, radius: 12 }
    : { primary: '#214E36', secondary: '#214E36', logoUrl: null, radius: 12 }));
  await page.addInitScript(() => localStorage.setItem('sb-portal-auth', JSON.stringify({
    access_token: 't', refresh_token: 'r', expires_at: 4102444800, expires_in: 9e8, token_type: 'bearer',
    user: { id: 'auth-app', email: 'cliente0@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
  })));
}

/** La app del marco carga aparte y el servidor de e2e la llama «Tentare»: se espera a que esté y se le pone el nombre del ejemplo. */
async function laAppDelMarco(page: Page) {
  const marco = page.frameLocator('[data-testid="vista-de-tu-app"] iframe');
  await marco.getByText('Mensaje', { exact: true }).first().waitFor({ timeout: 90_000 });
  await page.waitForTimeout(1500);
  await marco.locator('body').evaluate((body) => {
    const w = body.ownerDocument.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const t = n.textContent!.trim();
      if (t === 'Tentare') n.textContent = 'Estudio Alma';
      else if (t === 'T') n.textContent = 'A';
      else if (t === 'Buscar en Tentare') n.textContent = 'Buscar en Estudio Alma';
    }
  });
}

/** La Caja con una venta a medias: el bono de Lucía, listo para cobrar. */
async function ventaAMedias(page: Page) {
  await page.getByRole('button', { name: /^Bono 10 Mat/ }).first().click();
  const buscar = page.getByLabel('Buscar').first();
  if (!await buscar.isVisible()) return;
  await buscar.fill('Lucía Gómez');
  await page.getByRole('button', { name: 'Lucía Gómez' }).first().click();
}

const PANTALLAS: Array<{ nombre: string; ruta: string }> = [
  { nombre: 'inicio', ruta: 'dashboard' },
  { nombre: 'calendario', ruta: 'calendario' },
  { nombre: 'cobros', ruta: 'cobros' },
  { nombre: 'clientes', ruta: 'clientas' },
  { nombre: 'informes', ruta: 'informes' },
  { nombre: 'traer-datos', ruta: 'migracion' },
  // Las de las páginas de funciones (components/funcionalidades/portadas.ts).
  { nombre: 'planes', ruta: 'productos' },
  { nombre: 'ficha', ruta: 'clientas/soc-0' },
  { nombre: 'equipo', ruta: 'equipo' },
  { nombre: 'fichajes', ruta: 'equipo/tiempo-trabajado' },
  { nombre: 'caja', ruta: 'pos' },
  { nombre: 'facturas', ruta: 'facturas' },
  { nombre: 'citas', ruta: 'citas' },
  { nombre: 'cierre', ruta: 'cierre' },
  { nombre: 'autopilot', ruta: 'rendimiento?tab=autopilot' },
  { nombre: 'politicas', ruta: 'configuracion/politicas' },
  { nombre: 'sustituciones', ruta: 'sustituciones' },
];
const SOLO = process.env.LANDING_SOLO?.split(',');

for (const [sufijo, ancho, alto] of [['', 1440, 895], ['-movil', 390, 700]] as const) {
  test.describe(`panel a ${ancho}`, () => {
    test.use({ viewport: { width: ancho, height: alto }, deviceScaleFactor: 2, timezoneId: 'Europe/Madrid', serviceWorkers: 'block' });
    for (const p of PANTALLAS.filter((x) => !SOLO || SOLO.includes(x.nombre))) {
      test(`${p.nombre}${sufijo}`, async ({ page }) => {
        mkdirSync(CARPETA!, { recursive: true });
        await estudioLleno(page);
        if (p.nombre === 'inicio') await appDelEstudio(page);
        await ir(page, p.ruta);
        if (p.nombre === 'inicio') await laAppDelMarco(page);
        if (p.nombre === 'caja' && ancho > 1000) await ventaAMedias(page);
        await page.waitForFunction(() => !document.querySelector('.animate-pulse:not([data-en-vivo])'), null, { timeout: 60_000 }).catch(() => {});
        await page.waitForTimeout(1200);
        // El botón flotante de ayuda no aporta nada en una captura.
        await page.addStyleTag({ content: '.panel-wa-fab, nextjs-portal { display: none !important; }' });
        await expect(page.locator('main').first()).toBeVisible();
        await page.screenshot({ path: `${CARPETA}/${p.nombre}${sufijo}.png` });
      });
    }
  });
}
