import { precioClaseSuelta as precioSueltaDe } from '../student/precio-suelta.ts';
import type {
  Sesion, TipoClase, Sala, Instructor, Spot, Reserva, Suscripcion, PlanTarifa,
  SustitucionConfirmadaPublica,
} from '@/lib/types';
import type { ReservaSlot } from '@/components/reserva/reserva-calendario';
import type { SociaSesion } from '@/lib/use-socia-session';
import { resolutorCobertura, precioDeCobertura, notaCobertura, textoCoberturaCorto, pagoPrevisto } from './cobertura.ts';
import { claseSirvePara } from './objetivos.ts';

import { franjaLocalDe } from '../utils.ts';
import { diaEnEstudio } from '../calendario-hora-estudio.ts';
import { aperturaPendiente, heredaOverride } from '../booking-logic.ts';

// Proyección pura sesiones-crudas → ReservaSlot[], sacada de
// app/reservar/[slug]/page.tsx para que el bundle embebible (Modo B) pueda
// pintar el mismo calendario sin duplicar esta lógica — es la MISMA cuenta
// (aforo/spots/sustituciones/precio/filtros) que ya usa el widget iframe.
// No se toca lib/studio-context.tsx: esto es una función nueva y pequeña,
// no una extracción de las ~15 funciones de escritura del provider.
const OCUPA_PLAZA: Reserva['estado'][] = ['CONFIRMADA', 'ASISTIDA'];
/**
 * Las reservas que hacen «suya» una clase del horario. ASISTIDA también: se pasa lista desde una hora antes de empezar,
 * y sin ella la clase volvía a ofrecérsele a quien ya estaba en la sala.
 */
export const RESERVA_ACTIVA: Reserva['estado'][] = ['CONFIRMADA', 'LISTA_ESPERA', 'ASISTIDA'];

/** Lo que cada clase del horario dice de la reserva de quien mira. Con «Vino» ya puesto sigue reservada, pero no se cancela. */
export function datosDeMiReserva(mia: Pick<Reserva, 'id' | 'estado' | 'ofertaExpiraEn'> | null): Pick<ReservaSlot, 'miReservaId' | 'miEstado' | 'yaHaVenido' | 'miOfertaExpiraEn'> {
  return {
    miReservaId: mia?.id ?? null,
    miEstado: !mia ? null : mia.estado === 'LISTA_ESPERA' ? 'LISTA_ESPERA' : 'CONFIRMADA',
    yaHaVenido: mia?.estado === 'ASISTIDA',
    miOfertaExpiraEn: mia?.ofertaExpiraEn ?? null,
  };
}

// ⚠️ RES-7-f: la franja (mañana/mediodía/tarde) y el día de la semana son los del
// ESTUDIO. Con `getHours()`/`getDay()` un visitante fuera de Madrid veía la clase
// de las 10:00 en la franja de otra hora, y `hoyISO` decidía la cobertura del bono
// con SU día: un bono que caduca hoy podía pintarse caducado (o vivo) de más.
export function horarioDeSesion(iso: string): 'manana' | 'mediodia' | 'tarde' {
  const h = franjaLocalDe(iso).hora;
  if (h < 12) return 'manana';
  if (h < 17) return 'mediodia';
  return 'tarde';
}

export interface FiltrosSlots {
  tipo?: string | null;
  nivel?: string | null;
  // Por ID, no por nombre: dos instructoras pueden llamarse igual y un nombre
  // se renombra sin avisar al snippet. Migrado de `instructorNombre` — nadie
  // externo lo pasaba todavía (el tercer parámetro de useDatosWidget no tenía
  // callers), así que el cambio no rompe nada.
  instructorId?: string | null;
  salaId?: string | null;
  objetivo?: string | null;
  horario?: 'manana' | 'mediodia' | 'tarde' | null;
  dias?: number[];
  // Listas del snippet embebido (config-widget.ts): mismo criterio que los
  // `teacher_ids=[]` de Momence — multi-selección, vacío = sin filtro.
  tipos?: string[];
  instructoras?: string[];
  salas?: string[];
}

export interface EntradaConstruirSlots {
  sesiones: Sesion[];
  tiposClase: TipoClase[];
  salas: Sala[];
  instructores: Instructor[];
  reservas: Reserva[];
  /** Plazas apartadas para ClassPass por sesión (`apartadasPorSesion`): cuentan como ocupadas, como en la RPC. */
  apartadas?: ReadonlyMap<string, number>;
  spots: Spot[];
  sustitucionesConfirmadas: SustitucionConfirmadaPublica[];
  suscripciones: Suscripcion[];
  planesTarifa: PlanTarifa[];
  socia: SociaSesion | null;
  // `bookingSesionId` estuvo aquí para resolver "el tipo de la clase abierta" y
  // decidir la cobertura de TODO el listado con ella. La cobertura es ahora por
  // clase (ver más abajo), así que dejó de tener lectores: se quita en vez de
  // dejar un parámetro que parece influir en algo y no influye.
  nowMs: number;
  filtros?: FiltrosSlots;
  /** Cuándo se abre la reserva, del estudio (el tipo de clase puede cambiar los días). Sin él, nada dice «Se abre». */
  apertura?: { dias: number | null; hora: string | null };
}

export function construirSlots(entrada: EntradaConstruirSlots): ReservaSlot[] {
  const {
    sesiones, tiposClase, salas, instructores, reservas, spots,
    sustitucionesConfirmadas, suscripciones, planesTarifa, socia,
    nowMs, filtros = {}, apertura, apartadas,
  } = entrada;

  const tiposById = new Map(tiposClase.map(t => [t.id, t]));
  const salasById = new Map(salas.map(x => [x.id, x]));
  const instrById = new Map(instructores.map(i => [i.id, i]));
  const originalPorSesion = new Map(sustitucionesConfirmadas.map(s => [s.sesionId, s.instructorOriginalId]));
  const sesionesRich = sesiones.map(s => ({
    ...s,
    tipo: tiposById.get(s.tipoClaseId),
    sala: salasById.get(s.salaId),
    instructor: instrById.get(s.instructorId),
    instructorOriginalNombre: instrById.get(originalPorSesion.get(s.id) ?? '')?.nombre ?? null,
    // Auditoría 2026-09-16 (RES-9): aquí se calculaba un SEGUNDO contador
    // (`ocupadasTotalPorSesion`, «toda reserva que no sea CANCELADA») que
    // nadie leía: el map final usa `ocupadasPorSesion`, con el criterio
    // correcto (CONFIRMADA/ASISTIDA). Se retira el muerto y este campo pasa a
    // 0; el valor bueno se asigna más abajo, en el `map` de salida.
    ocupadas: 0,
  }));

  const ocupadasPorSesion = new Map<string, number>();
  const spotsOcupadosPorSesion = new Map<string, string[]>();
  const miReservaPorSesion = new Map<string, Reserva>();
  const socioId = socia?.socioId ?? null;
  for (const r of reservas) {
    if (OCUPA_PLAZA.includes(r.estado)) {
      ocupadasPorSesion.set(r.sesionId, (ocupadasPorSesion.get(r.sesionId) ?? 0) + 1);
      if (r.spotId) {
        const arr = spotsOcupadosPorSesion.get(r.sesionId) ?? [];
        arr.push(r.spotId);
        spotsOcupadosPorSesion.set(r.sesionId, arr);
      }
    }
    if (socioId && r.socioId === socioId && RESERVA_ACTIVA.includes(r.estado)) {
      miReservaPorSesion.set(r.sesionId, r);
    }
  }

  const spotsActivosPorSala = new Map<string, Spot[]>();
  for (const sp of spots) {
    if (!sp.activo) continue;
    const arr = spotsActivosPorSala.get(sp.salaId) ?? [];
    arr.push(sp);
    spotsActivosPorSala.set(sp.salaId, arr);
  }

  // De la fuente única (lib/student/precio-suelta.ts): sin la oferta de prueba.
  const precioClaseSuelta = precioSueltaDe(planesTarifa);
  // §3 — La cobertura se resuelve POR CLASE, no una vez para todo el listado.
  // Antes se calculaba con el tipo de la clase cuya hoja estuviera abierta
  // (`tipoClaseAbierta`) y ese resultado se aplicaba a las decenas de slots: con
  // un Reformer cubierto abierto, las filas de Mat perdían su precio aunque
  // hubiera que pagarlas. El gate sí usaba el tipo bueno, así que no se cobraba
  // mal — pero la alumna pulsaba "Reservar" creyendo que estaba incluida.
  // Cacheado por tipo (lib/reservar/cobertura.ts): un recorrido por TIPO, no por
  // fila.
  const cobertura = resolutorCobertura({
    socioId: socia?.socioId, suscripciones, planesTarifa,
    hoyISO: diaEnEstudio(nowMs), precioClaseSuelta,
    precioPorTipo: (t) => precioSueltaDe(planesTarifa, t),
  });

  return sesionesRich
    .filter(s => !s.cancelada && new Date(s.inicio).getTime() > nowMs)
    .filter(s => !filtros.tipo || s.tipoClaseId === filtros.tipo)
    .filter(s => !filtros.tipos?.length || filtros.tipos.includes(s.tipoClaseId))
    .filter(s => !filtros.nivel || (s.tipo?.nivel ?? 'TODOS') === filtros.nivel)
    .filter(s => !filtros.instructorId || s.instructorId === filtros.instructorId)
    .filter(s => !filtros.instructoras?.length || filtros.instructoras.includes(s.instructorId))
    .filter(s => !filtros.salaId || s.salaId === filtros.salaId)
    .filter(s => !filtros.salas?.length || filtros.salas.includes(s.salaId))
    .filter(s => claseSirvePara({ objetivos: s.tipo?.objetivos ?? null }, filtros.objetivo ?? ''))
    .filter(s => !filtros.horario || horarioDeSesion(s.inicio) === filtros.horario)
    .filter(s => !filtros.dias?.length || filtros.dias.includes(franjaLocalDe(s.inicio).dow))
    .map(s => {
      const mia = miReservaPorSesion.get(s.id) ?? null;
      return {
        id: s.id,
        inicio: s.inicio,
        fin: s.fin,
        tipoClaseId: s.tipoClaseId,
        claseNombre: s.tipo?.nombre ?? 'Clase',
        claseColor: s.tipo?.color ?? 'var(--portal-brand)',
        claseFotoUrl: s.tipo?.fotoUrl ?? null,
        nivel: s.tipo?.nivel ?? 'TODOS',
        descripcion: s.tipo?.descripcion ?? null,
        instructorNombre: s.instructor?.nombre ?? null,
        instructorColor: s.instructor?.color ?? null,
        instructorRol: s.instructor?.rol ?? null,
        instructorFotoUrl: s.instructor?.fotoUrl ?? null,
        instructorOriginalNombre: s.instructorOriginalNombre,
        salaNombre: s.sala?.nombre ?? null,
        aforoMaximo: s.aforoMaximo,
        // Las apartadas para ClassPass, como ocupadas: aquí `ocupadas` solo decide
        // libres, «completa» y el color, nunca un «N apuntadas».
        ocupadas: (ocupadasPorSesion.get(s.id) ?? 0) + (apartadas?.get(s.id) ?? 0),
        spots: s.salaId ? (spotsActivosPorSala.get(s.salaId) ?? []) : [],
        spotsOcupados: spotsOcupadosPorSesion.get(s.id) ?? [],
        ...datosDeMiReserva(mia),
        abreEl: apertura
          ? aperturaPendiente(s.inicio, nowMs, heredaOverride(s.tipo?.reservaAntelacionMaximaDias, apertura.dias), apertura.hora)
          : null,
        precio: precioDeCobertura(cobertura(s.tipoClaseId, s.inicio)),
        // Lo que de verdad cierra "nunca llegar al checkout sin saber qué
        // reservas": de qué bono sale y cuánto queda después. La ficha lo dice
        // en dos sitios (F4 del rediseño): en corto junto a las plazas, y en
        // largo solo cuando añade algo (ver `notaCobertura`).
        coberturaCorta: textoCoberturaCorto(cobertura(s.tipoClaseId, s.inicio)),
        coberturaTexto: notaCobertura(cobertura(s.tipoClaseId, s.inicio)),
        pagoPrevisto: pagoPrevisto(cobertura(s.tipoClaseId, s.inicio)),
      } satisfies ReservaSlot;
    });
}
