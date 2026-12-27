'use client';

// «Nueva clase» del calendario, con su propio estado.
//
// Vivía dentro de la página del calendario (4.300 líneas): cada tecla en el
// formulario volvía a pintar la rejilla entera. Aquí el estado es local y la
// página solo se entera al crear.
//
// Lo que hace distinto del formulario de antes (rediseño aprobado, fase 1):
//  · La hora de fin sale de la duración del tipo HASTA que se toca a mano; cambiar
//    la de inicio ya no pisa la que se escribió.
//  · Avisa, sin impedir, si cae fuera del horario del estudio ese día, en un día
//    cerrado o en un cierre del centro.
//  · El texto de las plazas dice lo que pasa de verdad al llenarse (con o sin
//    lista de espera), resuelto como al reservar.
//  · «Se repite» con días de la semana y «hasta el…», los solapes mirados en TODAS
//    las fechas: crea las que no chocan y dice cuáles se salta.
//  · «Cómo se reserva esta clase»: las reglas del tipo elegido.
//
// Lo que NO cambia: se crea con los mismos `addSesion`/`addSesionesSerie` del
// contexto (escriben primero y pintan solo lo que la base de datos aceptó), y una
// clase que se repite es UNA serie, así que «esta y las siguientes» sigue igual.
//
// Rediseño del 20-dic-2026 (auditoría frente a Momence):
//  · UN formulario para «Clase» y «Clase semanal» (`variante`). La clase semanal
//    era otra ventana (`ModalClasesRecurrentes`) con otras reglas: no saltaba los
//    cierres, contaba los días con la zona del navegador, exigía instructora y,
//    si una fecha chocaba, mandaba igual el lote y la base de datos lo rechazaba
//    entero. «Duplicar serie» también entra por aquí (`repeticion`).
//  · Secciones con una pregunta cada una (qué, cuándo, dónde y con quién,
//    cuántas plazas), como las tarjetas de Polaris.
//  · Plazos rápidos («4 semanas», «3 meses»…) y la vista previa de las fechas,
//    con las que se saltan tachadas. Momence la tiene plegada y sin motivos.
//
// Método de Momence para crear (20-dic-2026, a petición del fundador):
//  · Paso «Empezar» (`EmpezarNuevaClase`): una sola vez o cada semana, y desde
//    un tipo de clase o desde cero. «Desde cero» crea el tipo con la clase, sin
//    mandar a Configuración a mitad de camino; el tipo se guarda justo antes que
//    la clase, al pulsar «Crear».
//  · Luego UNA página y «Crear» directo, como Momence cuando se parte de una
//    plantilla (su asistente de tres pasos es solo para «desde cero»; aquí
//    «desde cero» va en la misma página: nombre y duración arriba). Junto al
//    tipo, 👁 (lo que trae) y + (uno nuevo), como su selector de plantilla.

import { useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CalendarClock, ChevronDown, Eye, Info, Plus, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { EmpezarNuevaClase, type ModoNuevaClase } from '@/components/calendario/empezar-nueva-clase';
import { colorSalaPorDefecto } from '@/components/configuracion/tab-salas';
import {
  AvisoAforoSala, DIA_PILLS, DiaPill, FormField, SeccionFormulario, etiquetaCls, inputCls, selectCls,
} from '@/components/calendario/campos-clase';
import { aforoPorDefectoDeSesion } from '@/lib/aforo-logic';
import { ausenciaEnFecha, sufijoAusencia } from '@/lib/ausencias';
import { faltaParaCrearClase } from '@/lib/calendario/falta-para-crear-clase';
import {
  MAX_CADA_SEMANAS, MAX_DIAS_REPETICION, PLAZOS_REPETICION, avisoHorario, cierreDeFecha, fechaCorta, fechasDeRepeticion, finConDuracion, finEscritoAMano,
  fraseAlLlenarse, hastaConPlazo, instantesDe, minutosEntre, motivoSalto, planDeFechas,
  fechasPorNumero, hastaSinFin, semanaDelMes, textoMensual, type AjusteFecha,
  detalleDeTipo, planesQueLaIncluyen, plazoDe, problemaTipoNuevo, textoDuracion, textoFalloAlCrear, tituloSaltos, vistaPreviaFechas,
} from '@/lib/calendario/nueva-clase';
import type { CadaCuanto } from '@/lib/horario-fijo';
import { DURACIONES_HABITUALES, camposParaGuardar, emptyClaseForm } from '@/lib/configuracion/tipo-clase-form';
import { diaSemanaLocal, esHoraHHMM } from '@/lib/citas/slots';
import { TARJETAS_REGLAS, queCambiaElTipo, reglasGuardadas } from '@/lib/configuracion/reglas-reserva';
import { instante, lineaDeTiempoReserva, reglasEfectivasDeTipo } from '@/lib/configuracion/linea-de-tiempo-reserva';
import { puedeAbrirEnConfiguracion } from '@/lib/configuracion/destino';
import { nombreEnLista, queImparten } from '@/lib/equipo';
import { estaArchivado, tiposParaProgramar } from '@/lib/tipos-clase/orden-y-archivo';
import { cn, horaEstudio, masDias, uid as nuevoId } from '@/lib/utils';
import type { AusenciaInstructora } from '@/lib/api-client';
import type { CierreGuardado } from '@/lib/cierres/quitar-cierre';
import type { SlotSesion } from '@/lib/calendar-logic';
import type { Instructor, PlanTarifa, Sala, Sesion, Studio, TipoClase } from '@/lib/types';
import type { ResultadoEscritura } from '@/lib/errores';

export interface InicialNuevaClase {
  tipoClaseId: string;
  salaId: string;
  instructorId: string;
  fecha: string;
  horaInicio: string;
  horaFin: string;
  aforoMaximo: number;
  notas: string;
}

export type SlotConTipo = SlotSesion & { id: string; tipoClaseId?: string | null };

/** `grupo`: las clases con distinto grupo son series distintas. */
export type SesionNueva = Omit<Sesion, 'id' | 'studioId'> & { grupo?: string };

/** Lo que la serie necesita saber además de sus clases. */
export interface OpcionesSerie {
  repite: boolean; cadaSemanas: number; semanaDelMes: number | null; sinFin: boolean;
  /** Fechas del patrón que no se crean (YYYY-MM-DD). */
  omitidas: string[];
}

type Frecuencia = 'semanal' | 'quincenal' | 'mensual' | 'personalizada';
type Fin = 'fecha' | 'numero' | 'sin_fin';

export type CamposTipoNuevo = Omit<TipoClase, 'id' | 'studioId'>;

type Paso = 'empezar' | 'detalles';

/** Dónde se cambian las reglas de un tipo de clase. */
const HREF_TIPOS_DE_CLASE = '/configuracion?tab=clases&abrir=tipos-de-clase';
/** Cuántas fechas saltadas se enumeran antes de resumir. */
const SALTADAS_VISIBLES = 5;
const MAX_NUMERO_CLASES = 104;
const FRECUENCIAS: readonly { id: Frecuencia; texto: string }[] = [
  { id: 'semanal', texto: 'Cada semana' },
  { id: 'quincenal', texto: 'Cada 2 semanas' },
  { id: 'mensual', texto: 'Cada mes' },
  { id: 'personalizada', texto: 'Personalizada' },
];
/** Una clase que se repite arranca con cuatro semanas, como el «Repetir» de antes. */
const DIAS_POR_DEFECTO = 27;

// 'YYYY-MM-DD' a mediodía: `ausenciaEnFecha` lo lee con la zona del navegador, y
// a medianoche UTC un navegador al oeste de Madrid lo dejaba en el día anterior.
const mediodia = (fecha: string) => `${fecha}T12:00:00`;

export function FormularioNuevaClase({
  inicial, tiposClase, salas, instructores, ausencias, existentes, studio, planes, cierres, rol, esInstructora,
  variante = 'clase', repeticion, empezarEligiendo = false, onCrearTipo, onVariante, onCrear, onCerrar,
}: {
  inicial: InicialNuevaClase;
  tiposClase: TipoClase[];
  salas: Sala[];
  /** Todo el equipo: aquí se escoge quién imparte, como en el formulario de antes. */
  instructores: Instructor[];
  ausencias: AusenciaInstructora[];
  /** Todas las clases del estudio, para ver solapes en cualquier fecha. */
  existentes: SlotConTipo[];
  studio: Studio | null;
  planes: PlanTarifa[];
  cierres: CierreGuardado[];
  rol: string;
  /** Una instructora crea SU clase: sin elegir instructora, con las plazas fijadas y sin repetir. */
  esInstructora: boolean;
  /** Con qué arranca: «Clase semanal» abre repitiéndose cada semana. */
  variante?: 'clase' | 'semanal';
  /** Días y fecha final de partida («Duplicar serie»). */
  repeticion?: { dias: number[]; hasta: string; cada?: CadaCuanto };
  /** Abre en «Empezar» (cómo y desde qué tipo). Duplicar va directo a los detalles. */
  empezarEligiendo?: boolean;
  /** Guarda el tipo de una clase «desde cero». Sin él, no se ofrece. */
  onCrearTipo?: (campos: CamposTipoNuevo, id: string) => Promise<ResultadoEscritura>;
  /** Avisa de si ahora se repite, para el título del cajón y el aviso al crear. */
  onVariante?: (v: 'clase' | 'semanal') => void;
  onCrear: (sesiones: SesionNueva[], saltadas: string[], serie: OpcionesSerie) => Promise<ResultadoEscritura>;
  onCerrar: () => void;
}) {
  const uid = useId();
  const ids = { duracion: `${uid}-duracion`, plazas: `${uid}-plazas`, alLlenarse: `${uid}-al-llenarse`, hasta: `${uid}-hasta` };
  // Una clase «desde cero»: el tipo nuevo vive aquí hasta pulsar «Crear».
  const [desdeCero, setDesdeCero] = useState<{ nombre: string; duracionMinutos: number } | null>(null);
  const duracionDe = (id: string) => (desdeCero ? desdeCero.duracionMinutos : tiposClase.find(t => t.id === id)?.duracionMinutos ?? null);

  const [form, setForm] = useState(() => ({
    ...inicial,
    aforoTocado: false,
    // Si llega con otra duración (duplicar una clase de 50 min de un tipo de
    // 55), esa hora de fin ya es una decisión: no se recalcula. Sin tipo
    // elegido, la de por defecto no lo es: elegir tipo la ajusta.
    finTocado: finEscritoAMano(inicial.horaInicio, inicial.horaFin, duracionDe(inicial.tipoClaseId)),
  }));
  // Sin duración de tipo, mover el inicio conserva la última duración válida
  // (también tras borrar la hora: con el inicio vacío ya no se puede medir).
  const duracionPrevia = useRef(minutosEntre(inicial.horaInicio, inicial.horaFin) ?? 60);
  const [repetir, setRepetirEstado] = useState(() => variante === 'semanal' || !!repeticion);
  const [paso, setPaso] = useState<Paso>(() => (empezarEligiendo && !esInstructora ? 'empezar' : 'detalles'));
  const empezoEligiendo = empezarEligiendo && !esInstructora;
  // 👁 junto al tipo: lo que trae, sin salir del formulario.
  const [verTipo, setVerTipo] = useState(false);
  const [dias, setDias] = useState<number[]>(() => repeticion?.dias.length ? repeticion.dias : [diaSemanaLocal(inicial.fecha)]);
  const [hasta, setHasta] = useState(() => repeticion?.hasta ?? masDias(inicial.fecha, DIAS_POR_DEFECTO));
  const [hastaTocado, setHastaTocado] = useState(() => !!repeticion);
  const [frecuencia, setFrecuencia] = useState<Frecuencia>(() => repeticion?.cada?.mensual ? 'mensual'
    : repeticion?.cada?.semanas === 2 ? 'quincenal' : (repeticion?.cada?.semanas ?? 1) > 1 ? 'personalizada' : 'semanal');
  const [cadaPropio, setCadaPropio] = useState(() => (repeticion?.cada?.semanas ?? 0) > 2 ? repeticion!.cada!.semanas : 3);
  const [fin, setFin] = useState<Fin>('fecha');
  const [numero, setNumero] = useState(10);
  const [porDia, setPorDia] = useState(false);
  const [horas, setHoras] = useState<Record<number, { horaInicio: string; horaFin: string }>>({});
  const [ajustes, setAjustes] = useState<Record<string, AjusteFecha>>({});
  const [resolviendo, setResolviendo] = useState<string | null>(null);
  const [verTodas, setVerTodas] = useState(false);
  const [ahora] = useState(() => Date.now());
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Corta el doble toque antes de que React repinte el botón apagado.
  const guardandoRef = useRef(false);

  const reglasDeDinero = rol === 'PROPIETARIO';
  const colorNuevo = colorSalaPorDefecto(tiposClase.length);
  // El tipo «desde cero» como lo guardará la base de datos: con él se resuelven
  // las plazas al llenarse y cómo se reserva, igual que con uno guardado.
  const camposNuevo = useMemo<CamposTipoNuevo | null>(() => !desdeCero ? null : {
    ...camposParaGuardar(
      { ...emptyClaseForm(colorNuevo), nombre: desdeCero.nombre.trim(), duracionMinutos: String(desdeCero.duracionMinutos) },
      { modo: 'nueva', reglasDeDinero },
    ),
    fotoUrl: null,
    logoUrl: null,
  }, [desdeCero, colorNuevo, reglasDeDinero]);
  const tipoNuevo: TipoClase | null = camposNuevo ? { ...camposNuevo, id: '', studioId: studio?.id ?? '' } : null;
  const tipo = tipoNuevo ?? tiposClase.find(t => t.id === form.tipoClaseId) ?? null;
  const sala = salas.find(s => s.id === form.salaId) ?? null;
  // Solo se programa con tipos activos. El elegido se enseña aunque esté
  // archivado (duplicar una clase suya): el selector no puede mentir sobre lo
  // que hay puesto, pero no deja crearla — lo rechazaría la base de datos.
  const programables = useMemo(() => tiposParaProgramar(tiposClase), [tiposClase]);
  const opcionesTipo = tiposParaProgramar(tiposClase, form.tipoClaseId);
  const tipoArchivado = !desdeCero && estaArchivado(tipo);
  const problemaNuevo = desdeCero ? problemaTipoNuevo(desdeCero, tiposClase) : null;
  const puedeCrearDesdeCero = !!onCrearTipo && !esInstructora
    && puedeAbrirEnConfiguracion(rol, HREF_TIPOS_DE_CLASE);

  const activas = useMemo(() => queImparten(instructores), [instructores]);
  const actual = instructores.find(i => i.id === form.instructorId);
  const opcionesInstructora = actual && !actual.activo ? [actual, ...activas] : activas;

  // ── Campos que se arrastran entre sí ──────────────────────────────────────
  function cambiarTipo(tipoClaseId: string) {
    const tc = tiposClase.find(x => x.id === tipoClaseId);
    setForm(f => ({
      ...f,
      tipoClaseId,
      horaFin: f.finTocado ? f.horaFin : (finConDuracion(f.horaInicio, tc?.duracionMinutos) ?? f.horaFin),
      aforoMaximo: f.aforoTocado
        ? f.aforoMaximo
        : aforoPorDefectoDeSesion(tc?.aforoPorDefecto, salas.find(x => x.id === f.salaId)?.capacidad, f.aforoMaximo),
    }));
  }

  function cambiarSala(salaId: string) {
    const cap = salas.find(x => x.id === salaId)?.capacidad;
    setForm(f => ({
      ...f,
      salaId,
      aforoMaximo: f.aforoTocado
        ? f.aforoMaximo
        : aforoPorDefectoDeSesion(tiposClase.find(x => x.id === f.tipoClaseId)?.aforoPorDefecto, cap, f.aforoMaximo),
    }));
  }

  function cambiarInicio(horaInicio: string) {
    const actual = minutosEntre(form.horaInicio, form.horaFin);
    if (actual) duracionPrevia.current = actual;
    const duracion = duracionDe(form.tipoClaseId) ?? duracionPrevia.current;
    setForm(f => ({
      ...f,
      horaInicio,
      // La de fin escrita a mano se respeta: solo se recalcula la automática.
      horaFin: f.finTocado ? f.horaFin : (finConDuracion(horaInicio, duracion) ?? f.horaFin),
    }));
  }

  function volverAFinAutomatico() {
    setForm(f => ({ ...f, finTocado: false, horaFin: finConDuracion(f.horaInicio, duracionDe(f.tipoClaseId)) ?? f.horaFin }));
  }

  function setRepetir(v: boolean) {
    setRepetirEstado(v);
    onVariante?.(v ? 'semanal' : 'clase');
  }

  // ── Empezar ───────────────────────────────────────────────────────────────
  function empezarConTipo(id: string) {
    setDesdeCero(null);
    cambiarTipo(id);
    setPaso('detalles');
  }

  function empezarDesdeCero() {
    const duracionMinutos = 60;
    setDesdeCero({ nombre: '', duracionMinutos });
    setForm(f => ({
      ...f,
      horaFin: f.finTocado ? f.horaFin : (finConDuracion(f.horaInicio, duracionMinutos) ?? f.horaFin),
      // Sin plazas propias, las de la sala (como un tipo sin «plazas por defecto»).
      aforoMaximo: f.aforoTocado ? f.aforoMaximo : aforoPorDefectoDeSesion(null, salas.find(x => x.id === f.salaId)?.capacidad, f.aforoMaximo),
    }));
    setPaso('detalles');
  }

  function cambiarDuracionNueva(duracionMinutos: number) {
    setDesdeCero(d => (d ? { ...d, duracionMinutos } : d));
    setForm(f => ({ ...f, horaFin: f.finTocado ? f.horaFin : (finConDuracion(f.horaInicio, duracionMinutos) ?? f.horaFin) }));
  }

  function cambiarFecha(fecha: string) {
    const antes = form.fecha;
    setForm(f => ({ ...f, fecha }));
    if (!fecha) return;
    // Si solo estaba marcado el día de la fecha de antes, se mueve con ella.
    if (antes && dias.length === 1 && dias[0] === diaSemanaLocal(antes)) setDias([diaSemanaLocal(fecha)]);
    if (!hastaTocado) setHasta(frecuencia === 'mensual' ? hastaConPlazo(fecha, 26) : masDias(fecha, DIAS_POR_DEFECTO));
    setAjustes({});
  }

  function cambiarFrecuencia(valor: 'una' | Frecuencia) {
    setRepetir(valor !== 'una');
    if (valor === 'una') return;
    setFrecuencia(valor);
    // Cuatro semanas de una clase mensual son una clase: se ofrece medio año.
    if (!hastaTocado && form.fecha) setHasta(valor === 'mensual' ? hastaConPlazo(form.fecha, 26) : masDias(form.fecha, DIAS_POR_DEFECTO));
    setAjustes({});
  }

  function ajustar(f: string, cambios: AjusteFecha) {
    setAjustes(a => ({ ...a, [f]: { ...a[f], ...cambios } }));
  }
  function quitarAjuste(f: string) {
    setAjustes(a => Object.fromEntries(Object.entries(a).filter(([k]) => k !== f)));
  }

  function alternarDia(dia: number) {
    setDias(d => (d.includes(dia) ? d.filter(x => x !== dia) : [...d, dia]));
  }

  // ── Derivados ─────────────────────────────────────────────────────────────
  const { fecha, horaInicio, horaFin, salaId, instructorId, tipoClaseId, aforoMaximo } = form;
  const horaVacia = !horaInicio || !horaFin;
  const duracion = minutosEntre(horaInicio, horaFin);
  const horaInvalida = !horaVacia && duracion == null;
  const duracionTipo = tipo?.duracionMinutos ?? null;

  const puedeRepetir = !esInstructora;
  // En la clase semanal no hay interruptor: siempre se repite.
  const repite = puedeRepetir && repetir;
  const hastaMaximo = fecha ? masDias(fecha, MAX_DIAS_REPETICION) : '';
  const mensual = frecuencia === 'mensual';
  const cadaSemanas = frecuencia === 'quincenal' ? 2
    : frecuencia === 'personalizada' ? Math.min(MAX_CADA_SEMANAS, Math.max(1, Math.trunc(cadaPropio) || 1)) : 1;
  const problemaRepeticion = !repite ? null
    : !mensual && dias.length === 0 ? 'Elige al menos un día.'
    : fin === 'numero' && !(numero >= 1 && numero <= MAX_NUMERO_CLASES) ? `Pon entre 1 y ${MAX_NUMERO_CLASES} clases.`
    : fin !== 'fecha' ? null
    : !hasta || hasta < fecha ? 'La fecha final tiene que ser la de la primera clase o posterior.'
    : hasta > hastaMaximo ? 'Como mucho, hasta un año después de la primera clase.'
    : null;

  const clavesDias = [...dias].sort().join(',');
  const fechas = useMemo(() => {
    if (!fecha) return [];
    if (!repite) return [fecha];
    const d = clavesDias.split(',').filter(Boolean).map(Number);
    const p = { cadaSemanas, mensual };
    if (fin === 'numero') return fechasPorNumero(fecha, Math.min(numero, MAX_NUMERO_CLASES), d, p);
    return fechasDeRepeticion(fecha, fin === 'sin_fin' ? hastaSinFin(fecha, p) : hasta, d, p);
  }, [fecha, repite, hasta, clavesDias, cadaSemanas, mensual, fin, numero]);

  // Horario distinto por día: solo tiene sentido con dos o más días marcados.
  const puedePorDia = repite && !mensual && dias.length > 1;
  const horaPorDia = useMemo(
    () => (puedePorDia && porDia
      ? Object.fromEntries(dias.map(d => [d, horas[d] ?? { horaInicio, horaFin }]))
      : undefined),
    [puedePorDia, porDia, dias, horas, horaInicio, horaFin],
  );
  const horasMal = !!horaPorDia && Object.values(horaPorDia).some(h => minutosEntre(h.horaInicio, h.horaFin) == null);

  const plan = useMemo(
    () => planDeFechas({
      fechas, horaInicio, horaFin, salaId, instructorId, existentes, cierres, saltarCierres: repite, ahora,
      horaPorDia, ajustes: repite ? ajustes : undefined,
    }),
    [fechas, horaInicio, horaFin, salaId, instructorId, existentes, cierres, repite, ahora, horaPorDia, ajustes],
  );
  const ajustadas = plan.crear.filter(x => x.esExcepcion);
  const primera = plan.crear[0]?.fecha ?? null;

  const faltaConfigurar = faltaParaCrearClase({
    tipoClaseId: desdeCero ? 'nuevo' : tipoClaseId, salaId, instructorId,
    hayTipos: !!desdeCero || programables.length > 0, haySalas: salas.length > 0, hayInstructoras: instructores.length > 0,
    exigeInstructora: false, hayArchivados: tiposClase.length > programables.length,
  });

  // Una sola clase que choca BLOQUEA (la base de datos la rechazaría igual:
  // sesiones_sala_sin_solape, sesiones_instructor_sin_solape). Con repetición, se
  // salta esa fecha y se crean las demás.
  const choqueUnico = !repite && !horaVacia && !horaInvalida ? plan.saltadas[0] ?? null : null;
  const aCrear = plan.crear.length;
  const vistaPrevia = vistaPreviaFechas(plan);
  const verSaltadas = verTodas ? plan.saltadas.length : SALTADAS_VISIBLES;
  const plazoActual = plazoDe(fecha, hasta);

  function elegirPlazo(semanas: number) {
    if (!fecha) return;
    setHasta(hastaConPlazo(fecha, semanas));
    setHastaTocado(true);
  }

  const nombreSala = (id: string) => salas.find(s => s.id === id)?.nombre ?? 'La sala';
  const nombreInstructora = (id: string) => instructores.find(i => i.id === id)?.nombre ?? 'El instructor';
  const nombreClase = (s: SlotConTipo) => (s.tipoClaseId ? tiposClase.find(t => t.id === s.tipoClaseId)?.nombre : null);
  const nombres = { sala: nombreSala, instructora: nombreInstructora, clase: nombreClase };

  // Horario del estudio: un aviso por cada día de la semana en que cae fuera.
  const horario = { semana: studio?.horarioSemana, apertura: studio?.horaApertura, cierre: studio?.horaCierre };
  const diasConClase = [...new Set((repite ? plan.crear.map(x => x.fecha) : fecha ? [fecha] : []).map(diaSemanaLocal))];
  const avisosHorario = horaVacia || horaInvalida ? [] : diasConClase
    .map(d => avisoHorario(d, horaPorDia?.[d]?.horaInicio ?? horaInicio, horaPorDia?.[d]?.horaFin ?? horaFin, horario))
    .filter((x): x is string => !!x);
  const yaPasada = !repite && !!plan.saltadas[0]?.pasada;
  const cierreUnico = !repite && fecha ? cierreDeFecha(fecha, cierres) : null;

  const ausenteEn = instructorId
    ? (repite ? plan.crear.map(x => x.fecha) : fecha ? [fecha] : [])
        .map(f => ({ f, a: ausenciaEnFecha(ausencias, instructorId, mediodia(f)) }))
        .filter(x => x.a)
    : [];

  // «Cómo se reserva esta clase»: las reglas del tipo resueltas como al reservar
  // (`reglasEfectivasDeTipo`, con los planes: sin nada a la venta no se exige
  // plan) y contadas sobre la primera clase que se va a crear, con la misma línea
  // de tiempo que «Así lo vive tu alumna» en Configuración.
  const reglasEstudio = reglasGuardadas(studio);
  const reglasDeLaClase = reglasEfectivasDeTipo(reglasEstudio, tipo, planes);
  const inicioPrimera = plan.crear[0]?.inicio
    ?? (fecha && esHoraHHMM(horaInicio) ? instantesDe(fecha, horaInicio, horaInicio).inicio : null);
  const pasosReserva = inicioPrimera ? lineaDeTiempoReserva(reglasDeLaClase, new Date(inicioPrimera)) : [];
  const incluyen = reglasDeLaClase.reservaExigirPlan ? planesQueLaIncluyen(planes, desdeCero ? undefined : tipo?.id) : [];
  const propias = !desdeCero && !!tipo && TARJETAS_REGLAS.some(id => queCambiaElTipo(id, tipo, reglasEstudio) != null);
  const alLlenarse = fraseAlLlenarse(studio, tipo);
  const hrefTipos = puedeAbrirEnConfiguracion(rol, HREF_TIPOS_DE_CLASE) ? HREF_TIPOS_DE_CLASE : null;

  const origenPlazas = form.aforoTocado ? 'plazas elegidas por ti'
    : tipo?.aforoPorDefecto != null ? 'plazas por defecto de este tipo de clase'
    : 'plazas de la sala';

  // Un campo de número vacío da 0: una clase sin plazas no se puede reservar.
  const plazasInvalidas = !(aforoMaximo >= 1);

  // Lo que impide crear la clase: tampoco deja pasar de «Detalles».
  const noSePuedeCrear = !!faltaConfigurar || tipoArchivado || !!problemaNuevo || horaVacia || horaInvalida || !!choqueUnico || plazasInvalidas
    || yaPasada || horasMal
    || (repite && (!!problemaRepeticion || aCrear === 0));
  const bloqueado = noSePuedeCrear || guardando;

  async function crear() {
    if (bloqueado || guardandoRef.current) return;
    guardandoRef.current = true;
    setGuardando(true);
    setError(null);
    const varias = repite && aCrear > 1;
    let idTipo = tipoClaseId;
    if (desdeCero && camposNuevo && onCrearTipo) {
      // El tipo va antes que la clase (la clase lo necesita). Si luego falla la
      // clase, el tipo ya existe: se queda elegido y reintentar no lo duplica.
      idTipo = `tc-${nuevoId()}`;
      const r = await onCrearTipo(camposNuevo, idTipo);
      if (!r.ok) {
        guardandoRef.current = false;
        setGuardando(false);
        setError(textoFalloAlCrear({
          error: r.error, varias, tipoNuevo: { nombre: camposNuevo.nombre, guardado: r.sinConfirmar ? 'no-se-sabe' : 'no' },
        }));
        return;
      }
      setDesdeCero(null);
      setForm(f => ({ ...f, tipoClaseId: idTipo }));
    }
    const sesiones: SesionNueva[] = plan.crear.map(x => {
      const base = horaPorDia?.[diaSemanaLocal(x.fecha)];
      const capacidad = salas.find(s => s.id === x.salaId)?.capacidad;
      return {
        tipoClaseId: idTipo, salaId: x.salaId, instructorId: x.instructorId,
        inicio: x.inicio, fin: x.fin,
        // Una fecha movida a una sala más pequeña no puede prometer sus plazas.
        aforoMaximo: x.salaId !== salaId && capacidad ? Math.min(aforoMaximo, capacidad) : aforoMaximo,
        cancelada: false,
        notas: form.notas || null,
        precioPuntual: null,
        ...(x.esExcepcion ? { esExcepcion: true } : {}),
        ...(base ? { grupo: `${base.horaInicio}-${base.horaFin}` } : {}),
      };
    });
    const res = await onCrear(sesiones, plan.saltadas.map(s => fechaCorta(s.fecha)), {
      cadaSemanas: repite && !mensual ? cadaSemanas : 1,
      semanaDelMes: repite && mensual ? semanaDelMes(fecha) : null,
      sinFin: repite && fin === 'sin_fin',
      repite,
      omitidas: repite ? plan.saltadas.map(s => s.fecha) : [],
    });
    guardandoRef.current = false;
    setGuardando(false);
    if (!res.ok) {
      setError(textoFalloAlCrear({
        error: res.error, sinConfirmar: res.sinConfirmar, varias,
        ...(idTipo !== tipoClaseId && camposNuevo ? { tipoNuevo: { nombre: camposNuevo.nombre, guardado: 'si' as const } } : {}),
      }));
    }
  }

  const tituloCajon = !repite ? 'Nueva clase' : frecuencia === 'semanal' ? 'Nueva clase semanal' : 'Nueva clase que se repite';
  const entradilla = paso === 'empezar'
    ? 'Elige si se repite y con qué tipo de clase empiezas.'
    : repite
      ? 'Tus clientes pueden tenerla como clase fija y no reservarla cada vez.'
      : esInstructora
        ? 'Una clase tuya en un día concreto.'
        : 'Una clase en un día concreto.';

  const textoBoton = guardando ? 'Guardando…'
    : !repite ? 'Crear clase'
    : aCrear > 0 ? `Crear ${aCrear} ${aCrear === 1 ? 'clase' : 'clases'}`
    : 'Crear clases';

  const avisoCaja = 'rounded-xl px-3.5 py-2.5 text-xs flex gap-2';

  // Lo que se va a crear, en una frase, para no tener que releer el formulario.
  const resumen = !tipo || !sala || !fecha || horaVacia || horaInvalida ? null : [
    tipo.nombre || 'Clase nueva',
    repite ? `${aCrear} ${aCrear === 1 ? 'clase' : 'clases'} desde el ${fechaCorta(primera ?? fecha)}${fin === 'sin_fin' ? ', sin fecha de fin' : ''}` : fechaCorta(fecha),
    horaPorDia ? 'horario según el día' : `${horaInicio}–${horaFin}`,
    sala.nombre,
    instructorId ? nombreInstructora(instructorId) : 'sin instructor',
    `${aforoMaximo} plazas`,
  ].join(' · ');

  return (
    <>
      <div className="px-6 py-5 flex items-start justify-between gap-3 border-b border-border shrink-0">
          <div className="min-w-0 space-y-1">
            <h2 className="text-lg font-extrabold text-foreground tracking-tight">{tituloCajon}</h2>
            <p className="text-xs leading-relaxed text-muted-foreground text-pretty">{entradilla}</p>
          </div>
          <button onClick={onCerrar} aria-label="Cerrar" className="w-8 h-8 shrink-0 rounded-full bg-muted flex items-center justify-center hover:bg-border transition-colors">
            <X size={16} className="text-foreground" />
          </button>
      </div>

      <div key={paso} className="flex-1 overflow-y-auto overscroll-contain bg-[var(--pn-superficie-2,var(--muted))]/40 px-4 py-4 space-y-3 sm:px-5">
        {paso === 'empezar' && (
          <EmpezarNuevaClase
            tipos={programables}
            modo={repetir ? 'semanal' : 'una'}
            onModo={(m: ModoNuevaClase) => setRepetir(m === 'semanal')}
            puedeRepetir={puedeRepetir}
            puedeCrearDesdeCero={puedeCrearDesdeCero}
            onElegirTipo={empezarConTipo}
            onDesdeCero={empezarDesdeCero}
          />
        )}

        {paso === 'detalles' && (
          <>
            <SeccionFormulario
              titulo="Actividad"
              descripcion={desdeCero
                ? 'Se guarda como tipo de clase para la próxima vez, con las reglas de reserva de tu estudio. Las cambias luego en Tipos de clase.'
                : undefined}
              accion={desdeCero ? (
                <button
                  type="button"
                  onClick={() => { setDesdeCero(null); if (empezoEligiendo) setPaso('empezar'); }}
                  className="shrink-0 text-xs font-semibold text-foreground underline underline-offset-2"
                >
                  Usar uno que ya tengo
                </button>
              ) : undefined}
            >
              {desdeCero ? (
                <>
                  <FormField label="Nombre de la clase">
                    <input
                      className={inputCls}
                      value={desdeCero.nombre}
                      maxLength={60}
                      autoFocus
                      placeholder="Reformer iniciación"
                      aria-invalid={!!problemaNuevo && !!desdeCero.nombre.trim() || undefined}
                      onChange={e => { const nombre = e.target.value; setDesdeCero(d => (d ? { ...d, nombre } : d)); }}
                    />
                  </FormField>
                  <div className="space-y-1.5">
                    <span className={etiquetaCls} id={`${uid}-duracion-tipo`}>Duración</span>
                    <div role="group" aria-labelledby={`${uid}-duracion-tipo`} className="flex flex-wrap gap-1.5">
                      {DURACIONES_HABITUALES.map(min => (
                        <button
                          key={min}
                          type="button"
                          aria-pressed={desdeCero.duracionMinutos === min}
                          onClick={() => cambiarDuracionNueva(min)}
                          className={cn(
                            'min-h-9 rounded-full border px-3 text-xs font-semibold transition-colors pointer-fine:min-h-7',
                            desdeCero.duracionMinutos === min ? 'border-foreground bg-foreground text-background' : 'border-border bg-card text-foreground hover:bg-muted',
                          )}
                        >
                          {min} min
                        </button>
                      ))}
                    </div>
                  </div>
                  {problemaNuevo && desdeCero.nombre.trim() && <p role="alert" className="text-xs text-destructive">{problemaNuevo}</p>}
                </>
              ) : (
                // El selector va solo dentro de FormField: la etiqueta se asocia a su
                // hijo directo, y con 👁 y + dentro el selector se quedaba sin nombre.
                <div className="flex items-end gap-2">
                <div className="min-w-0 flex-1">
                <FormField
                  label="Tipo de clase"
                  description={tipoArchivado ? 'Este tipo está archivado: ya no se programan clases nuevas suyas. Elige otro, o recupéralo en Configuración.' : undefined}
                >
                  <select className={selectCls} value={tipoClaseId} onChange={e => cambiarTipo(e.target.value)}>
                    {!tipoClaseId && (
                      <option value="">{programables.length ? 'Elige un tipo de clase' : tiposClase.length ? 'Todos tus tipos de clase están archivados' : 'Primero crea un tipo de clase'}</option>
                    )}
                    {opcionesTipo.map(t => (
                      <option key={t.id} value={t.id} disabled={estaArchivado(t)}>
                        {[t.nombre, t.duracionMinutos ? `${t.duracionMinutos} min` : null, t.aforoPorDefecto != null ? `${t.aforoPorDefecto} plazas` : null, estaArchivado(t) ? 'archivado' : null]
                          .filter(Boolean).join(' · ')}
                      </option>
                    ))}
                  </select>
                </FormField>
                </div>
                {/* Mismo alto que el selector, para que 👁 y + queden centrados con él. */}
                <div className="flex h-[42px] shrink-0 items-center gap-2 pointer-coarse:h-[46px]">
                  {tipo && (
                    <button
                      type="button"
                      aria-label="Ver lo que trae este tipo de clase"
                      title="Ver lo que trae este tipo de clase"
                      aria-expanded={verTipo}
                      onClick={() => setVerTipo(v => !v)}
                      className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg border border-border transition-colors hover:bg-muted', verTipo ? 'bg-muted text-foreground' : 'bg-card text-muted-foreground')}
                    >
                      <Eye size={16} aria-hidden />
                    </button>
                  )}
                  {puedeCrearDesdeCero && (
                    <button
                      type="button"
                      aria-label="Crear un tipo de clase nuevo"
                      title="Crear un tipo de clase nuevo"
                      onClick={empezarDesdeCero}
                      className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <Plus size={16} aria-hidden />
                    </button>
                  )}
                </div>
                </div>
              )}
              {!desdeCero && verTipo && tipo && (
                <div data-testid="lo-que-trae-el-tipo" className="space-y-1 rounded-xl bg-[var(--pn-superficie-2,var(--muted))]/60 px-3.5 py-2.5 text-xs text-muted-foreground">
                  <p className="font-semibold text-foreground">{tipo.nombre} · {detalleDeTipo(tipo)}</p>
                  {tipo.descripcion && <p className="text-pretty">{tipo.descripcion}</p>}
                  <p>{propias ? 'Tiene reglas de reserva propias.' : 'Sigue las reglas de reserva de tu estudio.'}</p>
                  {hrefTipos && <Link href={hrefTipos} className="inline-block font-semibold text-foreground underline underline-offset-2">Editar en Tipos de clase</Link>}
                </div>
              )}
            </SeccionFormulario>

            <SeccionFormulario titulo="Horario y repetición" testId="seccion-cuando">
              <FormField
                label={repite ? 'Desde' : 'Fecha'}
                description={repite && primera && primera !== fecha ? `La primera clase será el ${fechaCorta(primera)}.` : undefined}
              >
                <input type="date" className={inputCls} value={fecha} onChange={e => cambiarFecha(e.target.value)} />
              </FormField>

              <div className="grid grid-cols-2 gap-3">
                <FormField label="Empieza">
                  <input type="time" className={inputCls} value={horaInicio} aria-invalid={!esHoraHHMM(horaInicio) || undefined} onChange={e => cambiarInicio(e.target.value)} />
                </FormField>
                {/* La duración junto a la etiqueta y no dentro del campo (a 390 px la
                    hora no cabía al lado), y fuera del flujo: con cualquier otra
                    maqueta el campo quedaba a otra altura que «Empieza». */}
                <div className="relative">
                  <FormField label="Termina">
                    <input
                      type="time"
                      className={inputCls}
                      value={horaFin}
                      aria-invalid={(!horaVacia && horaInvalida) || !esHoraHHMM(horaFin) || undefined}
                      aria-describedby={duracion != null ? ids.duracion : undefined}
                      onChange={e => setForm(f => ({ ...f, horaFin: e.target.value, finTocado: true }))}
                    />
                  </FormField>
                  {duracion != null && (
                    <span id={ids.duracion} data-testid="duracion-clase" className="absolute right-0 top-0 text-xs text-muted-foreground">
                      ({textoDuracion(duracion)})
                    </span>
                  )}
                </div>
              </div>
              {form.finTocado && duracionTipo && duracion !== duracionTipo && !horaVacia && (
                <button type="button" onClick={volverAFinAutomatico} className="-mt-1 text-xs font-semibold text-foreground underline underline-offset-2">
                  Volver a la duración del tipo ({textoDuracion(duracionTipo)})
                </button>
              )}

              {puedeRepetir && (
                <>
                  <div role="radiogroup" aria-label="Se repite" className="flex flex-wrap gap-1.5">
                    <Pastilla activa={!repetir} onClick={() => cambiarFrecuencia('una')}>Una sola vez</Pastilla>
                    {FRECUENCIAS.map(o => (
                      <Pastilla key={o.id} activa={repetir && frecuencia === o.id} onClick={() => cambiarFrecuencia(o.id)}>{o.texto}</Pastilla>
                    ))}
                  </div>

                  {repite && (
                    <>
                      {frecuencia === 'personalizada' && (
                        <label className="flex items-center gap-2 text-sm text-foreground">
                          Cada
                          <input type="number" min={1} max={MAX_CADA_SEMANAS} className={cn(inputCls, 'w-20')} value={cadaPropio} onChange={e => { setCadaPropio(Number(e.target.value)); setAjustes({}); }} />
                          semanas
                        </label>
                      )}
                      {mensual ? (
                        fecha && <p className="text-sm text-foreground">Se repite {textoMensual(fecha)}.</p>
                      ) : (
                        <div role="group" aria-label="Días de la semana" className="grid max-w-sm grid-cols-7 gap-1.5 pointer-fine:flex pointer-fine:items-center pointer-fine:gap-2">
                          {DIA_PILLS.map(({ label, nombre, day }) => (
                            <DiaPill key={day} label={label} nombre={nombre} active={dias.includes(day)} onClick={() => alternarDia(day)} />
                          ))}
                        </div>
                      )}

                      {puedePorDia && (
                        <div className="space-y-2">
                          <label className="flex items-center gap-2 text-sm text-foreground">
                            <input type="checkbox" checked={porDia} onChange={e => setPorDia(e.target.checked)} />
                            Horario distinto según el día
                          </label>
                          {horaPorDia && DIA_PILLS.filter(d => dias.includes(d.day)).map(({ nombre, day }) => (
                            <div key={day} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2">
                              <span className="text-sm capitalize text-foreground">{nombre}</span>
                              {(['horaInicio', 'horaFin'] as const).map(campo => (
                                <input
                                  key={campo}
                                  type="time"
                                  aria-label={`${campo === 'horaInicio' ? 'Empieza' : 'Termina'} el ${nombre}`}
                                  className={cn(inputCls, 'w-32')}
                                  value={horaPorDia[day][campo]}
                                  onChange={e => setHoras(h => ({ ...h, [day]: { ...horaPorDia[day], [campo]: e.target.value } }))}
                                />
                              ))}
                            </div>
                          ))}
                          {horaPorDia && <p className="text-xs text-muted-foreground">Cada horario distinto queda como su propia serie: «esta y las siguientes» cambia solo la suya.</p>}
                          {horasMal && <p role="alert" className="text-xs text-destructive">Revisa las horas: cada clase tiene que terminar después de empezar.</p>}
                        </div>
                      )}

                      <div className="space-y-1.5">
                        <span className={etiquetaCls}>Termina</span>
                        <div role="radiogroup" aria-label="Cuándo termina la repetición" className="flex flex-wrap gap-1.5">
                          <Pastilla activa={fin === 'fecha'} onClick={() => setFin('fecha')}>En una fecha</Pastilla>
                          <Pastilla activa={fin === 'numero'} onClick={() => setFin('numero')}>Tras un número de clases</Pastilla>
                          <Pastilla activa={fin === 'sin_fin'} onClick={() => setFin('sin_fin')}>Sin fecha de fin</Pastilla>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-sm text-foreground">
                          {fin === 'fecha' && (
                            <>
                              <label htmlFor={ids.hasta} className={etiquetaCls}>Hasta el</label>
                              <input
                                id={ids.hasta}
                                type="date"
                                className={cn(inputCls, 'w-auto')}
                                value={hasta}
                                min={fecha || undefined}
                                max={hastaMaximo || undefined}
                                aria-invalid={!!problemaRepeticion}
                                onChange={e => { setHasta(e.target.value); setHastaTocado(true); }}
                              />
                            </>
                          )}
                          {fin === 'numero' && (
                            <label className="flex items-center gap-2">
                              <input type="number" min={1} max={MAX_NUMERO_CLASES} aria-label="Número de clases" className={cn(inputCls, 'w-24')} value={numero} onChange={e => setNumero(Number(e.target.value))} />
                              clases
                            </label>
                          )}
                          {!problemaRepeticion && (
                            <span data-testid="clases-repeticion" className="text-muted-foreground">
                              · {fechas.length} {fechas.length === 1 ? 'clase' : 'clases'}
                            </span>
                          )}
                        </div>
                        {fin === 'fecha' && (
                          <div role="group" aria-label="Plazos rápidos" className="flex flex-wrap gap-1.5">
                            {PLAZOS_REPETICION.map(p => (
                              <button
                                key={p.id}
                                type="button"
                                aria-pressed={plazoActual === p.id}
                                onClick={() => elegirPlazo(p.semanas)}
                                className={pastillaCls(plazoActual === p.id)}
                              >
                                {p.etiqueta}
                              </button>
                            ))}
                          </div>
                        )}
                        <p className="text-xs leading-relaxed text-muted-foreground text-pretty">
                          {fin === 'sin_fin'
                            ? 'Se crean las primeras clases y la serie se alarga sola cuando le quedan 30 días. Puedes pararlo desde Horario.'
                            : 'Cuando se acerque el final te avisamos y la alargas desde Horario.'}
                        </p>
                      </div>
                      {problemaRepeticion && <p role="alert" className="text-xs text-destructive">{problemaRepeticion}</p>}

                      {!problemaRepeticion && vistaPrevia.fechas.length > 0 && (
                        <ul data-testid="vista-previa-fechas" className="flex flex-wrap gap-1.5" aria-label="Fechas que se van a crear">
                          {vistaPrevia.fechas.map(f => (
                            <li
                              key={f.fecha}
                              className={cn(
                                'rounded-md px-2 py-1 text-xs tabular-nums',
                                f.saltada ? 'bg-warning/10 text-muted-foreground line-through' : 'bg-card text-foreground border border-border',
                              )}
                            >
                              {f.texto}{f.saltada && <span className="sr-only"> (se salta)</span>}
                            </li>
                          ))}
                          {vistaPrevia.resto > 0 && <li className="px-1 py-1 text-xs text-muted-foreground">y {vistaPrevia.resto} más</li>}
                        </ul>
                      )}

                      {!problemaRepeticion && plan.saltadas.length > 0 && (
                        <div data-testid="fechas-saltadas" className="rounded-xl border border-warning/40 bg-card px-3 py-2.5">
                          <p className="flex items-center gap-1.5 text-[13px] font-semibold text-foreground">
                            <AlertTriangle size={14} className="text-warning" aria-hidden />{tituloSaltos(plan.saltadas)}
                          </p>
                          <ul className="mt-1 divide-y divide-border text-xs text-muted-foreground">
                            {plan.saltadas.slice(0, verSaltadas).map(x => (
                              <li key={x.fecha} className="py-1.5">
                                <div className="flex items-start justify-between gap-2">
                                  <span className="min-w-0">{motivoSalto(x, nombres)}</span>
                                  {x.omitida ? (
                                    <button type="button" onClick={() => quitarAjuste(x.fecha)} className={enlaceCls}>Volver a incluir</button>
                                  ) : !x.pasada && (
                                    <button type="button" aria-expanded={resolviendo === x.fecha} aria-label={`Resolver ${fechaCorta(x.fecha)}`} onClick={() => setResolviendo(r => (r === x.fecha ? null : x.fecha))} className={enlaceCls}>Resolver</button>
                                  )}
                                </div>
                                {resolviendo === x.fecha && !x.omitida && (
                                  <div className="mt-2 grid grid-cols-2 gap-2">
                                    <FormField label="Sala">
                                      <select className={selectCls} value={x.salaId} onChange={e => ajustar(x.fecha, { salaId: e.target.value })}>
                                        {salas.map(s => <option key={s.id} value={s.id}>{s.nombre} · {s.capacidad}</option>)}
                                      </select>
                                    </FormField>
                                    <FormField label="Instructor">
                                      <select className={selectCls} value={x.instructorId} onChange={e => ajustar(x.fecha, { instructorId: e.target.value })}>
                                        <option value="">Sin instructor</option>
                                        {opcionesInstructora.map(i => (
                                          <option key={i.id} value={i.id}>{nombreEnLista(i, opcionesInstructora)}{sufijoAusencia(ausenciaEnFecha(ausencias, i.id, mediodia(x.fecha)))}</option>
                                        ))}
                                      </select>
                                    </FormField>
                                    <FormField label="Empieza">
                                      <input type="time" className={inputCls} value={x.horaInicio} onChange={e => ajustar(x.fecha, { horaInicio: e.target.value, horaFin: finConDuracion(e.target.value, minutosEntre(x.horaInicio, x.horaFin)) ?? x.horaFin })} />
                                    </FormField>
                                    <FormField label="Termina">
                                      <input type="time" className={inputCls} value={x.horaFin} onChange={e => ajustar(x.fecha, { horaFin: e.target.value })} />
                                    </FormField>
                                    <button type="button" onClick={() => { ajustar(x.fecha, { omitir: true }); setResolviendo(null); }} className={cn(enlaceCls, 'justify-self-start')}>Omitir esta fecha</button>
                                  </div>
                                )}
                              </li>
                            ))}
                          </ul>
                          {plan.saltadas.length > verSaltadas && (
                            <button type="button" onClick={() => setVerTodas(true)} className={enlaceCls}>Ver las {plan.saltadas.length - verSaltadas} que faltan</button>
                          )}
                          <p className={cn('mt-1.5 text-xs', aCrear === 0 ? 'text-destructive' : 'text-foreground')}>
                            {aCrear === 0
                              ? 'No queda ninguna fecha libre: cambia la hora, la sala o el instructor.'
                              : `Se ${aCrear === 1 ? 'creará la otra' : `crearán las otras ${aCrear}`}. Las que no resuelvas no se crean.`}
                          </p>
                        </div>
                      )}

                      {ajustadas.length > 0 && (
                        <ul data-testid="fechas-ajustadas" className="space-y-1 text-xs text-foreground">
                          {ajustadas.map(x => (
                            <li key={x.fecha} className="flex items-center justify-between gap-2">
                              <span>{fechaCorta(x.fecha)} · solo esta: {x.horaInicio}–{x.horaFin} · {nombreSala(x.salaId)} · {x.instructorId ? nombreInstructora(x.instructorId) : 'sin instructor'}</span>
                              <button type="button" onClick={() => quitarAjuste(x.fecha)} className={enlaceCls}>Deshacer</button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </>
                  )}
                </>
              )}

              {yaPasada && (
                <p role="alert" data-testid="hora-pasada" className="text-xs text-destructive">Esa hora ya ha pasado: elige una fecha u hora posterior.</p>
              )}

              {(avisosHorario.length > 0 || cierreUnico) && (
                <div data-testid="aviso-horario" className="flex items-start gap-2 rounded-xl bg-warning/15 px-3.5 py-2.5 text-xs text-foreground">
                  <CalendarClock size={14} className="mt-0.5 shrink-0" aria-hidden />
                  <p className="text-pretty">
                    {cierreUnico && <>Ese día el centro está cerrado{cierreUnico.motivo ? ` (${cierreUnico.motivo})` : ''}: nadie podrá reservarla. </>}
                    {avisosHorario.join(' ')}
                    {' '}{repite ? 'Puedes crearlas igual.' : 'Puedes crearla igual.'}
                  </p>
                </div>
              )}
            </SeccionFormulario>

            <SeccionFormulario
              titulo={esInstructora ? 'Sala' : 'Sala e instructor'}
            >
              <div className={cn('grid gap-3', !esInstructora && 'grid-cols-1 sm:grid-cols-2')}>
                <FormField label="Sala">
                  <select className={selectCls} value={salaId} onChange={e => cambiarSala(e.target.value)}>
                    {!salaId && <option value="">{salas.length ? 'Elige una sala' : 'Primero crea una sala'}</option>}
                    {salas.map(s => <option key={s.id} value={s.id}>{s.nombre} · {s.capacidad}</option>)}
                  </select>
                </FormField>
                {/* Una instructora crea SU clase: no se le ofrece elegir (la RLS
                    rechazaría el INSERT de una clase de otra). */}
                {!esInstructora && (
                  <FormField label="Instructor">
                    <select className={selectCls} value={instructorId} onChange={e => setForm(f => ({ ...f, instructorId: e.target.value }))}>
                      {/* Opcional: una clase sin instructora es un estado que el producto ya admite
                          (instructor_id nulo); se asigna después desde la clase. */}
                      <option value="">Sin instructor (la asignas después)</option>
                      {opcionesInstructora.map(i => {
                        const au = fecha ? ausenciaEnFecha(ausencias, i.id, mediodia(fecha)) : null;
                        return <option key={i.id} value={i.id}>{nombreEnLista(i, opcionesInstructora)}{i.activo ? '' : ' · ya no está en el equipo'}{sufijoAusencia(au)}</option>;
                      })}
                    </select>
                  </FormField>
                )}
              </div>

              {ausenteEn.length > 0 && (
                <div className={cn(avisoCaja, 'bg-warning/10 border border-warning/30 text-foreground')}>
                  <AlertTriangle size={14} className="shrink-0 mt-0.5 text-warning" aria-hidden />
                  <p>
                    <span className="font-bold">{nombreInstructora(instructorId)}</span>
                    {ausenteEn.length === 1
                      ? `${sufijoAusencia(ausenteEn[0].a).replace(' · ', ' está ') || ' está ausente'}${repite ? ` el ${fechaCorta(ausenteEn[0].f)}` : ' ese día'}.`
                      : ` está ausente en ${ausenteEn.length} de estas fechas (${ausenteEn.slice(0, 3).map(x => fechaCorta(x.f)).join(', ')}${ausenteEn.length > 3 ? '…' : ''}).`}
                    {' '}Comprueba que sea una sustitución deliberada.
                  </p>
                </div>
              )}
            </SeccionFormulario>

            <SeccionFormulario titulo="Plazas y reserva">
              <div className="space-y-1.5">
                <label htmlFor={ids.plazas} className={etiquetaCls}>Plazas</label>
                <div className="flex items-center gap-3">
                  <input
                    id={ids.plazas}
                    type="number" min={1} max={300}
                    className={cn(inputCls, 'w-24', esInstructora && 'opacity-60')}
                    value={aforoMaximo}
                    disabled={esInstructora}
                    readOnly={esInstructora}
                    aria-describedby={ids.alLlenarse}
                    aria-invalid={plazasInvalidas || undefined}
                    onChange={e => setForm(f => ({ ...f, aforoMaximo: Number(e.target.value), aforoTocado: true }))}
                  />
                  <span className="text-xs text-muted-foreground text-pretty">
                    {sala ? `La sala tiene ${sala.capacidad} sitios` : 'Elige una sala'} · {origenPlazas}
                  </span>
                </div>
                {plazasInvalidas && <p role="alert" className="text-xs text-destructive">Pon al menos 1 plaza.</p>}
                <p id={ids.alLlenarse} data-testid="al-llenarse" className="text-xs leading-relaxed text-muted-foreground text-pretty">
                  {alLlenarse}
                </p>
                <AvisoAforoSala salas={salas} salaId={salaId} aforo={aforoMaximo} />
              </div>

              {repite && tipo && !desdeCero && (
                <p data-testid="modalidad-reserva" className="text-xs leading-relaxed text-muted-foreground text-pretty">
                  {tipo.maxPlazasFijas != null
                    ? `Reserva mixta: como mucho ${tipo.maxPlazasFijas} de las ${aforoMaximo} plazas pueden ser fijas; el resto se reserva libre.`
                    : 'Reserva libre y plazas fijas, sin tope propio de fijas.'}
                  {hrefTipos && <> <Link href={hrefTipos} className="font-semibold text-foreground underline underline-offset-2">Cambiar el tope</Link></>}
                </p>
              )}

              {tipo && (
                <details className="group rounded-xl border border-border">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-semibold text-foreground [&::-webkit-details-marker]:hidden">
                    <span className="flex items-center gap-2"><Info size={15} aria-hidden />Cómo se reserva esta clase</span>
                    <span className="flex items-center gap-2">
                      {propias && (
                        <Badge variant="outline" className="h-auto whitespace-normal text-left">Reglas propias de {tipo.nombre}</Badge>
                      )}
                      <ChevronDown size={15} aria-hidden className="shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                    </span>
                  </summary>
                  <div className="space-y-2 border-t border-border px-4 py-3 text-xs text-muted-foreground">
                    {inicioPrimera && <p>Así lo vive tu cliente en la clase del {instante(new Date(inicioPrimera))}:</p>}
                    <ol className="space-y-1.5">
                      {pasosReserva.map(p => (
                        <li key={p.id} className="text-pretty">
                          <span className="block font-semibold text-foreground">
                            {p.que} <span className="font-normal text-muted-foreground">· {p.cuando}</span>
                          </span>
                          <span className="block">{p.detalle}</span>
                        </li>
                      ))}
                    </ol>
                    {reglasDeLaClase.reservaExigirPlan && (
                      <p className="text-pretty">
                        {incluyen.length > 0
                          ? `Bonos y planes que la incluyen: ${incluyen.slice(0, 3).join(', ')}${incluyen.length > 3 ? ` y ${incluyen.length - 3} más` : ''}.`
                          : desdeCero
                            ? 'Es un tipo nuevo: ningún bono ni plan lo incluye todavía. Añádelo a los que quieras en Tarifas.'
                            : 'Ninguno de los bonos y planes que vendes la incluye.'}
                      </p>
                    )}
                    {hrefTipos && !desdeCero && (
                      <Link href={hrefTipos} className="inline-block pt-1 font-semibold text-foreground underline underline-offset-2">Cambiar en el tipo de clase</Link>
                    )}
                  </div>
                </details>
              )}
            </SeccionFormulario>


            <details className="group rounded-2xl border border-border bg-card">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-[14px] font-semibold text-foreground [&::-webkit-details-marker]:hidden">
                Configuración avanzada
                <ChevronDown size={15} aria-hidden className="shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
              </summary>
              <div className="border-t border-border p-4">
                <FormField label="Notas (opcional)" description="Para tu equipo: material, cambios, cualquier aviso.">
                  <textarea
                    className={inputCls + ' resize-none h-20'}
                    value={form.notas}
                    onChange={e => setForm(f => ({ ...f, notas: e.target.value }))}
                    placeholder="Indicaciones especiales, material necesario..."
                  />
                </FormField>
              </div>
            </details>
          </>
        )}
      </div>

      {paso === 'detalles' && (
        <>
          {faltaConfigurar && (
            <div className="px-6 pb-1 shrink-0">
              <div className={cn(avisoCaja, 'bg-warning/10 border border-warning/30 text-amber-900')}>
                <AlertTriangle size={14} className="shrink-0 mt-0.5 text-warning" />
                <div>
                  <p>Para crear la clase falta {faltaConfigurar.faltan.join(', ')}.</p>
                  {faltaConfigurar.porCrear.map(x => (
                    <p key={x.href} className="mt-1" data-testid="falta-crear">
                      {x.texto}{' '}
                      <Link href={x.href} className="underline font-semibold">{x.enlace}</Link>{' '}
                      y vuelve aquí.
                    </p>
                  ))}
                </div>
              </div>
            </div>
          )}
          {!faltaConfigurar && (horaVacia || horaInvalida) && (
            <div className="px-6 pb-1 shrink-0">
              <div className={cn(avisoCaja, 'bg-destructive/10 border border-destructive/30 text-destructive')}>
                <AlertTriangle size={14} className="shrink-0 mt-0.5 text-destructive" />
                <p>{horaVacia ? 'Elige la hora de inicio y la de fin.' : 'La hora de fin debe ser posterior a la hora de inicio.'}</p>
              </div>
            </div>
          )}
          {/* Conflicto de sala/instructora de UNA clase (I-1): bloquea, porque la base
              de datos la rechazaría igual. */}
          {choqueUnico && (
            <div className="px-6 pb-1 shrink-0">
              <div className={cn(avisoCaja, 'bg-destructive/10 border border-destructive/30 text-destructive')}>
                <AlertTriangle size={14} className="shrink-0 mt-0.5 text-destructive" />
                <div className="space-y-0.5">
                  {choqueUnico.sala.length > 0 && (
                    <p><span className="font-bold">{nombreSala(salaId)}</span> ya está ocupada: {choqueUnico.sala.map(c => `${horaEstudio(c.inicio)}–${horaEstudio(c.fin)}`).join(', ')}</p>
                  )}
                  {choqueUnico.instructor.length > 0 && (
                    <p><span className="font-bold">{nombreInstructora(instructorId)}</span> ya tiene clase: {choqueUnico.instructor.map(c => `${horaEstudio(c.inicio)}–${horaEstudio(c.fin)}`).join(', ')}</p>
                  )}
                  <p>Cambia la hora, la sala o el instructor para poder guardar.</p>
                </div>
              </div>
            </div>
          )}

        </>
      )}

      <div className="px-6 py-5 border-t border-border shrink-0">
        {resumen && !bloqueado && paso === 'detalles' && (
          <p data-testid="resumen-clase" className="mb-3 text-[13px] text-foreground text-pretty">
            <span className="font-semibold">Vas a crear:</span> {resumen}
          </p>
        )}
        {error && paso === 'detalles' && (
          <p role="alert" className="mb-3 text-[13px] text-destructive">
            {error}
          </p>
        )}
        <div className="flex gap-3">
          <button
            type="button"
            onClick={paso === 'detalles' && empezoEligiendo ? () => setPaso('empezar') : onCerrar}
            disabled={guardando}
            className="flex-1 py-3 rounded-2xl text-sm font-bold border border-border text-foreground hover:bg-muted transition-colors disabled:opacity-50"
          >
            {paso === 'detalles' && empezoEligiendo ? 'Atrás' : 'Cancelar'}
          </button>
          {paso === 'detalles' && (
            <button
              type="button"
              onClick={() => void crear()}
              disabled={bloqueado}
              className="flex-[2] py-3 rounded-2xl text-sm font-extrabold bg-foreground text-background transition-opacity hover:opacity-90 disabled:opacity-50 disabled:pointer-events-none"
            >
              {textoBoton}
            </button>
          )}
        </div>
      </div>
    </>
  );
}

const pastillaCls = (activa: boolean) => cn(
  'min-h-9 rounded-full border px-3 text-xs font-semibold transition-colors pointer-fine:min-h-7',
  activa ? 'border-foreground bg-foreground text-background' : 'border-border bg-card text-foreground hover:bg-muted',
);

const enlaceCls = 'shrink-0 text-xs font-semibold text-foreground underline underline-offset-2';

function Pastilla({ activa, onClick, children }: { activa: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" role="radio" aria-checked={activa} onClick={onClick} className={pastillaCls(activa)}>
      {children}
    </button>
  );
}
