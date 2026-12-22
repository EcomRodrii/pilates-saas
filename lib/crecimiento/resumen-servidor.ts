// La mitad de servidor del Resumen de Rendimiento (resumen.ts, que es pura). Solo lee.
//
// Va con service-role, sin RLS: el estudio sale siempre de la sesión de quien pide
// y cada consulta se acota a él. TODAS lanzan si no pueden leer: un cero diría «no
// ha pasado nada» cuando lo que hay es un fallo.
import { requireSupabaseAdmin } from '@/lib/db/supabase-admin';
import { todasLasFilas, type Pagina } from '@/lib/clientas/estado-servidor';
import { cuandoEmpezoCadaClienta } from '@/lib/informes/cohortes';
import { contarPlazasLibres } from '@/lib/calendario/plazas-libres-servidor';
import { lecturasPlazasLibres } from '@/lib/calendario/plazas-libres-lecturas';
import { mensajeParaSocia } from '@/lib/decision/mensajes-socia';
import { hoyEnEstudio, masDias } from '@/lib/utils';
import type { LeadStage } from '@/lib/types';
import { PREFIJO_CAMPANA } from './campanas.ts';
import {
  DIAS_INGRESOS_CAMPANA, cifraDelPeriodo, esDeCampana, ingresosDeCampanas, periodoDelResumen, plazasLlenadas, reservasPorOrigen,
  type Cifra, type DiasResumen, type InvitacionEnviada, type OrigenReservas, type PeriodoResumen, type Punto, type ReservaDeClase,
} from './resumen.ts';

const MS_DIA = 86400000;
/** Cuántos ids caben en un `in(...)` sin pasarse del largo de la URL. */
const IDS_POR_CONSULTA = 100;
const OCUPAN = ['CONFIRMADA', 'ASISTIDA', 'NO_ASISTIO'];
/** Una invitación solo llena una clase futura: con un año se cubre cualquier antelación. */
const DIAS_INVITACION = 365;
/** La regla de las clases flojas (agenda.ts, A4) mira hasta 14 días vista. */
const DIAS_CLASES = 15;
const CLASES_A_LA_VISTA = 3;
/** La lista entera de Oportunidades: un tope de sensatez, no de diseño. */
const CLASES_EN_LISTA = 50;

async function filas<T>(que: string, pagina: (d: number, h: number) => unknown): Promise<T[]> {
  const r = await todasLasFilas<T>((d, h) => pagina(d, h) as Pagina<T>);
  if (r.error) throw new Error(`resumen: no se ha podido leer ${que}: ${r.error.message}`);
  return r.data;
}

/** Como `filas`, para una lista de ids que no cabe entera en una URL. */
async function filasDe<T>(que: string, ids: readonly string[], pagina: (trozo: string[], d: number, h: number) => unknown): Promise<T[]> {
  const unicos = [...new Set(ids)].filter(Boolean);
  const todo: T[] = [];
  for (let i = 0; i < unicos.length; i += IDS_POR_CONSULTA) {
    const trozo = unicos.slice(i, i + IDS_POR_CONSULTA);
    todo.push(...await filas<T>(que, (d, h) => pagina(trozo, d, h)));
  }
  return todo;
}

/** Un instante seguro antes de que empiece ese día del estudio; el día exacto lo pone `hoyEnEstudio`. */
const antesDe = (dia: string) => `${masDias(dia, -1)}T00:00:00.000Z`;
const diaDe = (iso: string) => hoyEnEstudio(new Date(iso));

export interface CifrasResumen {
  periodo: PeriodoResumen;
  /** `null`: quien mira no ve el dinero del estudio. Nunca un cero en su lugar. */
  ingresosCampanas: Cifra | null;
  reservasCampanas: Cifra;
  clientasNuevas: Cifra;
  /** `null`: «Llenar clases» no está en su plan o no es para su rol. */
  plazasLlenadas: Cifra | null;
  /** Todas las reservas web del periodo, también las que no son de campañas. */
  reservasPorOrigen: OrigenReservas[];
}

export async function cifrasDelResumen(p: {
  studioId: string; dias: DiasResumen; verDinero: boolean; verOportunidades: boolean; ahora: Date;
}): Promise<CifrasResumen> {
  const { studioId } = p;
  const admin = requireSupabaseAdmin();
  const periodo = periodoDelResumen(hoyEnEstudio(p.ahora), p.dias);
  const [web, nuevas, ingresos, plazas] = await Promise.all([
    filas<{ origen: string | null; creado_en: string }>('las reservas web', (d, h) => admin.from('widget_eventos').select('id, origen, creado_en')
      .eq('studio_id', studioId).eq('tipo', 'booking_completed').gte('creado_en', antesDe(periodo.anterior.desde)).order('id').range(d, h)),
    diasDeNuevas(studioId, periodo),
    p.verDinero ? puntosDeIngresos(studioId, periodo) : null,
    p.verOportunidades ? plazasDesde(studioId, periodo.anterior.desde) : null,
  ]);
  const reservas = web.map(e => ({ origen: e.origen, dia: diaDe(e.creado_en) }));
  return {
    periodo,
    ingresosCampanas: ingresos && cifraDelPeriodo(periodo, ingresos),
    reservasCampanas: cifraDelPeriodo(periodo, reservas.filter(r => esDeCampana(r.origen)).map(r => ({ dia: r.dia, valor: 1 }))),
    clientasNuevas: cifraDelPeriodo(periodo, nuevas.map(dia => ({ dia, valor: 1 }))),
    plazasLlenadas: plazas && cifraDelPeriodo(periodo, plazas.map(x => ({ dia: diaDe(x.reservadaEn), valor: 1 }))),
    reservasPorOrigen: await conNombres(studioId, reservas
      .filter(r => r.dia >= periodo.actual.desde && r.dia <= periodo.actual.hasta).map(r => r.origen)),
  };
}

async function conNombres(studioId: string, origenes: (string | null)[]): Promise<OrigenReservas[]> {
  const admin = requireSupabaseAdmin();
  // Solo lo que puede ser un id: los eventos anteriores al 19-dic-2026 guardaban el texto de la URL sin limpiar.
  const quizaSocias = origenes.filter((o): o is string => !!o && !esDeCampana(o) && /^[A-Za-z0-9_-]{1,64}$/.test(o));
  const [campanas, socias] = await Promise.all([
    filas<{ etiqueta: string; nombre: string }>('las campañas', (d, h) => admin.from('campanas_enlace').select('id, etiqueta, nombre')
      .eq('studio_id', studioId).order('id').range(d, h)),
    // También las dadas de baja o borradas: su enlace sigue siendo una recomendación.
    filasDe<{ id: string }>('las recomendaciones', quizaSocias, (ids, d, h) => admin.from('socios').select('id')
      .eq('studio_id', studioId).in('id', ids).order('id').range(d, h)),
  ]);
  return reservasPorOrigen(origenes, new Map(campanas.map(c => [c.etiqueta, c.nombre])), new Set(socias.map(s => s.id)));
}

/** El día en que empezó cada clienta nueva de los dos periodos: la regla de Informes, con solo las reservas que hacen falta. */
async function diasDeNuevas(studioId: string, periodo: PeriodoResumen): Promise<string[]> {
  const admin = requireSupabaseAdmin();
  const [socios, suscripciones, planes] = await Promise.all([
    filas<{ id: string; lead_stage: string | null }>('las fichas', (d, h) => admin.from('socios').select('id, lead_stage')
      .eq('studio_id', studioId).is('borrado_en', null).order('id').range(d, h)),
    filas<{ socio_id: string; plan_id: string; fecha_inicio: string }>('las compras', (d, h) => admin.from('suscripciones').select('id, socio_id, plan_id, fecha_inicio')
      .eq('studio_id', studioId).order('id').range(d, h)),
    filas<{ id: string; es_prueba: boolean | null }>('las tarifas', (d, h) => admin.from('planes_tarifa').select('id, es_prueba')
      .eq('studio_id', studioId).order('id').range(d, h)),
  ]);
  const datos = {
    socios: socios.map(s => ({ id: s.id, leadStage: (s.lead_stage ?? undefined) as LeadStage | undefined })),
    suscripciones: suscripciones.map(s => ({ socioId: s.socio_id, planId: s.plan_id, fechaInicio: s.fecha_inicio })),
    planesTarifa: planes.map(x => ({ id: x.id, esPrueba: x.es_prueba === true })),
  };
  const hoy = periodo.actual.hasta;
  const enPeriodo = (empezaron: Map<string, string>) => [...empezaron].filter(([, dia]) => dia >= periodo.anterior.desde);
  const candidatas = enPeriodo(cuandoEmpezoCadaClienta({ ...datos, reservas: [], sesiones: [] }, hoy)).map(([id]) => id);
  // Sus reservas, para dejar fuera a quien ya venía de antes.
  const reservas = await filasDe<{ socio_id: string; sesion_id: string; estado: 'CONFIRMADA' | 'ASISTIDA' | 'NO_ASISTIO'; sesiones: { inicio: string } }>(
    'las reservas de las nuevas', candidatas, (ids, d, h) => admin.from('reservas').select('id, socio_id, sesion_id, estado, sesiones!inner(inicio)')
      .eq('studio_id', studioId).in('socio_id', ids).in('estado', OCUPAN).order('id').range(d, h));
  const empezaron = cuandoEmpezoCadaClienta({
    ...datos,
    reservas: reservas.map(r => ({ socioId: r.socio_id, sesionId: r.sesion_id, estado: r.estado })),
    sesiones: reservas.map(r => ({ id: r.sesion_id, inicio: r.sesiones.inicio })),
  }, hoy);
  return enPeriodo(empezaron).map(([, dia]) => dia);
}

async function puntosDeIngresos(studioId: string, periodo: PeriodoResumen): Promise<Punto[]> {
  const admin = requireSupabaseAdmin();
  // Quien se dio de alta 30 días antes del periodo ya no suma en él: no hace falta ni leer sus cobros.
  const clientas = await filas<{ id: string; origen_lead: string | null; fecha_alta: string | null }>('las altas por campaña', (d, h) => admin.from('socios').select('id, origen_lead, fecha_alta')
    .eq('studio_id', studioId).is('borrado_en', null).like('origen_lead', `${PREFIJO_CAMPANA}%`)
    .gte('fecha_alta', antesDe(masDias(periodo.anterior.desde, -DIAS_INGRESOS_CAMPANA))).order('id').range(d, h));
  const recibos = await filasDe<{ socio_id: string | null; estado: string; importe: number; importe_devuelto: number | null; fecha_cobro: string }>(
    'sus cobros', clientas.map(c => c.id), (ids, d, h) => admin.from('recibos')
      .select('id, socio_id, estado, importe, importe_devuelto, fecha_cobro').eq('studio_id', studioId).in('socio_id', ids)
      .gte('fecha_cobro', periodo.anterior.desde).lte('fecha_cobro', periodo.actual.hasta).order('id').range(d, h));
  return ingresosDeCampanas(
    clientas.map(c => ({ id: c.id, origen: c.origen_lead, diaAlta: c.fecha_alta ? diaDe(c.fecha_alta) : null })),
    recibos.map(r => ({ socioId: r.socio_id, estado: r.estado, importe: r.importe, importeDevuelto: r.importe_devuelto, fechaCobro: r.fecha_cobro })),
  );
}

type FInvitacion = { socio_id: string; sesion_id: string; resuelto_en: string; resuelto_por: string | null };
const enviada = (f: FInvitacion): InvitacionEnviada => ({ socioId: f.socio_id, sesionId: f.sesion_id, enviadaEn: f.resuelto_en, automatica: f.resuelto_por === 'AUTONOMIA' });

/** Las plazas llenadas por invitación desde un día (y algo antes: el día exacto lo filtra quien pinta). */
async function plazasDesde(studioId: string, desde: string) {
  const admin = requireSupabaseAdmin();
  const invitaciones = await filas<FInvitacion>('las invitaciones', (d, h) => admin.from('recomendaciones').select('id, socio_id, sesion_id, resuelto_en, resuelto_por')
    .eq('studio_id', studioId).eq('tipo', 'INVITAR_A_CLASE').eq('estado', 'EJECUTADA').not('socio_id', 'is', null).not('sesion_id', 'is', null)
    .gte('resuelto_en', antesDe(masDias(desde, -DIAS_INVITACION))).order('id').range(d, h));
  return plazasLlenadas(invitaciones.map(enviada), await reservasDeClases(studioId, invitaciones.map(i => i.sesion_id), antesDe(desde)));
}

async function reservasDeClases(studioId: string, sesionIds: string[], desdeIso: string): Promise<ReservaDeClase[]> {
  const filasReserva = await filasDe<{ socio_id: string | null; sesion_id: string; creado_en: string }>('las reservas de esas clases', sesionIds,
    (ids, d, h) => requireSupabaseAdmin().from('reservas').select('id, socio_id, sesion_id, creado_en')
      .eq('studio_id', studioId).in('sesion_id', ids).in('estado', OCUPAN).gte('creado_en', desdeIso).order('id').range(d, h));
  return filasReserva.flatMap(r => (r.socio_id ? [{ socioId: r.socio_id, sesionId: r.sesion_id, creadaEn: r.creado_en }] : []));
}

export interface ClasePorLlenar {
  sesionId: string;
  recomendacionId: string;
  nombre: string;
  /** «Lucía · Sala 1»; `null` si no se sabe ninguna de las dos. */
  donde: string | null;
  inicio: string;
  /** Leídas ahora, no las del análisis. */
  reservadas: number;
  aforo: number;
  libres: number;
  /** Cuántas clientas encajaban al analizarla; al abrirla se vuelve a comprobar una a una. */
  encajan: number | null;
  /** Invitaciones que ya han salido y cuántas de esas clientas han reservado. */
  invitadas: number;
  reservaron: number;
}

export interface OportunidadesResumen {
  /** Las primeras que tocan, y cuántas hay en total. */
  clasesPorLlenar: { total: number; clases: ClasePorLlenar[] };
  /** Lo que Autopilot ha hecho SOLO en el mes del estudio; lo que aprobó la propietaria no es suyo. */
  autopilotEsteMes: { desde: string; mensajes: number; clientasRecuperadas: number; plazasLlenadas: number };
}

export async function oportunidadesDelResumen(studioId: string, ahora: Date): Promise<OportunidadesResumen> {
  const [clasesPorLlenar, autopilotEsteMes] = await Promise.all([clasesFlojas(studioId, ahora, CLASES_A_LA_VISTA), autopilotDelMes(studioId, ahora)]);
  return { clasesPorLlenar, autopilotEsteMes };
}

/** Todas las clases por llenar, para la tabla de Oportunidades. */
export function clasesPorLlenar(studioId: string, ahora: Date): Promise<OportunidadesResumen['clasesPorLlenar']> {
  return clasesFlojas(studioId, ahora, CLASES_EN_LISTA);
}

/** Las clases que el motor ha marcado como flojas y que siguen teniendo sitio. */
async function clasesFlojas(studioId: string, ahora: Date, cuantas: number): Promise<OportunidadesResumen['clasesPorLlenar']> {
  const admin = requireSupabaseAdmin();
  const avisos = await filas<{ id: string; sesion_id: string; datos_usados: Record<string, unknown> | null }>('las clases flojas', (d, h) => admin.from('recomendaciones')
    .select('id, sesion_id, datos_usados').eq('studio_id', studioId).eq('tipo', 'LLENAR_PLAZAS').eq('estado', 'PENDIENTE')
    .not('sesion_id', 'is', null).gt('expira_en', ahora.toISOString()).order('id').range(d, h));
  if (avisos.length === 0) return { total: 0, clases: [] };
  const avisoDe = new Map(avisos.map(a => [a.sesion_id, a]));
  const { sesiones } = await contarPlazasLibres(lecturasPlazasLibres(admin, studioId), {
    desdeIso: ahora.toISOString(), hastaIso: new Date(ahora.getTime() + DIAS_CLASES * MS_DIA).toISOString(), ahoraMs: ahora.getTime(),
  });
  const flojas = sesiones.filter(s => avisoDe.has(s.id) && !s.cancelada && !s.cerrado && s.libres > 0)
    .sort((a, b) => Date.parse(a.inicio) - Date.parse(b.inicio));
  const visibles = flojas.slice(0, cuantas);
  const ids = visibles.map(s => s.id);
  const [donde, tipos, invitaciones] = await Promise.all([
    dondeSon(studioId, ids),
    filasDe<{ id: string; nombre: string | null }>('los tipos de clase', visibles.map(s => s.tipoClaseId), (xs, d, h) => admin.from('tipos_clase').select('id, nombre')
      .eq('studio_id', studioId).in('id', xs).order('id').range(d, h)),
    filasDe<FInvitacion>('sus invitaciones', ids, (xs, d, h) => admin.from('recomendaciones').select('id, socio_id, sesion_id, resuelto_en, resuelto_por')
      .eq('studio_id', studioId).eq('tipo', 'INVITAR_A_CLASE').eq('estado', 'EJECUTADA').in('sesion_id', xs)
      .not('socio_id', 'is', null).not('resuelto_en', 'is', null).order('id').range(d, h)),
  ]);
  const desde = invitaciones.reduce<string | null>((m, i) => (!m || Date.parse(i.resuelto_en) < Date.parse(m) ? i.resuelto_en : m), null);
  const llenadas = desde ? plazasLlenadas(invitaciones.map(enviada), await reservasDeClases(studioId, ids, desde)) : [];
  const nombreDe = new Map(tipos.map(t => [t.id, t.nombre?.trim()]));
  return {
    total: flojas.length,
    clases: visibles.map(s => {
      const aviso = avisoDe.get(s.id)!;
      const encajan = aviso.datos_usados?.candidatasCompatibles;
      return {
        sesionId: s.id, recomendacionId: aviso.id, nombre: nombreDe.get(s.tipoClaseId) || 'Clase', donde: donde.get(s.id) ?? null, inicio: s.inicio,
        reservadas: s.ocupadas, aforo: s.aforo, libres: s.libres,
        encajan: typeof encajan === 'number' ? encajan : null,
        invitadas: invitaciones.filter(i => i.sesion_id === s.id).length,
        reservaron: llenadas.filter(x => x.sesionId === s.id).length,
      };
    }),
  };
}

/** «Lucía · Sala 1» de cada clase: con quién y dónde, lo que se sepa. */
async function dondeSon(studioId: string, ids: string[]): Promise<Map<string, string>> {
  const admin = requireSupabaseAdmin();
  const sesiones = await filasDe<{ id: string; instructor_id: string | null; sala_id: string | null }>('dónde son esas clases', ids, (xs, d, h) => admin.from('sesiones')
    .select('id, instructor_id, sala_id').eq('studio_id', studioId).in('id', xs).order('id').range(d, h));
  const nombres = async (tabla: 'instructores' | 'salas', de: (string | null)[]) => new Map((await filasDe<{ id: string; nombre: string | null }>(`los nombres de ${tabla}`,
    de.filter((x): x is string => !!x), (xs, d, h) => admin.from(tabla).select('id, nombre').eq('studio_id', studioId).in('id', xs).order('id').range(d, h))).map(f => [f.id, f.nombre?.trim()]));
  const [quien, sala] = await Promise.all([nombres('instructores', sesiones.map(s => s.instructor_id)), nombres('salas', sesiones.map(s => s.sala_id))]);
  return new Map(sesiones.flatMap(s => {
    const texto = [s.instructor_id && quien.get(s.instructor_id), s.sala_id && sala.get(s.sala_id)].filter(Boolean).join(' · ');
    return texto ? [[s.id, texto] as const] : [];
  }));
}

async function autopilotDelMes(studioId: string, ahora: Date): Promise<OportunidadesResumen['autopilotEsteMes']> {
  const admin = requireSupabaseAdmin();
  const desde = `${hoyEnEstudio(ahora).slice(0, 7)}-01`;
  const [hechas, volvieron, plazas] = await Promise.all([
    filas<{ tipo: string; accion: { tipo?: string } | null; datos_usados: Parameters<typeof mensajeParaSocia>[1] | null; resuelto_en: string }>('lo que hizo Autopilot', (d, h) => admin.from('recomendaciones')
      .select('id, tipo, accion, datos_usados, resuelto_en').eq('studio_id', studioId).eq('resuelto_por', 'AUTONOMIA').eq('estado', 'EJECUTADA')
      .not('socio_id', 'is', null).gte('resuelto_en', antesDe(desde)).order('id').range(d, h)),
    // Se mide a los 14 días: cuenta en el mes en que se comprobó que volvió, no en el del mensaje.
    filas<{ medido_en: string; recomendaciones: { socio_id: string | null } }>('quién ha vuelto', (d, h) => admin.from('recomendacion_outcomes')
      .select('id, medido_en, recomendaciones!inner(socio_id, tipo, resuelto_por)').eq('studio_id', studioId).eq('outcome', 'POSITIVO')
      .eq('recomendaciones.resuelto_por', 'AUTONOMIA').in('recomendaciones.tipo', ['RECUPERAR_SOCIA', 'ENVIAR_REACTIVACION'])
      .gte('medido_en', antesDe(desde)).order('id').range(d, h)),
    plazasDesde(studioId, desde),
  ]);
  // «Hecha» no siempre es un mensaje: los avisos internos y los que no tenían texto para ella no salieron.
  const escribio = (r: (typeof hechas)[number]) => (r.accion?.tipo === 'ENVIAR_EMAIL' || r.accion?.tipo === 'CONTACTO_MANUAL')
    && mensajeParaSocia(r.tipo, r.datos_usados ?? {}, '') !== null;
  return {
    desde,
    mensajes: hechas.filter(r => diaDe(r.resuelto_en) >= desde && escribio(r)).length,
    clientasRecuperadas: new Set(volvieron.filter(v => diaDe(v.medido_en) >= desde).map(v => v.recomendaciones.socio_id)).size,
    plazasLlenadas: plazas.filter(x => x.automatica && diaDe(x.reservadaEn) >= desde).length,
  };
}
