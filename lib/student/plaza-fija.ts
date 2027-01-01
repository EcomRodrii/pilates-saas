// Plaza fija y recuperaciones (F2, el caso canónico). Sin imports ni `@/`.
//
// El backend las tiene enteras (`plazas_fijas`, `recuperaciones`,
// `crear_recuperacion` al cancelar una ocurrencia) y el payload las trae; la
// app de la alumna las ignoraba. Aquí solo se proyecta: quién tiene plaza, si
// está activa y cuándo es la próxima; y cuántas recuperaciones puede usar y
// cuándo caduca la primera. NADA de aquí decide una reserva: eso lo hace el
// servidor con su propia regla.

import { esReservaPlazaFija } from '../reservas/plaza-fija-id.ts';
import { fechaCorta } from './formato.ts';

export interface PlazaFijaMin {
  /** Hace falta para pedir una pausa de ESTA plaza. */
  id?: string;
  diaSemana: number;          // 0=domingo … 6=sábado
  horaInicio: string;         // 'HH:MM[:SS]'
  salaId: string;
  tipoClaseId: string | null;
  vigenciaDesde: string;      // YYYY-MM-DD
  vigenciaHasta: string | null;
  estado: 'ACTIVA' | 'PAUSADA' | 'BAJA';
  /** Pausa con fechas (YYYY-MM-DD, ambas incluidas): esas semanas no se reserva. */
  pausaDesde?: string | null;
  pausaHasta?: string | null;
  /** La clase fija con nombre de la que viene, si viene de una. */
  claseFijaId?: string | null;
}

export interface RecuperacionMin { id?: string; caducaEl: string; estado: 'DISPONIBLE' | 'USADA' | 'CADUCADA' | 'ANULADA' }

/** Una petición suya sin contestar (migr 20260915231920): CREAR con su franja, PAUSAR con su plaza y fechas. */
export interface PeticionPlazaFijaMin {
  id: string;
  tipo: 'CREAR' | 'PAUSAR';
  plazaId: string | null;
  diaSemana: number | null;
  horaInicio: string | null;
  salaId: string | null;
  desde: string | null;
  hasta: string | null;
}

export interface PlazaFijaVista {
  id: string | null;
  diaSemana: number;
  hora: string;               // 'HH:MM'
  salaId: string;
  tipoClaseId: string | null;
  estado: 'ACTIVA' | 'PAUSADA';
  /** YYYY-MM-DD de la próxima clase de esta plaza (hoy incluido si la hora no ha pasado), saltándose la pausa. */
  proximaFecha: string | null;
  /**
   * El horario publicado llega más allá de su próxima semana y en su hueco no
   * hay ninguna clase: la serie se acabó o se movió. Sin esto la app le
   * enseñaba una «próxima» que no existía.
   */
  sinClase: boolean;
  /** Viene de una clase fija con nombre (varios días): se deja entera, no una franja suelta. */
  deClaseFija: boolean;
  vigenciaHasta: string | null;
  /** Pausa con fechas que aún no ha terminado; `enCurso` = hoy está dentro. */
  pausa: { desde: string; hasta: string; enCurso: boolean } | null;
  /** La pausa que ha pedido y el estudio aún no ha contestado. */
  pausaPedida: { id: string; desde: string; hasta: string } | null;
}

/** Una clase del horario publicado, ya en fecha y hora del estudio. */
export interface SesionSlotMin { fecha: string; hora: string; salaId: string; tipoClaseId: string; cancelada: boolean }

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

function sumarDias(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
}

function dow(iso: string): number { return new Date(`${iso}T12:00:00`).getDay(); }

/** Día de la semana (0 = domingo) de una fecha YYYY-MM-DD. */
export function diaSemanaDe(iso: string): number { return dow(iso); }

/**
 * TODAS las plazas fijas vigentes de la socia, lunes primero. Antes se enseñaba
 * una sola: quien venía lunes y miércoles veía solo una de las dos.
 *
 * La próxima fecha sale del horario publicado cuando llega (`sesiones`): la
 * primera clase de verdad en su hueco. Si el horario no llega tan lejos, se
 * cuenta por calendario, que es lo único que se puede saber.
 */
export function proyectarPlazasFijas(
  plazas: PlazaFijaMin[], hoyISO: string, horaAhora = '00:00', sesiones?: SesionSlotMin[],
  peticiones: PeticionPlazaFijaMin[] = [],
): PlazaFijaVista[] {
  const vigentes = plazas.filter((p) => p.estado !== 'BAJA' && p.vigenciaDesde <= sumarDias(hoyISO, 7) && (!p.vigenciaHasta || p.vigenciaHasta >= hoyISO));
  const horizonte = (sesiones ?? []).reduce<string | null>((max, s) => (max === null || s.fecha > max ? s.fecha : max), null);
  const vistas: PlazaFijaVista[] = [];
  for (const p of vigentes) {
    // El filtro de arriba ya descartó las BAJA, pero el tipo no lo sabe.
    if (p.estado === 'BAJA') continue;
    const hora = p.horaInicio.slice(0, 5);
    const pausaVigente = p.pausaDesde && p.pausaHasta && p.pausaHasta >= hoyISO
      ? { desde: p.pausaDesde, hasta: p.pausaHasta, enCurso: p.pausaDesde <= hoyISO }
      : null;
    const cuenta = (fecha: string) => fecha >= p.vigenciaDesde && (!p.vigenciaHasta || fecha <= p.vigenciaHasta)
      && !(pausaVigente && fecha >= pausaVigente.desde && fecha <= pausaVigente.hasta);
    let proximaFecha: string | null = null;
    let sinClase = false;
    if (p.estado === 'ACTIVA') {
      let delta = (p.diaSemana - dow(hoyISO) + 7) % 7;
      if (delta === 0 && hora < horaAhora) delta = 7;
      let fecha = sumarDias(hoyISO, delta);
      // Las semanas en pausa no se le reservan: su próxima es la primera después.
      while (pausaVigente && fecha >= pausaVigente.desde && fecha <= pausaVigente.hasta) fecha = sumarDias(fecha, 7);
      const porCalendario = (fecha >= p.vigenciaDesde && (!p.vigenciaHasta || fecha <= p.vigenciaHasta)) ? fecha : null;
      proximaFecha = porCalendario;
      if (sesiones) {
        const enSuHueco = sesiones
          .filter((s) => !s.cancelada && s.salaId === p.salaId && s.hora === hora && dow(s.fecha) === p.diaSemana
            && (!p.tipoClaseId || s.tipoClaseId === p.tipoClaseId)
            && (s.fecha > hoyISO || (s.fecha === hoyISO && s.hora >= horaAhora))
            && cuenta(s.fecha))
          .map((s) => s.fecha)
          .sort();
        if (enSuHueco.length > 0) proximaFecha = enSuHueco[0];
        else if (porCalendario && horizonte && porCalendario <= horizonte) { proximaFecha = null; sinClase = true; }
      }
    }
    const pedida = p.id ? peticiones.find((x) => x.tipo === 'PAUSAR' && x.plazaId === p.id && x.desde && x.hasta) : undefined;
    vistas.push({
      id: p.id ?? null,
      diaSemana: p.diaSemana, hora, salaId: p.salaId, tipoClaseId: p.tipoClaseId, estado: p.estado,
      proximaFecha, sinClase, vigenciaHasta: p.vigenciaHasta, pausa: pausaVigente,
      pausaPedida: pedida ? { id: pedida.id, desde: pedida.desde as string, hasta: pedida.hasta as string } : null,
      deClaseFija: !!p.claseFijaId,
    });
  }
  return vistas.sort((a, b) => ((a.diaSemana + 6) % 7) - ((b.diaSemana + 6) % 7) || a.hora.localeCompare(b.hora));
}

export function nombreDia(diaSemana: number): string { return DIAS[diaSemana] ?? ''; }

/** Una de las próximas clases que el sistema le tiene ya reservadas por su clase fija. */
export interface ProximaClaseFija { reservaId: string; sesionId: string; fecha: string; hora: string }

/**
 * Las próximas clases que su clase fija le tiene YA reservadas: las reservas que
 * crea el motor (`res-pf-`), confirmadas, en una clase que sigue en pie y que cae
 * en el hueco de su plaza (día, hora y sala). Una reserva hecha a mano en ese
 * mismo horario NO es de su clase fija y no entra aquí: sale en «Mis clases».
 *
 * `fecha` y `hora` de las sesiones ya vienen en la zona del estudio.
 */
export function proximasDeUnaPlaza(
  plaza: { diaSemana: number; hora: string; salaId: string },
  reservas: { id: string; sesionId: string; estado: string }[],
  sesiones: { id: string; fecha: string; hora: string; salaId: string; cancelada: boolean }[],
  hoyISO: string,
  horaAhora = '00:00',
  max = 3,
): ProximaClaseFija[] {
  const porId = new Map(sesiones.map((s) => [s.id, s]));
  const salida: ProximaClaseFija[] = [];
  for (const r of reservas) {
    if (!esReservaPlazaFija(r.id) || r.estado !== 'CONFIRMADA') continue;
    const s = porId.get(r.sesionId);
    if (!s || s.cancelada || s.salaId !== plaza.salaId || s.hora !== plaza.hora || dow(s.fecha) !== plaza.diaSemana) continue;
    if (s.fecha < hoyISO || (s.fecha === hoyISO && s.hora < horaAhora)) continue;
    salida.push({ reservaId: r.id, sesionId: s.id, fecha: s.fecha, hora: s.hora });
  }
  return salida.sort((a, b) => a.fecha.localeCompare(b.fecha)).slice(0, max);
}

/**
 * Cuántas clases de su clase fija se enseñan en «Mis clases → Próximas». El motor
 * las reserva con meses de antelación (~26 por clase fija), y una lista de medio
 * año tapa lo que de verdad se busca ahí: lo que viene esta semana y la siguiente.
 * Las reservas hechas a mano NO se acotan nunca.
 */
export const FIJAS_VISIBLES_EN_PROXIMAS = 6;

/**
 * Deja las próximas `max` reservas de clase fija (`res-pf-`) por fecha y todas las
 * demás. `ocultas` cuenta las que siguen reservadas pero no se enseñan, para
 * decirlo en pantalla en vez de esconderlas sin más.
 */
export function acotarFijasProximas<T extends { r: { id: string }; c: { fecha: string; hora: string } }>(
  items: T[],
  max: number = FIJAS_VISIBLES_EN_PROXIMAS,
): { visibles: T[]; ocultas: number } {
  const esFija = (x: T) => esReservaPlazaFija(x.r.id);
  const fijas = items.filter(esFija)
    .sort((a, b) => `${a.c.fecha} ${a.c.hora}`.localeCompare(`${b.c.fecha} ${b.c.hora}`));
  const quedan = new Set(fijas.slice(0, max).map((x) => x.r.id));
  return {
    visibles: items.filter((x) => !esFija(x) || quedan.has(x.r.id)),
    ocultas: fijas.length - quedan.size,
  };
}

export type PlazaFijaEnClase =
  | { estado: 'PUEDE_PEDIR' }
  | { estado: 'PEDIDA'; peticionId: string }
  | { estado: 'TIENE_PLAZA' }
  | { estado: 'NO_SE_REPITE' }
  /** La clase se repite, pero ella no tiene una cuota que la cubra: con bono no hay plaza fija. */
  | { estado: 'SOLO_CON_CUOTA' };

/** Lo mínimo de una de sus suscripciones para saber si le da derecho a plaza fija. */
export interface CuotaMin { planId: string; estado: string; fechaFin: string | null }
/** Lo mínimo de un plan para lo mismo. `tipo` `MENSUAL` es la cuota; bono y clase suelta no. */
export interface PlanCuotaMin { id: string; tipo?: string | null; tiposClaseIds?: string[]; repartoSesiones?: unknown[] | null; plazaFijaConReparto?: boolean }

/**
 * ¿Tiene una cuota vigente que incluya esta clase? Es LA regla del servidor
 * (`cuotaParaPlazaFija`, lib/plazas-fijas-reglas.ts; y `cuota_cubre_plaza_fija`
 * en SQL, que aplica el motor cada noche), copiada aquí porque este módulo no
 * importa nada. Solo decide si enseñar el botón: el servidor lo vuelve a
 * comprobar al pedir. Un test la compara con la del servidor (plaza-fija-cuota.test.ts).
 */
export function tieneCuotaQueCubre(
  suscripciones: CuotaMin[], planes: PlanCuotaMin[], hoyISO: string, tipoClaseId: string | null,
): boolean {
  return suscripciones.some((s) => {
    if (s.estado !== 'ACTIVA') return false;
    if (s.fechaFin && s.fechaFin < hoyISO) return false;
    const plan = planes.find((p) => p.id === s.planId);
    // Con las sesiones repartidas por actividad el motor solo reserva la clase fija si la tarifa lo permite.
    if (!plan || plan.tipo !== 'MENSUAL' || (plan.repartoSesiones?.length && !plan.plazaFijaConReparto)) return false;
    const tipos = plan.tiposClaseIds;
    return !tipos || tipos.length === 0 || !tipoClaseId || tipos.includes(tipoClaseId);
  });
}

/**
 * ¿Sigue valiendo esta plaza fija? Una de baja no; y una cuya fecha «hasta» ya pasó tampoco: nadie la pasa a baja al
 * vencer (sigue ACTIVA), pero ya no reserva nada, y contarla como suya dejaba la ficha de la clase diciendo «Ya es tu clase
 * fija» para siempre —y sin poder volver a pedirla—. Vale hasta el final de ese día (`vigenciaHasta >= hoy`), como
 * `proyectarPlazasFijas`. Sin `hoyISO` no se mira la fecha (los llamadores que aún no la pasan no cambian).
 */
export function plazaFijaViva(p: { estado: string; vigenciaHasta?: string | null }, hoyISO?: string): boolean {
  if (p.estado === 'BAJA') return false;
  return !hoyISO || !p.vigenciaHasta || p.vigenciaHasta >= hoyISO;
}

/**
 * Qué ofrecer en la ficha de una clase sobre su plaza fija. Solo se pide en una
 * clase que se repite (otra clase en su misma sala, día y hora), y no si ya la
 * tiene —activa o en pausa— o ya la ha pedido. Si no tiene cuota que la cubra
 * (`tieneCuota` en falso), no se le ofrece un botón que el servidor rechazaría:
 * se le dice por qué. El servidor lo vuelve a comprobar todo al pedir y al dar la
 * plaza: esto solo decide qué enseñar.
 */
export function plazaFijaEnClase(
  clase: { id: string; fecha: string; hora: string; salaId: string },
  sesiones: { id: string; fecha: string; hora: string; salaId: string; cancelada: boolean }[],
  plazas: PlazaFijaMin[],
  peticiones: PeticionPlazaFijaMin[],
  tieneCuota = true,
  hoyISO?: string,
): PlazaFijaEnClase {
  const dia = dow(clase.fecha);
  const mismaFranja = (d: number | null, hora: string | null, sala: string | null) =>
    d === dia && (hora ?? '').slice(0, 5) === clase.hora && sala === clase.salaId;
  if (plazas.some((p) => plazaFijaViva(p, hoyISO) && mismaFranja(p.diaSemana, p.horaInicio, p.salaId))) return { estado: 'TIENE_PLAZA' };
  const pedida = peticiones.find((p) => p.tipo === 'CREAR' && mismaFranja(p.diaSemana, p.horaInicio, p.salaId));
  if (pedida) return { estado: 'PEDIDA', peticionId: pedida.id };
  const repite = sesiones.some((s) => s.id !== clase.id && s.fecha !== clase.fecha && !s.cancelada
    && s.salaId === clase.salaId && s.hora === clase.hora && dow(s.fecha) === dia);
  if (!repite) return { estado: 'NO_SE_REPITE' };
  return tieneCuota ? { estado: 'PUEDE_PEDIR' } : { estado: 'SOLO_CON_CUOTA' };
}

/**
 * Como `plazaFijaEnClase`, pero para una franja que ya se sabe que se repite
 * (sale de `construirHorario`, agrupada por serie): sin comprobar «repite» —
 * aquí siempre sería cierto, y comprobarlo pediría el listado de sesiones que
 * esta franja no trae.
 */
export function plazaFijaEnFranja(
  franja: { diaSemana: number; hora: string; salaId: string },
  plazas: { diaSemana: number; horaInicio: string; salaId: string; estado: string }[],
  peticiones: PeticionPlazaFijaMin[],
  tieneCuota = true,
  hoyISO?: string,
): PlazaFijaEnClase {
  const mismaFranja = (d: number | null, hora: string | null, sala: string | null) =>
    d === franja.diaSemana && (hora ?? '').slice(0, 5) === franja.hora && sala === franja.salaId;
  if (plazas.some((p) => plazaFijaViva(p, hoyISO) && mismaFranja(p.diaSemana, p.horaInicio, p.salaId))) return { estado: 'TIENE_PLAZA' };
  const pedida = peticiones.find((p) => p.tipo === 'CREAR' && mismaFranja(p.diaSemana, p.horaInicio, p.salaId));
  if (pedida) return { estado: 'PEDIDA', peticionId: pedida.id };
  return tieneCuota ? { estado: 'PUEDE_PEDIR' } : { estado: 'SOLO_CON_CUOTA' };
}

export interface RecuperacionVista {
  caducaEl: string;
  /**
   * La recompensa con la que la consiguió, si vino de un canje. `null` si es
   * una recuperación normal (una clase que canceló a tiempo, el reparto
   * semanal…): ahí no hay nada que contar que ella no sepa ya.
   */
  deRecompensa: string | null;
}

export interface RecuperacionesVista {
  disponibles: number;
  proximaCaducidad: string | null;
  /** Las vivas, de la que antes caduca a la que menos. */
  detalle: RecuperacionVista[];
}

/**
 * De qué canje salió cada recuperación, para poder decirlo.
 *
 * ⚠️ El origen se toma del VÍNCULO (`reward_redemptions.recuperacion_id`), NUNCA
 * de `recuperaciones.motivo`. `motivo` es texto libre que escribe quien la
 * concede desde el panel: en producción hay uno que pone literalmente «mm».
 * Enseñárselo a la alumna sería enseñarle eso. Por eso el canje guarda la
 * clave — el texto nunca fue suficiente.
 */
export interface CanjeConRecuperacion { catalogItemId: string | null; recuperacionId?: string | null; recompensaNombre?: string | null }

/** Recuperaciones que aún se pueden usar (DISPONIBLE y no caducada a fecha de hoy). */
export function proyectarRecuperaciones(
  recs: RecuperacionMin[],
  hoyISO: string,
  canjes: CanjeConRecuperacion[] = [],
  catalogo: { id: string; nombre: string }[] = [],
): RecuperacionesVista {
  const vivas = recs
    .filter((r) => r.estado === 'DISPONIBLE' && r.caducaEl >= hoyISO)
    .sort((a, b) => a.caducaEl.localeCompare(b.caducaEl));

  const nombre = new Map(catalogo.map((c) => [c.id, c.nombre]));
  const recompensaPorRecuperacion = new Map<string, string>();
  for (const c of canjes) {
    if (!c.recuperacionId) continue;
    const n = (c.catalogItemId ? nombre.get(c.catalogItemId) : undefined) ?? c.recompensaNombre ?? undefined;
    if (n) recompensaPorRecuperacion.set(c.recuperacionId, n);
  }

  return {
    disponibles: vivas.length,
    proximaCaducidad: vivas[0]?.caducaEl ?? null,
    detalle: vivas.map((r) => ({
      caducaEl: r.caducaEl,
      deRecompensa: (r.id && recompensaPorRecuperacion.get(r.id)) ?? null,
    })),
  };
}

/**
 * El grupo (plaza fija) al que pertenece una reserva de clase fija, o `null`.
 * La reserva no guarda el id de su plaza, así que se identifica por día + hora + sala + tipo de la clase.
 * Si no queda EXACTAMENTE una plaza que case, devuelve `null`: la app no ofrece «Dejar el grupo» y nunca
 * elige «la primera» (dos grupos el mismo día y hora en salas o actividades distintas).
 */
export function plazaDeLaReserva<P extends { id: string | null; diaSemana: number; hora: string; sala: string; tipoClaseId?: string | null }>(
  plazas: P[], clase: { fecha: string; hora: string; sala: string; tipoClaseId: string },
): P | null {
  const casan = plazas.filter((p) => !!p.id
    && p.diaSemana === diaSemanaDe(clase.fecha)
    && p.hora.slice(0, 5) === clase.hora.slice(0, 5)
    && p.sala === clase.sala
    && (!p.tipoClaseId || p.tipoClaseId === clase.tipoClaseId));
  return casan.length === 1 ? casan[0] : null;
}

// ── Hasta cuándo llega una plaza temporal ────────────────────────────────────
// Una sola regla y una sola redacción para la app y el panel: una plaza con fecha «hasta» reserva hasta ese día INCLUIDO y
// después ninguna semana más. Se dice mientras sigue valiendo, no solo cuando ya ha dejado de reservar.

/** La fecha de fin de una plaza temporal que aún vale hoy. `null`: sin fecha de fin, de baja o ya terminada. */
export function finDePlazaFija(p: { estado: string; vigenciaHasta?: string | null }, hoyISO: string): string | null {
  return plazaFijaViva(p, hoyISO) ? p.vigenciaHasta ?? null : null;
}

/** De las plazas de una persona: si alguna viva no tiene fin, no termina (`null`); si todas lo tienen, la última fecha. */
export function finDeSusPlazas(plazas: readonly { estado: string; vigenciaHasta?: string | null }[], hoyISO: string): string | null {
  const vivas = plazas.filter((p) => plazaFijaViva(p, hoyISO));
  if (vivas.length === 0 || vivas.some((p) => !p.vigenciaHasta)) return null;
  return vivas.map((p) => p.vigenciaHasta as string).sort().at(-1) ?? null;
}

/** «hasta el sáb 2 ene», para pegar a una etiqueta o a un nombre. */
export function hastaElDia(hasta: string): string {
  return `hasta el ${fechaCorta(hasta)}`;
}

export function avisoFinPlazaFija(hasta: string, para: 'alumna' | 'estudio'): string {
  const dia = fechaCorta(hasta);
  return para === 'alumna'
    ? `Termina el ${dia}, incluido: después no se te reserva ninguna semana. Si quieres seguir, pídeselo a tu estudio.`
    : `Termina el ${dia}, incluido: después no se le reserva ninguna semana. Si debe seguir, cambia su fecha «hasta».`;
}
