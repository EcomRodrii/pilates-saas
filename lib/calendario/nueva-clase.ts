// «Nueva clase» del calendario: lo que el formulario calcula antes de crear.
//
// Cuatro cosas que antes vivían sueltas en la página, o que no existían:
//
//  · La hora de fin sale de la duración del tipo de clase, pero solo hasta que
//    la propietaria la toca a mano (`finConDuracion`). Antes, cambiar la hora de
//    inicio pisaba la de fin que había escrito.
//  · Las fechas de una clase que se repite (`fechasDeRepeticion`): días de la
//    semana y «hasta el…», contadas en días del ESTUDIO, nunca con `Date` del
//    navegador.
//  · Los solapes, comprobados en TODAS esas fechas (`planDeFechas`). Antes solo
//    se miraba la primera semana; si chocaba una posterior, la base de datos
//    rechazaba la serie entera y el aviso no decía qué fecha.
//  · Si la clase cae fuera del horario del estudio ese día o en un cierre
//    (`avisoHorario`, `cierreDeFecha`). Arrastrar una clase ya lo miraba; el
//    formulario, no.
//  · Qué pasa al llenarse (`fraseAlLlenarse`) y qué planes la incluyen
//    (`planesQueLaIncluyen`), con las reglas resueltas por
//    `reglasEfectivasDeTipo` — la misma resolución que «Así lo vive tu alumna».
//
// Puro: se prueba con `node --test`. Solo imports relativos con extensión.

import { detectarConflictos, type SlotSesion } from '../calendar-logic.ts';
import { diaSemanaLocal, esHoraHHMM, horaParedAInstante } from '../citas/slots.ts';
import { horaEstudio, masDias, TZ_ESTUDIO } from '../utils.ts';
import type { DiaHorario, PlanTarifa, Studio } from '../types.ts';
import type { CierreGuardado } from '../cierres/quitar-cierre.ts';
import { planCubreTipoClase } from '../bono-logic.ts';
import { reglasGuardadas, type TipoConReglas } from '../configuracion/reglas-reserva.ts';
import { reglasEfectivasDeTipo } from '../configuracion/linea-de-tiempo-reserva.ts';

/** Una clase que se repite llega, como mucho, a un año de la primera fecha. */
export const MAX_DIAS_REPETICION = 364;

const minutosDe = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const hhmmDe = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/**
 * La hora de fin con la duración del tipo de clase. Nunca pasa al día
 * siguiente: se queda en 23:59, igual que hacía el formulario de antes.
 * `null` si la hora de inicio no es válida o el tipo no tiene duración.
 */
export function finConDuracion(horaInicio: string, minutos: number | null | undefined): string | null {
  if (!esHoraHHMM(horaInicio) || !minutos || minutos <= 0) return null;
  const total = minutosDe(horaInicio) + minutos;
  return total >= 24 * 60 ? '23:59' : hhmmDe(total);
}

/**
 * ¿La hora de fin con la que llega el formulario es una decisión de alguien?
 * Solo si difiere de la que saldría con la duración del tipo. Sin tipo (o sin
 * duración) no hay nada con qué compararla: es la de por defecto y se puede
 * recalcular al elegir tipo o mover el inicio.
 */
export function finEscritoAMano(horaInicio: string, horaFin: string, duracionTipo: number | null | undefined): boolean {
  const automatica = finConDuracion(horaInicio, duracionTipo);
  return automatica != null && automatica !== horaFin;
}

/** Minutos de clase entre dos horas del mismo día. `null` si falta alguna o el fin no va después. */
export function minutosEntre(horaInicio: string, horaFin: string): number | null {
  if (!esHoraHHMM(horaInicio) || !esHoraHHMM(horaFin)) return null;
  const d = minutosDe(horaFin) - minutosDe(horaInicio);
  return d > 0 ? d : null;
}

/** «45 min», «1 h», «1 h 15 min». */
export function textoDuracion(minutos: number): string {
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/**
 * Cada cuánto se repite. `cadaSemanas` 1 = cada semana, 2 = cada dos…; `mensual`
 * = «el segundo martes de cada mes» (el que marque la primera fecha) y entonces
 * los días de la semana y `cadaSemanas` no cuentan. `renovar_serie` lee lo mismo
 * de `series.cada_semanas` / `series.semana_del_mes`.
 */
export interface Patron { cadaSemanas: number; mensual: boolean }
export const CADA_SEMANA: Patron = { cadaSemanas: 1, mensual: false };
export const MAX_CADA_SEMANAS = 8;

/** 1–4 = primera…cuarta vez que cae ese día en el mes; 5 = la última. */
export function semanaDelMes(fecha: string): number {
  return Math.ceil(Number(fecha.slice(8, 10)) / 7);
}

/** El `n`-ésimo `dia` de la semana del mes 'YYYY-MM' (n = 5: el último). */
export function fechaEnElMes(mes: string, dia: number, n: number): string {
  const primero = `${mes}-01`;
  let f = masDias(primero, (dia - diaSemanaLocal(primero) + 7) % 7);
  for (let i = 1; i < Math.min(n, 4); i++) f = masDias(f, 7);
  if (n >= 5 && masDias(f, 7).startsWith(mes)) f = masDias(f, 7);
  return f;
}

const mesSiguiente = (mes: string) => {
  const [a, m] = mes.split('-').map(Number);
  return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, '0')}`;
};

/** El lunes de la semana de esa fecha: las «cada N semanas» se cuentan por semanas enteras. */
const lunesDe = (fecha: string) => masDias(fecha, -((diaSemanaLocal(fecha) + 6) % 7));

/**
 * Las fechas ('YYYY-MM-DD') de `desde` a `hasta`, las dos incluidas, según el
 * patrón y los `dias` (0 = domingo, como `extract(dow)`). Vacío si el rango está
 * al revés o pasa del año: el formulario lo explica, no se recorta en silencio.
 */
export function fechasDeRepeticion(desde: string, hasta: string, dias: readonly number[], patron: Patron = CADA_SEMANA): string[] {
  if (!desde || !hasta || hasta < desde) return [];
  if (hasta > masDias(desde, MAX_DIAS_REPETICION)) return [];
  const out: string[] = [];
  if (patron.mensual) {
    const dia = diaSemanaLocal(desde);
    const n = semanaDelMes(desde);
    for (let mes = desde.slice(0, 7); mes <= hasta.slice(0, 7); mes = mesSiguiente(mes)) {
      const f = fechaEnElMes(mes, dia, n);
      if (f >= desde && f <= hasta) out.push(f);
    }
    return out;
  }
  if (dias.length === 0) return [];
  const quiero = new Set(dias);
  const cada = Math.max(1, Math.trunc(patron.cadaSemanas) || 1);
  // La semana cero es la de la PRIMERA clase, no la de `desde`: «desde el viernes,
  // los lunes, cada dos semanas» empieza el lunes siguiente, no dentro de diez días.
  let ancla: string | null = null;
  for (let f = desde; f <= hasta; f = masDias(f, 1)) {
    if (!quiero.has(diaSemanaLocal(f))) continue;
    ancla ??= lunesDe(f);
    const semanas = Math.round((Date.parse(lunesDe(f)) - Date.parse(ancla)) / (7 * 86_400_000));
    if (semanas % cada === 0) out.push(f);
  }
  return out;
}

/** «Después de N clases»: las N primeras fechas del patrón, con el tope de un año. */
export function fechasPorNumero(desde: string, numero: number, dias: readonly number[], patron: Patron = CADA_SEMANA): string[] {
  if (!desde || !(numero >= 1)) return [];
  return fechasDeRepeticion(desde, masDias(desde, MAX_DIAS_REPETICION), dias, patron).slice(0, Math.trunc(numero));
}

/**
 * «Sin fecha de fin» no crea clases infinitas: crea este primer tramo y la serie
 * queda con renovación automática, que la alarga cuando le quedan 30 días.
 */
export function hastaSinFin(desde: string, patron: Patron = CADA_SEMANA): string {
  const semanas = patron.mensual ? 26 : Math.ceil(13 / Math.max(1, patron.cadaSemanas)) * Math.max(1, patron.cadaSemanas);
  return hastaConPlazo(desde, semanas);
}

const ORDINALES = ['', 'primer', 'segundo', 'tercer', 'cuarto', 'último'];
const DIAS_LARGOS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/** «el cuarto martes de cada mes». */
export function textoMensual(desde: string): string {
  return `el ${ORDINALES[semanaDelMes(desde)]} ${DIAS_LARGOS[diaSemanaLocal(desde)]} de cada mes`;
}

const DIAS_CORTOS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];

/** «jue 6 nov». Sin reloj ni zona: es una fecha de calendario. */
export function fechaCorta(fecha: string): string {
  const [, m, d] = fecha.split('-').map(Number);
  return `${DIAS_CORTOS[diaSemanaLocal(fecha)]} ${d} ${MESES_CORTOS[m - 1]}`;
}

/** El cierre del centro que cubre esa fecha, si hay alguno. Las fechas van en día del estudio. */
export function cierreDeFecha(fecha: string, cierres: readonly CierreGuardado[]): CierreGuardado | null {
  return cierres.find(c => c.desde <= fecha && fecha <= c.hasta) ?? null;
}

/** Inicio y fin de la clase en esa fecha, como instantes (ISO), en hora del estudio. */
export function instantesDe(fecha: string, horaInicio: string, horaFin: string): { inicio: string; fin: string } {
  return {
    inicio: horaParedAInstante(fecha, horaInicio, TZ_ESTUDIO).toISOString(),
    fin: horaParedAInstante(fecha, horaFin, TZ_ESTUDIO).toISOString(),
  };
}

export interface FechaACrear {
  fecha: string;
  inicio: string;
  fin: string;
  salaId: string;
  instructorId: string;
  horaInicio: string;
  horaFin: string;
  /** Se cambió SOLO esta fecha: no es el patrón de la serie (`sesiones.es_excepcion`). */
  esExcepcion: boolean;
}

export interface FechaSaltada<T extends SlotSesion = SlotSesion> extends FechaACrear {
  sala: T[];
  instructor: T[];
  /** Solo se salta por cierre cuando se pide (`saltarCierres`): la clase que se repite. */
  cierre: CierreGuardado | null;
  /** Su hora ya ha pasado (solo si se da `ahora`). */
  pasada: boolean;
  /** La propietaria la ha quitado. */
  omitida: boolean;
}

/** Lo que se cambia en UNA fecha concreta, sin tocar el resto de la serie. */
export interface AjusteFecha {
  salaId?: string;
  instructorId?: string;
  horaInicio?: string;
  horaFin?: string;
  omitir?: boolean;
}

/**
 * Qué fechas se pueden crear y cuáles no, y por qué.
 *
 * Se salta una fecha si la sala está ocupada o la instructora ya da clase a esa
 * hora (lo mismo que rechazan `sesiones_sala_sin_solape` y
 * `sesiones_instructor_sin_solape`: dejarla en el lote haría que la base de
 * datos rechazara TODAS). Con `saltarCierres`, también si cae en un cierre del
 * centro: es lo que ya hace `renovar_serie` al alargar una serie, y en un cierre
 * `reservar_plaza` no deja reservar a nadie. Con `ahora`, también las que ya han
 * pasado.
 *
 * `horaPorDia` da otra hora a un día de la semana; `ajustes` cambia una sola
 * fecha (sala, instructora, hora u omitirla) y vuelve a comprobarla.
 */
export function planDeFechas<T extends SlotSesion>(p: {
  fechas: readonly string[];
  horaInicio: string;
  horaFin: string;
  salaId: string;
  instructorId: string;
  existentes: readonly T[];
  cierres?: readonly CierreGuardado[];
  saltarCierres?: boolean;
  horaPorDia?: Readonly<Record<number, { horaInicio: string; horaFin: string }>>;
  ajustes?: Readonly<Record<string, AjusteFecha>>;
  ahora?: number;
}): { crear: FechaACrear[]; saltadas: FechaSaltada<T>[] } {
  const crear: FechaACrear[] = [];
  const saltadas: FechaSaltada<T>[] = [];
  // Solo las que pueden chocar: con cientos de fechas y miles de clases, mirar
  // cada par sería lento en cada tecla.
  const salas = new Set([p.salaId, ...Object.values(p.ajustes ?? {}).map(a => a.salaId)].filter(Boolean));
  const personas = new Set([p.instructorId, ...Object.values(p.ajustes ?? {}).map(a => a.instructorId)].filter(Boolean));
  const candidatas = p.existentes.filter(s => !s.cancelada
    && ((s.salaId && salas.has(s.salaId)) || (s.instructorId && personas.has(s.instructorId))));
  for (const fecha of p.fechas) {
    const a = p.ajustes?.[fecha];
    const delDia = p.horaPorDia?.[diaSemanaLocal(fecha)];
    const horaInicio = a?.horaInicio ?? delDia?.horaInicio ?? p.horaInicio;
    const horaFin = a?.horaFin ?? delDia?.horaFin ?? p.horaFin;
    if (minutosEntre(horaInicio, horaFin) == null) continue;
    const salaId = a?.salaId ?? p.salaId;
    const instructorId = a?.instructorId ?? p.instructorId;
    const { inicio, fin } = instantesDe(fecha, horaInicio, horaFin);
    const esExcepcion = !!a && !a.omitir;
    const base: FechaACrear = { fecha, inicio, fin, salaId, instructorId, horaInicio, horaFin, esExcepcion };
    const c = detectarConflictos({ salaId: salaId || null, instructorId: instructorId || null, inicio, fin }, candidatas);
    const cierre = p.saltarCierres ? cierreDeFecha(fecha, p.cierres ?? []) : null;
    const pasada = p.ahora != null && Date.parse(inicio) <= p.ahora;
    const omitida = !!a?.omitir;
    if (c.sala.length > 0 || c.instructor.length > 0 || cierre || pasada || omitida) {
      saltadas.push({ ...base, sala: c.sala as T[], instructor: c.instructor as T[], cierre, pasada, omitida });
    } else {
      crear.push(base);
    }
  }
  return { crear, saltadas };
}

export interface Nombres<T> {
  sala: (id: string) => string;
  instructora: (id: string) => string;
  /** El nombre de la clase que ocupa ese hueco, si se sabe. */
  clase: (s: T) => string | null | undefined;
}

const tramo = (s: SlotSesion) => `${horaEstudio(s.inicio)}–${horaEstudio(s.fin)}`;

/**
 * Por qué no se crea esa fecha, en una línea:
 * «jue 6 nov · Sala Reformer ocupada 09:00–10:00 (Reformer Avanzado)».
 */
export function motivoSalto<T extends SlotSesion>(s: FechaSaltada<T>, n: Nombres<T>): string {
  const partes: string[] = [];
  if (s.omitida) return `${fechaCorta(s.fecha)} · la has quitado`;
  if (s.pasada) partes.push('esa hora ya ha pasado');
  if (s.cierre) partes.push(`el centro está cerrado${s.cierre.motivo ? ` (${s.cierre.motivo})` : ''}`);
  const primeraSala = s.sala[0];
  if (primeraSala) {
    const clase = n.clase(primeraSala);
    partes.push(`${n.sala(primeraSala.salaId ?? '')} ocupada ${tramo(primeraSala)}${clase ? ` (${clase})` : ''}`);
  }
  // Si la misma clase ocupa la sala y a la instructora, basta con decirlo una vez.
  const primeraInstructora = s.instructor.find(x => x.id !== primeraSala?.id);
  if (primeraInstructora) {
    const clase = n.clase(primeraInstructora);
    partes.push(`${n.instructora(primeraInstructora.instructorId ?? '')} ya da clase ${tramo(primeraInstructora)}${clase ? ` (${clase})` : ''}`);
  }
  return `${fechaCorta(s.fecha)} · ${partes.join(' · ')}`;
}

/** El título del aviso de fechas que se saltan. */
export function tituloSaltos(saltadas: readonly FechaSaltada[]): string {
  const n = saltadas.length;
  const choques = saltadas.filter(s => s.sala.length > 0 || s.instructor.length > 0).length;
  if (choques === n) return n === 1 ? '1 fecha choca con otra clase' : `${n} fechas chocan con otra clase`;
  if (saltadas.every(s => s.cierre && s.sala.length === 0 && s.instructor.length === 0)) {
    return n === 1 ? '1 fecha cae en un cierre del centro' : `${n} fechas caen en un cierre del centro`;
  }
  return n === 1 ? '1 fecha no se va a crear' : `${n} fechas no se van a crear`;
}

// ── Horario del estudio ─────────────────────────────────────────────────────

const DIAS_PLURAL = ['domingos', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados'];

export interface HorarioDelEstudio {
  /** Por día (`studio_horario`); vacío o ausente = no se ha cargado. */
  semana?: readonly DiaHorario[];
  /** El horario único de antes, que sigue siendo el respaldo si no hay filas. */
  apertura?: string | null;
  cierre?: string | null;
}

/**
 * Si una clase de `horaInicio` a `horaFin` cae fuera del horario del estudio
 * ese día de la semana, la frase que lo dice; `null` si está dentro o no se
 * sabe. Avisa, no impide: hay estudios que dan una clase temprana a propósito.
 */
export function avisoHorario(dow: number, horaInicio: string, horaFin: string, h: HorarioDelEstudio): string | null {
  if (!esHoraHHMM(horaInicio) || !esHoraHHMM(horaFin)) return null;
  const dia = h.semana && h.semana.length > 0 ? h.semana.find(d => d.diaSemana === dow) : undefined;
  const nombre = DIAS_PLURAL[dow] ?? '';
  if (dia && !dia.abierto) return `Los ${nombre} tu estudio está cerrado.`;
  const abre = (dia ? dia.horaApertura : h.apertura)?.slice(0, 5);
  const cierra = (dia ? dia.horaCierre : h.cierre)?.slice(0, 5);
  if (!abre || !cierra || !esHoraHHMM(abre) || !esHoraHHMM(cierra)) return null;
  const antes = horaInicio < abre;
  const despues = horaFin > cierra;
  if (antes && despues) return `Los ${nombre} tu estudio abre de ${abre} a ${cierra}.`;
  if (antes) return `Tu estudio abre a las ${abre} los ${nombre}.`;
  if (despues) return `Tu estudio cierra a las ${cierra} los ${nombre}.`;
  return null;
}

// ── Reglas de reserva de ESTE tipo de clase ─────────────────────────────────

const duracionCorta = (minutos: number) => (minutos >= 60 && minutos % 60 === 0 ? `${minutos / 60} h` : `${minutos} min`);

/**
 * Qué pasa cuando la clase se llena: la frase de debajo de las plazas, que antes
 * decía «entran en lista de espera; no se bloquean» también donde no la hay. La
 * regla se resuelve como al reservar (`reglasEfectivasDeTipo`), y si no hay lista
 * de espera dice quién lo decide, para que se sepa dónde cambiarlo.
 */
export function fraseAlLlenarse(studio: Partial<Studio> | null | undefined, tipo: TipoConReglas | null | undefined): string {
  const r = reglasEfectivasDeTipo(reglasGuardadas(studio), tipo);
  if (!r.permiteListaEspera) {
    const quien = tipo && tipo.permiteListaEspera != null ? `«${tipo.nombre}» no tiene` : 'tu estudio no tiene';
    return `Al llenarse, tus clientes ya no pueden reservarla: ${quien} lista de espera.`;
  }
  if (r.requiereAprobacion) return 'Al llenarse, las siguientes esperan tu visto bueno y, si las apruebas sin sitio, pasan a la lista de espera. Si se libera una plaza, se la das tú.';
  const plazo = r.listaEsperaPlazoAceptacionMinutos > 0 ? r.listaEsperaPlazoAceptacionMinutos : 0;
  return plazo > 0
    ? `Al llenarse, las siguientes entran en lista de espera; si se libera una plaza, la primera tiene ${duracionCorta(plazo)} para aceptarla.`
    : 'Al llenarse, las siguientes entran en lista de espera y la plaza que se libere pasa al momento a la primera.';
}

/** Los planes a la venta que incluyen ese tipo de clase (`planCubreTipoClase`), por nombre. */
export function planesQueLaIncluyen(
  planes: readonly Pick<PlanTarifa, 'nombre' | 'activo' | 'tiposClaseIds'>[],
  tipoClaseId: string | null | undefined,
): string[] {
  return planes.filter(p => p.activo && planCubreTipoClase(p as PlanTarifa, tipoClaseId)).map(p => p.nombre);
}

// ── Hasta cuándo se repite (rediseño de clases, 20-dic-2026) ────────────────
//
// Momence pide «número de clases a mostrar por adelantado» y deja la fecha final
// vacía = indefinido; obliga a pensar en cifras abstractas. Aquí se elige un plazo
// en lenguaje del estudio («3 meses») y la fecha exacta sigue siendo editable.
// La serie se renueva luego desde Horario (`renovar_serie`), así que un plazo
// corto no deja a nadie sin clase.

export interface PlazoRepeticion { id: string; etiqueta: string; semanas: number }

export const PLAZOS_REPETICION: readonly PlazoRepeticion[] = [
  { id: '4s', etiqueta: '4 semanas', semanas: 4 },
  { id: '3m', etiqueta: '3 meses', semanas: 13 },
  { id: '6m', etiqueta: '6 meses', semanas: 26 },
  { id: '1a', etiqueta: '1 año', semanas: 52 },
];

/** Último día de un plazo de N semanas que empieza en `fecha` (incluida): 4 semanas = +27 días. */
export function hastaConPlazo(fecha: string, semanas: number): string {
  return masDias(fecha, Math.min(semanas * 7 - 1, MAX_DIAS_REPETICION));
}

/** El plazo rápido que coincide con esas fechas, si alguno; para marcarlo como elegido. */
export function plazoDe(fecha: string, hasta: string): string | null {
  if (!fecha || !hasta) return null;
  return PLAZOS_REPETICION.find(p => hastaConPlazo(fecha, p.semanas) === hasta)?.id ?? null;
}

export interface FechaEnVistaPrevia { fecha: string; texto: string; saltada: boolean }

/**
 * Las fechas que verá la propietaria antes de crear, en orden: las que se crean y
 * las que se saltan (tachadas), como mucho `max`. Momence enseña una «vista previa
 * de las fechas programadas» plegada; aquí se ve siempre y dice cuáles se saltan.
 */
export function vistaPreviaFechas(
  plan: { crear: readonly FechaACrear[]; saltadas: readonly FechaACrear[] },
  max = 8,
): { fechas: FechaEnVistaPrevia[]; resto: number } {
  const todas = [
    ...plan.crear.map(x => ({ fecha: x.fecha, saltada: false })),
    ...plan.saltadas.map(x => ({ fecha: x.fecha, saltada: true })),
  ].sort((a, b) => a.fecha.localeCompare(b.fecha));
  return {
    fechas: todas.slice(0, Math.max(0, max)).map(x => ({ ...x, texto: fechaCorta(x.fecha) })),
    resto: Math.max(0, todas.length - Math.max(0, max)),
  };
}

/**
 * Al EDITAR una clase, mover la hora de inicio mueve la de fin con ella: la clase
 * conserva su duración. Antes la de fin se recalculaba con la duración del TIPO y
 * pisaba una clase de 50 min de un tipo de 60 (o la hora escrita a mano). Si la
 * duración de antes no se puede leer, o se pasaría de medianoche, `null`: se deja
 * la de fin como está y el formulario avisa si queda antes del inicio.
 */
export function finAlMoverInicio(inicioAntes: string, finAntes: string, inicioNuevo: string): string | null {
  const dur = minutosEntre(inicioAntes, finAntes);
  if (dur == null || !esHoraHHMM(inicioNuevo)) return null;
  const total = minutosDe(inicioNuevo) + dur;
  return total >= 24 * 60 ? null : hhmmDe(total);
}

// ── Empezar: con un tipo de clase o desde cero (método de Momence, 20-dic-2026) ──
//
// Momence abre «Crear clase» preguntando cómo (una vez o recurrente) y desde
// dónde: una plantilla, con buscador, o «Crear desde cero». Aquí la plantilla es
// el tipo de clase, y «desde cero» crea el tipo con la clase, sin mandar a
// Configuración a mitad de camino.

/** Quita acentos y mayúsculas: «Pilátes» encuentra «pilates». */
const plano = (texto: string) => texto.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

/** Los tipos cuyo nombre contiene lo buscado, en el mismo orden. */
export function filtrarTipos<T extends { nombre: string }>(tipos: readonly T[], busqueda: string): T[] {
  const q = plano(busqueda);
  return q ? tipos.filter(t => plano(t.nombre).includes(q)) : [...tipos];
}

const NIVELES: Record<string, string> = { PRINCIPIANTE: 'Principiante', MEDIO: 'Medio', AVANZADO: 'Avanzado' };

/** «50 min · 8 plazas · Principiante»: lo que trae el tipo, para elegir sin abrirlo. */
export function detalleDeTipo(t: { duracionMinutos?: number | null; aforoPorDefecto?: number | null; nivel?: string | null; esOnline?: boolean }): string {
  return [
    t.duracionMinutos ? `${t.duracionMinutos} min` : null,
    t.aforoPorDefecto != null ? `${t.aforoPorDefecto} ${t.aforoPorDefecto === 1 ? 'plaza' : 'plazas'}` : 'plazas de la sala',
    t.nivel ? NIVELES[t.nivel] ?? null : null,
    t.esOnline ? 'Online' : null,
  ].filter(Boolean).join(' · ');
}

export const DURACION_MINIMA_TIPO = 5;
export const DURACION_MAXIMA_TIPO = 600;

/** Qué le falta a una clase creada desde cero para poder guardarse, o null. */
export function problemaTipoNuevo(
  nuevo: { nombre: string; duracionMinutos: number },
  existentes: readonly { nombre: string }[],
): string | null {
  const nombre = nuevo.nombre.trim();
  if (!nombre) return 'Ponle un nombre a la clase.';
  if (existentes.some(t => plano(t.nombre) === plano(nombre))) {
    return `Ya tienes «${nombre}»: elígela en la lista en vez de crearla otra vez.`;
  }
  if (!Number.isInteger(nuevo.duracionMinutos) || nuevo.duracionMinutos < DURACION_MINIMA_TIPO || nuevo.duracionMinutos > DURACION_MAXIMA_TIPO) {
    return `La duración tiene que estar entre ${DURACION_MINIMA_TIPO} y ${DURACION_MAXIMA_TIPO} minutos.`;
  }
  return null;
}

/**
 * Lo que se dice cuando crear falla. Si se perdió la respuesta (`sinConfirmar`) no se sabe si llegó a
 * guardarse, y no se afirma ni que sí ni que no: quien repite a ciegas acaba con dos.
 *
 * Con «desde cero» hay dos escrituras, el tipo y luego la clase, y cada una puede quedar en duda. Si la
 * dudosa es la del tipo, la clase no se ha llegado a intentar.
 */
export function textoFalloAlCrear(f: {
  error: string;
  sinConfirmar?: boolean;
  varias: boolean;
  tipoNuevo?: { nombre: string; guardado: 'si' | 'no' | 'no-se-sabe' };
}): string {
  const clase = f.sinConfirmar
    ? (f.varias
      ? 'No sabemos si se han creado: recarga la página y míralas en el calendario antes de repetirlo.'
      : 'No sabemos si se ha creado: recarga la página y mírala en el calendario antes de repetirlo.')
    : `No se ha creado${f.varias ? ' ninguna' : ''}.`;
  const tipo = f.tipoNuevo?.guardado === 'si'
    ? `«${f.tipoNuevo.nombre}» sí está guardada como tipo de clase.`
    : f.tipoNuevo?.guardado === 'no-se-sabe'
      ? `No sabemos si «${f.tipoNuevo.nombre}» se ha guardado como tipo de clase: recarga la página y mira si ya sale en la lista antes de repetirlo.`
      : null;
  return [clase, tipo, f.error].filter(Boolean).join(' ');
}
