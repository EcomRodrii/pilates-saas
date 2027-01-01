'use client';

import { ETIQUETA_INSTRUCTORA_NO_DISPONIBLE, nombreInstructoraDeClase } from '@/lib/equipo/clases-sin-instructora';
import * as Sentry from '@sentry/nextjs';
import { useState, useMemo, useEffect, useRef, useCallback, useSyncExternalStore } from 'react';
import { useAuth } from '@/lib/auth-context';
import { capturarMensaje } from '@/lib/sentry-cliente';
import { useStudio } from '@/lib/studio-context';
import { puedeAbrirEnConfiguracion } from '@/lib/configuracion/destino';
import { supabase } from '@/lib/db/supabase';
import { useAforoEnVivo } from '@/lib/realtime/aforo-en-vivo';
import { useSemaforoServidor } from '@/lib/hooks/use-semaforo-servidor';
import { nombreEnLista, queImparten, paraAsignar } from '@/lib/equipo';
import { DecisionesPendientes } from '@/components/dashboard/decisiones-pendientes';
import { useRol, puedeVer, puedeVerFichaClinica, puedeVerSemaforo, semaforoDesdeServidor, puedeGestionarClientas, puedeMoverDinero, puedeCrearClasesPropias, puedeGestionarCalendario } from '@/lib/permisos';
import { semaforo, alertaPreClase, adaptacionPreClase, resumenSaludClase, RESPUESTAS_ORDEN, RESPUESTA_META, SEMAFORO_META } from '@/lib/ficha-clinica';
import { authHeader } from '@/lib/api-client';
import { cancelarYAvisar } from '@/lib/emails/cancelar-y-avisar';
import type { ReservaEnriquecida, Sesion } from '@/lib/types';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  ChevronRight, RefreshCw, CalendarDays, Clock3, ArrowRight,
  UserCheck, Pencil, Trash2, Copy, Ban, Wrench, PictureInPicture2, TrendingDown,
} from 'lucide-react';
import Link from 'next/link';
import { faltaParaCrearClase } from '@/lib/calendario/falta-para-crear-clase';
import { avisoTrasCancelar } from '@/lib/calendario/aviso-tras-cancelar';
import { cn, cuandoEstudio, fechaLargaEstudio, formatEuro, franjaLocalDe, horaEstudio, capitalizarPrimera, hoyEnEstudio, masDias, TZ_ESTUDIO } from '@/lib/utils';
import { plazaFijaViva, finDeSusPlazas } from '@/lib/student/plaza-fija';
import { horaParedAInstante, fechaLocalDe } from '@/lib/citas/slots';
import { calcularImpactoEdicionSerie, cambiosPorClase, type EdicionDeSerie, type ImpactoEdicionSerie } from '@/lib/series-impacto-edicion';
import { DialogoImpactoEdicion, type CambioVisible } from '@/components/series/dialogo-impacto-edicion';
import { enviarEmailCancelacionClase, avisarCambioClaseServidor, avisarCambioSerieServidor, avisarClaseCancelada, listarAusencias, decidirReservaPendiente, type AusenciaInstructora } from '@/lib/api-client';
import { resultadoDecisionReserva } from '@/lib/reservas-por-aprobar';
import { invalidarEstadoEstudio } from '@/lib/estado-estudio-cliente';
import type { CambioClaseSerie } from '@/lib/avisos-serie';
import { ausenciaEnFecha } from '@/lib/ausencias';
import { detectarConflictos, elegirLibre, hayConflicto, plazasSobrantesTrasAforo } from '@/lib/calendar-logic';
import { decidirReservaNueva } from '@/lib/booking-logic';
import { aforoPorDefectoDeSesion } from '@/lib/aforo-logic';
import { sesionEncajaEnPlaza, claveFranjaDeSesion, type SesionSlot } from '@/lib/plazas-fijas-slot';
import { cuotaParaPlazaFija } from '@/lib/plazas-fijas-reglas';
import { DialogoPlazaFija } from '@/components/plazas-fijas/dialogo-plaza-fija';
import { textoClasesFijasGuardadas } from '@/lib/plazas-fijas-guardadas';
import { marcaReserva, textoTrasQuitar } from '@/lib/plazas-fijas-cancelacion';
import { usePlataformasActivas } from '@/components/configuracion/plataformas-externas';
import { DashboardDrawer } from '@/components/ui/dashboard-drawer';
import { type OpcionesSerie, FormularioNuevaClase, type InicialNuevaClase, type SesionNueva, type SlotConTipo } from '@/components/calendario/formulario-nueva-clase';
import { prepararSerie } from '@/lib/series-renovacion-cliente';
import { omitidasDeLaSerie } from '@/lib/series/preparar-serie';
import { inputCls } from '@/components/calendario/campos-clase';
import { salaHabitualDelTipo } from '@/lib/calendario/sala-habitual';
import { FormularioEditarClase, plazasDeEdicionInvalidas, type DatosEdicionClase } from '@/components/calendario/formulario-editar-clase';
import { finConDuracion } from '@/lib/calendario/nueva-clase';
import { dbListCierres } from '@/lib/supabase-data';
import type { CierreGuardado } from '@/lib/cierres/quitar-cierre';
import type { ResultadoEscritura } from '@/lib/errores';
import { Toast, useToast } from '@/components/ui/toast';
import type { AccionMenu } from '@/components/ui/menu-acciones';

// ── Rediseño del Calendario ──────────────────────────────────────────────────
// Composición nueva sobre lib/calendario-*.ts + components/calendario/*
// (Etapas 0-8). Toda la lógica de negocio de esta pantalla (crear/editar/
// cancelar clase, series, cobertura, bonos, ficha clínica/IA, notificaciones)
// se conserva TAL CUAL — el rediseño cambia la arquitectura visual (estado
// derivado, rejilla día-por-sala, franja de decisiones, panel de 3 pestañas,
// datos por rol, filtros que atenúan, layout sin scroll de página), no las
// reglas de negocio ya probadas.
import { LienzoCalendario } from '@/components/calendario/lienzo-calendario';
import { CabeceraCalendario, type VistaCalendario } from '@/components/calendario/cabecera-calendario';
import { BuscadorCalendario } from '@/components/calendario/buscador-calendario';
import { SelectorFecha } from '@/components/calendario/selector-fecha';
import { ResumenCalendario } from '@/components/calendario/resumen-calendario';
import { TiraDias } from '@/components/calendario/tira-dias';
import { AgendaMovil, BarraClasesMarcadas, CabeceraCalendarioMovil, CifrasCalendario } from '@/components/calendario/calendario-movil';
import { Boton, Pantalla, Vacio } from '@/components/movil/piezas';
import { usePanelMovil } from '@/lib/panel/panel-movil';
import { SemanaFranjas } from '@/components/calendario/semana-franjas';
import { FichaClase, type ModoFicha, type PestanaFicha } from '@/components/calendario/ficha-clase';
import { buttonVariants } from '@/components/ui/button';
import { ReabrirClase } from '@/components/calendario/reabrir-clase';
import { puedeGestionarSede } from '@/lib/permisos-reglas';
import { cifrasDeClase } from '@/lib/calendario/cifras-clase';
import { ClientasDeClase } from '@/components/calendario/clientas-de-clase';
import { AnadirAClase, type MetodoSuelta } from '@/components/calendario/anadir-a-clase';
import { SustitutaDeClase, type DatosSustitutaClase } from '@/components/calendario/sustituta-de-clase';
import { enlaceWhatsApp } from '@/lib/decision/mensajes-socia';
import { coberturaDeClase } from '@/lib/reservar/cobertura';
import { lineaCoberturaMostrador } from '@/lib/calendario/cobertura-mostrador';
import {
  DE_SERIE as TARJETA_DE_SERIE, bonoAgotadoQueCubre, conQueVieneFila, esPrimeraVez, notaFijadaPorSocia, pagoConocido,
  piezasDeTarjeta, saludVisible, tarjetaClaseDe, textoCumpleanos, type Pieza,
} from '@/lib/calendario/tarjeta-clienta';
import { hechosDeAsistencia, tieneHistorialPrevio } from '@/lib/clientas/estado';
import { useInterruptor } from '@/lib/estudio/interruptores-cliente';
import { idReciboDeClaseSuelta } from '@/lib/cobros/recibo-de-cita';
import { exigePlanAlReservar, ultimoDiaSinCoberturaPorBaja } from '@/lib/bono-logic';
import { avisoClaseSueltaAlQuitar, clasesSueltasQueCubreSuCuota, cuotaQueYaTiene, cuotasQueCubren, importeDeClaseSuelta, motivoSinClaseSuelta, planDeClaseSuelta } from '@/lib/reservas/clase-suelta';
import { esError, ventasPorAsignarDePlan } from '@/lib/pos/cliente';
import { cicloYCobroDeAlta } from '@/lib/billing/prorrateo';
import type { CubiertaPor } from '@/lib/reservas/reserva-mostrador';
import { AdaptacionesClase } from '@/components/calendario/adaptaciones-clase';
import { HistorialSesion } from '@/components/calendario/historial-sesion';
import { SpotMap } from '@/components/spots/spot-map';
import type { DatosTarjeta } from '@/components/calendario/tarjeta-clase';
import { marcaDeClase, resumenDeVista, claseEnFiltro, type ClaseParaResumen, type FiltroResumen } from '@/lib/calendario/marca-clase';
import { esNoVinoComprobado, esSinComprobar } from '@/lib/asistencia/sin-comprobar';
import { estadoDeFicha, porQueSinCubrir } from '@/lib/calendario/estado-ficha';
import { contadoresDeReservas } from '@/lib/asistencia/lista-clase';
import { claseDelMostrador, siguienteClase, vecinas } from '@/lib/calendario/mostrador';
import type { ClaseEnFranja } from '@/lib/calendario/franjas';
import { DialogoDecision } from '@/components/calendario/dialogo-decision';
import { minutosDeHora } from '@/lib/calendario/horas-cerradas';
import { quedaPlazaPorOfrecer } from '@/lib/calendario/plaza-por-ofrecer';
import { VistaDiaSalas, type DatoSesion } from '@/components/calendario/vista-dia-salas';
import { CalendarioSinClases } from '@/components/calendario/calendario-sin-clases';
import { ListoParaReservar } from '@/components/onboarding/listo-para-reservar';
import { VistaAgenda, CONSULTA_AGENDA, clasesDeAgenda, type DiaDeAgenda } from '@/components/calendario/vista-agenda';
import { agendaDeDia, agendaDeSemana } from '@/lib/calendario-agenda';
import { useCoincideMedio } from '@/lib/hooks/use-coincide-medio';
import { semanaQueMuestra } from '@/lib/calendario/semana-visible';
import { CONSULTA_ESCRITORIO } from '@/lib/panel/escritorio';
import {
  EVENTO_SALTAR_A_CLASE, abrirVentanaDesde, actualizarVentana, estadoVentana, estadoVentanaServidor,
  suscribirVentana,
} from '@/lib/calendario/ventana-flotante';
import { useAltoHastaElFondo } from '@/lib/hooks/use-alto-hasta-el-fondo';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { anfitrionPortal } from '@/lib/panel-portal';
import { estadoSesion, sesionYaEmpezada, checkinAbierto, aperturaCheckin, MENSAJE_CLASE_YA_EMPEZADA, MENSAJE_CLASE_DADA, MENSAJE_HORA_PASADA, type EstadoSesion } from '@/lib/calendario-estado';
import type { SesionCalendario } from '@/lib/calendario-datos';
import { prepararColumnasSalaDia, prepararColumnasDiaSemana, type SesionColumna, type SesionSemana } from '@/lib/calendario-columnas';
import { type SesionBuscable } from '@/lib/calendario-busqueda';
import { mmA } from '@/lib/calendario-metricas';
import { minutosEnEstudio, diaEnEstudio } from '@/lib/calendario-hora-estudio';
import { nuevoHorarioArrastrado } from '@/lib/calendario-arrastre';
import { puedeAjustarAforoASalaCapacidad, motivoAforoBloqueado } from '@/lib/calendario-acciones';
import { claseAtenuadaPorInstructor, claseAtenuadaPorColumna, instructoraApagada, alternarInstructora, alternarEnConjunto } from '@/lib/calendario-filtros';
import { ColumnaCalendario, type FilaColumna } from '@/components/calendario/columna-calendario';
import { useAltaNueva, useOnboardingNuevo, usePanelNuevo, useShellNuevo } from '@/lib/estudio/panel-nuevo-cliente';
import { ClasesFijasPorAlumna, SelectorHorarioPor, type HorarioPor } from '@/components/calendario/clases-fijas-por-alumna';
import { rangoDia, rangoSemanaDesde, claveRango, type RangoFechas } from '@/lib/calendario-rango';
import { historialSustituciones } from '@/lib/calendario-historial';
import { enPilotoVoz } from '@/lib/piloto-ficha-viva';
import { ModalNotaVoz } from '@/components/socios/modal-nota-voz';
import { ReanimarAlCambiar } from '@/components/ui/reanimar-al-cambiar';
import { DialogoRenovarSerie } from '@/components/series/dialogo-renovar-serie';
import dynamic from 'next/dynamic';
import { repetirMesDisponible } from '@/lib/series/repetir-mes-cliente';
import { plazasLibresDisponible } from '@/lib/calendario/plazas-libres-cliente';
import { nombreMes, textoTrasRepetir, type ResultadoRepetir } from '@/lib/series/repetir-mes';
import { señalarClasesCreadas } from '@/components/calendario/huella-de-creacion';
import { VistaHorario } from '@/components/calendario/vista-horario';
import { ElegirClienta } from '@/components/calendario/elegir-clienta';
import { pedirHorario } from '@/lib/horario-fijo-cliente';
import { semanasEntreClases, textoRepeticion, type CadaCuanto, type HorarioFijo, type TarjetaHorario } from '@/lib/horario-fijo';
import { nombreSerie } from '@/lib/series-renovacion';
import { tiposParaProgramar } from '@/lib/tipos-clase/orden-y-archivo';

// ─── Utility helpers ──────────────────────────────────────────────────────────

// Fecha fija con la que pintan IGUAL servidor y cliente hasta que monta y salta
// a la real (guarda de hidratación). A nivel de módulo, no dentro del
// componente: dentro era un objeto nuevo en cada render, y es el valor inicial
// de cuatro estados.
const FALLBACK = new Date('2026-01-01T12:00:00');
/** Mientras no se han leído los cierres del centro: el mismo array siempre, para no recalcular. */
const SIN_CIERRES: CierreGuardado[] = [];
/** El ajuste «Peticiones desde su app», al que lleva el aviso de la vista Horario. */
const HREF_PETICIONES_PLAZA_FIJA = '/configuracion?tab=reservas#plaza-fija-desde-la-app';

// «Repetir este mes» (P1.7): fuera del chunk del Calendario; solo se carga si
// está encendido para el estudio y alguien lo abre.
const DialogoRepetirMes = dynamic(
  () => import('@/components/calendario/dialogo-repetir-mes').then(m => m.DialogoRepetirMes),
  { ssr: false },
);
// «Tu primera clase» del alta nueva (PR-4) para quien entró al panel sin
// crearla: `?primera=1` o el calendario vacío. Fuera del chunk del Calendario.
const PrimeraClaseEnCalendario = dynamic(
  () => import('@/components/alta-nueva/primera-clase-en-calendario').then(m => m.PrimeraClaseEnCalendario),
  { ssr: false, loading: MientrasLlegaPrimeraClase },
);
/** Se llega aquí desde el alta, que es oscura: el mismo fondo hasta que esté, sin un destello del Calendario en medio. */
function MientrasLlegaPrimeraClase() {
  return useOnboardingNuevo() ? createPortal(<div className="fixed inset-0 z-50 bg-[#0a0a0a]" aria-hidden />, anfitrionPortal()) : null;
}

function addDays(date: Date, n: number) {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
}

// Semana PROGRESIVA, a petición explícita de una propietaria: la ventana
// visible arranca en la fecha que se le pase tal cual (medianoche), sin
// redondear al lunes de esa semana ISO — si hoy es domingo, la ventana es
// domingo→sábado, no el lunes-domingo que ya había pasado. `cambiarSemana`
// (más abajo) ya sumaba/restaba 7 días sobre este valor sin volver a anclar
// a ningún lunes, así que basta con este cambio para que "Hoy", la carga
// inicial y la navegación de semanas queden progresivos sin tocar nada más
// de ese lado. NO confundir con `inicioSemana`/`rangoSemana`
// (lib/calendario-rango.ts): esas siguen ancladas a lunes a propósito,
// porque las usa la vista de Mes para alinear su rejilla 6×7 al calendario
// real — cambiarlas rompería esa vista, que no tiene nada que ver con esto.
function weekStart(date: Date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

// ⚠️ Auditoría 2026-09-23 (RES-6): esto era un `toLocaleTimeString` SIN
// `timeZone`, es decir, la hora del NAVEGADOR — mientras todo lo que hay a su
// alrededor en este fichero (y el resto del panel) usa `horaEstudio`, que
// formatea con `TZ_ESTUDIO`. Con un navegador fuera de Madrid, los avisos de
// conflicto («la sala ya está ocupada: 10:00–11:00») y el registro de actividad
// por reasignación decían una hora distinta de la que pinta la propia tarjeta
// de la clase. Misma familia que R-3: se delega en la única fuente de verdad.
const formatHora = horaEstudio;

function localDate(d: Date | string): string {
  const dt = typeof d === 'string' ? new Date(d) : d;
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

// R-3 (auditoría 22-sep): `new Date('YYYY-MM-DDTHH:MM:00')` se interpreta en la
// zona del NAVEGADOR — una propietaria que crea/edita desde fuera de
// Europe/Madrid desplaza toda la sesión. `fecha`/`hora` ya llegan como cadenas
// sin ambigüedad (del input o de `localDate`, que solo extrae el día — no hay
// bug ahí); lo que había que anclar era la CONVERSIÓN a instante. Mismo
// mecanismo que ya usa serie-horario.ts para editar series.
function toISO(fecha: string, hora: string) {
  return horaParedAInstante(fecha, hora, TZ_ESTUDIO).toISOString();
}

// "Repite como la semana pasada": busca la sesión de la MISMA sala+tipo de
// clase exactamente 7 días después (match por timestamp exacto, no por "día
// de semana + hora" reconstruido a mano — evita el error de reglas de DST).
// Puntual, no en lote: un clic, una semana. Si falla (sin bono/llena/
// duplicada), lo dice la RPC de reservar_plaza vía addReserva — no se
// duplica esa validación aquí.
function buscarSesionSemanaSiguiente(
  sesiones: Sesion[],
  actual: Pick<Sesion, 'inicio' | 'salaId' | 'tipoClaseId'>,
): Sesion | null {
  const objetivo = new Date(actual.inicio).getTime() + 7 * 24 * 60 * 60 * 1000;
  return sesiones.find(s =>
    !s.cancelada &&
    s.salaId === actual.salaId &&
    s.tipoClaseId === actual.tipoClaseId &&
    new Date(s.inicio).getTime() === objetivo,
  ) ?? null;
}

// ─── SesionEnriquecida local type ─────────────────────────────────────────────
// Sigue viva: toda la lógica de formulario/edición/conflictos (existentesSlot,
// detectarConflictos, cobertura...) necesita ver TODO el estudio, no solo lo
// que el rol ve renderizado — igual que antes del rediseño.

interface SesionEnr {
  id: string;
  inicio: string;
  fin: string;
  cancelada: boolean;
  aforoMaximo: number;
  tipoClaseId: string;
  salaId: string;
  instructorId: string;
  notas: string | null;
  precioPuntual: number | null;
  serieId?: string | null;
  incidenciaTexto?: string | null;
  tipoClase: { nombre: string; color: string };
  sala: { nombre: string };
  instructor: { nombre: string };
  confirmadas: number;
  asistidas: number;
  reservadoIds: string[];
}

// ─── FormData ─────────────────────────────────────────────────────────────────

// Lo que edita «Editar clase» (components/calendario/formulario-editar-clase.tsx).
type FormData = DatosEdicionClase;

const BOTON_VENTANA = 'flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground';

/** «jueves 1 oct»: de un instante, en hora del estudio; de un día del calendario (`Date` local), tal cual. */
const FORMATO_DIA_CORTO = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'short', timeZone: TZ_ESTUDIO });
const FORMATO_DIA_CORTO_LOCAL = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'short' });
function diaCorto(fecha: Date | string): string {
  const p = (typeof fecha === 'string' ? FORMATO_DIA_CORTO : FORMATO_DIA_CORTO_LOCAL).formatToParts(new Date(fecha));
  const de = (t: string) => p.find(x => x.type === t)?.value ?? '';
  return `${de('weekday')} ${de('day')} ${de('month').replace('.', '')}`;
}
/** «1 – 7 oct», o «28 sep – 4 oct» si la semana cambia de mes. */
const FORMATO_MES_CORTO = new Intl.DateTimeFormat('es-ES', { month: 'short' });
const FORMATO_MES_LARGO = new Intl.DateTimeFormat('es-ES', { month: 'long' });
function rangoCorto(desde: Date, hasta: Date): string {
  const mes = (d: Date) => FORMATO_MES_CORTO.format(d).replace('.', '');
  return desde.getMonth() === hasta.getMonth()
    ? `${desde.getDate()} – ${hasta.getDate()} ${mes(hasta)}`
    : `${desde.getDate()} ${mes(desde)} – ${hasta.getDate()} ${mes(hasta)}`;
}

// ─── Datos por rango, desde /api/calendario ──────────────────────────────────
// Separado a propósito de `useStudio()`: ese fetch genérico usa el cliente
// admin y no da forma al payload por rol (punto 6). Esto es SOLO lo que se
// RENDERIZA (rejilla, métricas, franja de decisiones, panel) — todo lo que es
// formulario/edición/conflictos sigue usando el contexto de siempre (más
// abajo), que necesita ver el estudio entero para detectar solapes reales.

interface SustitucionVista {
  id: string; sesionId: string; estado: string; motivo: string | null;
  sustitutaFinalId: string | null; creadoEn: string | null; resueltoEn: string | null;
}

interface DatosVista {
  // Lo nuevo de /api/calendario va opcional: un payload antiguo (o un mock) no lo
  // trae, y entonces la clase no está ni sin cubrir ni floja.
  sesiones: (Sesion & { sustitucionAbierta: boolean; motivoBaja: string | null; sustitucionId: string | null }
    & Partial<Pick<SesionCalendario, 'sustitucionEstado' | 'ausencia' | 'instructoraInactiva' | 'floja' | 'apartadas'>>)[];
  reservas: import('@/lib/types').Reserva[];
  sustituciones: SustitucionVista[];
  salas: import('@/lib/types').Sala[];
  instructores: import('@/lib/types').Instructor[];
  horaApertura: string;
  horaCierre: string;
  horarioSemana: { dia: number; abierto: boolean; apertura?: string | null; cierre?: string | null }[];
  /** false = no se pudieron leer las ausencias: ninguna clase se da por cubierta por ello. */
  ausenciasCargadas?: boolean;
  rol: string;
}

// ─── Main Calendar Page ───────────────────────────────────────────────────────

// RES-8: quien está de baja no se enseña en sus clases futuras.
function instructoraVisible<T extends { activo: boolean; nombre: string }>(
  i: T | null, s: { inicio: string; cancelada: boolean }, ahora: Date,
): T | null {
  if (!i || i.activo || s.cancelada || new Date(s.inicio).getTime() <= ahora.getTime()) return i;
  return { ...i, nombre: ETIQUETA_INSTRUCTORA_NO_DISPONIBLE };
}


export default function Calendario() {
  const {
    sesiones, reservas, socios, spots, tiposClase, salas, instructores,
    suscripciones, planesTarifa, studio, plazasFijas, recuperaciones,
    addSesion, updateSesion, deleteSesion, addSesionesSerie, editarSerieDesde, addTipoClase,
    cancelarReservasDeSesiones, cancelarSerieDesde,
    addReserva, cancelarReserva, checkin,
    deshacerCheckin, marcarNoShow, revertirNoShow, liberarSpot, asignarSpot,
    addActividadReciente, marcarCobrado, recibos, resetDatosPilates, dataLoaded, assignPlan,
  } = useStudio();
  const { user } = useAuth();
  // Un solo sistema de toast (antes había dos en paralelo) — con soporte de
  // Deshacer (punto 4), reutilizado por las 6 acciones de la franja.
  // `showToastError`: en rojo y 8 s, para lo que no ha salido (un cobro sin
  // confirmar no puede leerse como un aviso de éxito de 3 s).
  const { message: toastMsg, action: toastAction, variant: toastVariant, show: showToast, showError: showToastError, dismiss: dismissToast } = useToast();

  // Misma traducción de la respuesta que la bandeja de Inicio
  // (`resultadoDecisionReserva`): aprobar puede acabar en lista de espera, y un
  // 409 (ya la resolvió otra persona) también refresca, para que la lista deje
  // de ofrecer los botones. Mientras viaja, Aprobar/Rechazar se apagan; el ref
  // corta el doble toque antes de que React repinte.
  const resolviendoRef = useRef(false);
  const [resolviendoReserva, setResolviendoReserva] = useState<string | null>(null);
  const resolverPendiente = useCallback(async (reservaId: string, aprobar: boolean) => {
    if (resolviendoRef.current) return;
    resolviendoRef.current = true;
    setResolviendoReserva(reservaId);
    try {
      const r = resultadoDecisionReserva(aprobar, await decidirReservaPendiente(reservaId, aprobar));
      (r.quitar && !r.error ? showToast : showToastError)(r.mensaje);
      if (r.quitar) {
        invalidarEstadoEstudio();
        resetDatosPilates();
        void refrescarVista();
      }
    } finally {
      resolviendoRef.current = false;
      setResolviendoReserva(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showToast, resetDatosPilates]);

  const rolActual = useRol();
  const gestionaClientas = puedeGestionarClientas(rolActual);
  // «Tu primera clase» del alta nueva: solo la propietaria, y tras `ALTA_NUEVA`
  // (o en el estudio que nació de ella). `=== true`: mientras se pregunta, nada.
  const altaNueva = useAltaNueva();
  const primeraClaseNueva = altaNueva === true && rolActual === 'PROPIETARIO';
  const mueveDinero = puedeMoverDinero(rolActual);
  // El estudio decide si la instructora crea sus clases (migr 20260914104856).
  const creaClasesPropias = puedeCrearClasesPropias(rolActual, studio?.instructorasCreanClases ?? true);
  const esInstructorTop = rolActual === 'INSTRUCTOR';
  const yoTop = instructores.find(i => i.authUserId === user?.id) ?? null;

  // ── Hydration guard ─────────────────────────────────────────────────────────
  const [mounted, setMounted] = useState(false);

  // ── Vista: Día (por sala) / Semana (7 columnas) / Mes — punto 2 del rediseño ─
  // «Horario» no es un rango de fechas: son las clases que se repiten, por día
  // de la semana (components/calendario/vista-horario.tsx).
  const [vista, setVista] = useState<VistaCalendario>('semana');
  const [semana, setSemana] = useState(() => weekStart(FALLBACK));
  const [diaSeleccionado, setDiaSeleccionado] = useState(() => FALLBACK);

  // `now` vive en estado, no como `new Date()` en el cuerpo del render. Era un
  // objeto nuevo en cada pasada, y está en las dependencias de tres cosas caras
  // (el formulario vacío, el estado por sesión y las tarjetas): recalculaban
  // todas en cada render, incluido uno tan ajeno como abrir un toast.
  // Congelarlo tras montar tampoco vale —es la trampa que ya documenta
  // dashboard/page.tsx— porque la línea roja de "ahora" y los badges EN_CURSO
  // dejarían de moverse en una pestaña que se queda abierta. De ahí el
  // intervalo de un minuto, igual que allí.
  const [now, setNow] = useState(FALLBACK);

  useEffect(() => {
    const today = new Date();
    // ⚠️ El disable va AQUÍ, sobre la llamada, y no encima del `useEffect`: la
    // regla señala la línea del setState, no la del efecto, así que en un
    // efecto multilínea un disable sobre el `useEffect(` no la tapa (pasó en
    // este mismo sitio y se quedó avisando sin que se notara).
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Guarda de hidratación: los tres estados arrancan en FALLBACK (fecha fija) para que servidor y cliente pinten lo mismo, y saltan a la fecha real tras montar. El segundo render es el OBJETIVO; derivarlo en render devolvería `new Date()` en el servidor y rompería la hidratación.
    setMounted(true);
    setSemana(weekStart(today));
    setDiaSeleccionado(today);
    setNow(today);
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);

  // ── Selection ───────────────────────────────────────────────────────────────
  const [sesionId, setSesionId] = useState<string | null>(null);

  // ── Selección múltiple: reasignar varias clases sueltas de una vez ──────────
  // Pedido tras una demo: cambiar la instructora de seis clases sueltas eran
  // seis vueltas de abrir clase → editar → guardar → decidir si avisar. Y esa
  // última decisión, repetida seis veces, es la que acaba en «avisa tú» o en
  // seis correos separados a la misma alumna.
  //
  // No es un modo nuevo del calendario: reutiliza el `onSeleccionar` que ya
  // tenían las dos vistas y solo cambia lo que ese clic significa.
  const [modoSeleccion, setModoSeleccion] = useState(false);
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [reasignarLote, setReasignarLote] = useState<{ instructorId: string; nombre: string } | null>(null);
  const [reasignando, setReasignando] = useState(false);
  // Borrar las marcadas: `null` = diálogo cerrado; el progreso se enseña
  // mientras dura porque cada clase avisa a sus alumnas antes de borrarse.
  const [eliminarLote, setEliminarLote] = useState<{ hechas: number; total: number } | 'confirmar' | null>(null);

  function salirDeSeleccion() {
    setModoSeleccion(false);
    setMarcadas(new Set());
    setReasignarLote(null);
    setEliminarLote(null);
  }

  function alternarMarcada(id: string) {
    setMarcadas(prev => {
      const s = new Set(prev);
      if (s.has(id)) s.delete(id); else s.add(id);
      return s;
    });
  }
  const [pestanaPanel, setPestanaPanel] = useState<PestanaFicha>('clientas');
  // La ficha del modo mostrador se abre sola con la clase de ahora; si alguien
  // la cierra, se queda cerrada hasta que se abra otra clase a mano.
  const [fichaCerradaAMano, setFichaCerradaAMano] = useState(false);
  // La ficha la abrió el mostrador (nadie la eligió): se cierra sola en cuanto se
  // sale del Día de hoy. Sin esto, al pasar a la Semana en un iPad aparecía como
  // un cajón por encima, tapando la semana.
  // En cuanto alguien la toca (pasando lista, apuntando a alguien) pasa a ser
  // como si la hubiera abierto a mano: ni sigue al reloj ni se cierra sola, para
  // no cambiársela —ni perder las marcas— debajo de los dedos.
  const [abiertaSola, setAbiertaSola] = useState(false);
  // Una cifra de la línea de resumen pulsada: sus clases se resaltan.
  const [filtroResumen, setFiltroResumen] = useState<FiltroResumen | null>(null);

  // ── Modals ──────────────────────────────────────────────────────────────────
  const [showForm, setShowForm] = useState<'nueva' | 'editar' | null>(null);
  // Lo que se pinta en el cajón mientras se cierra: sin esto, al cerrar «Nueva
  // clase» se veía el formulario de editar durante la animación de salida.
  const [modoCajon, setModoCajon] = useState<'nueva' | 'editar'>('nueva');
  if (showForm && showForm !== modoCajon) setModoCajon(showForm);
  // «Nueva clase» es su propio componente, con su estado (teclear ya no vuelve a
  // pintar el calendario entero). La página le da el punto de partida —hueco
  // pulsado, duplicar— y una clave nueva en cada apertura, que lo reinicia.
  const [inicialNueva, setInicialNueva] = useState<InicialNuevaClase | null>(null);
  const [claveNueva, setClaveNueva] = useState(0);
  // Cierres del centro, para que el formulario avise (y una clase que se repite
  // se los salte, como `renovar_serie`). Se piden al abrirlo, no con la página.
  const [cierres, setCierres] = useState<CierreGuardado[] | null>(null);
  // «Nueva clase semanal» es el MISMO formulario que «Nueva clase», que arranca
  // repitiéndose (20-dic-2026). La abren «Clase semanal» en «Crear clase»,
  // «Duplicar serie», Horario y `?recurrentes=1`. Antes era otra ventana con sus
  // propias reglas (`ModalClasesRecurrentes`), que mandaba series con fechas que
  // chocaban y la base de datos las rechazaba enteras.
  const [varianteNueva, setVarianteNueva] = useState<'clase' | 'semanal'>('clase');
  const [repeticionNueva, setRepeticionNueva] = useState<{ dias: number[]; hasta: string; cada?: CadaCuanto } | undefined>(undefined);
  // «Crear clase» pregunta primero cómo (una vez o cada semana): era un diálogo
  // aparte («¿Qué quieres crear?», fundador 2-oct). Desde el 20-dic-2026 es el
  // paso «Empezar» del mismo cajón, con el tipo de clase o «desde cero», como
  // Momence. Duplicar va directo a los detalles.
  const [empezarEligiendo, setEmpezarEligiendo] = useState(false);
  // Cuántas clases acaba de crear A MANO quien no tenía ninguna. Su página
  // pública ya tiene algo que enseñar, y ese es el momento de decírselo y de
  // ofrecerle el enlace — antes solo lo veía quien pasaba por la propuesta de
  // horario, y quien montaba su primera clase a mano nunca se enteraba.
  const [primeraClaseCreada, setPrimeraClaseCreada] = useState<number | null>(null);
  // El formulario de «Tu primera clase» del alta nueva (`?primera=1`).
  const [primeraAbierta, setPrimeraAbierta] = useState(false);
  // `?nueva=1` (Accesos rápidos, avisos): pendiente de saber si va con el alta nueva.
  const [nuevaPedida, setNuevaPedida] = useState(false);
  // `?recurrentes=1` (tareas, guía): «Nueva clase semanal» en cuanto hay datos —
  // el formulario toma sus valores de partida (tipo, sala, plazas) al abrirse.
  const [pedidaSemanal, setPedidaSemanal] = useState(false);
  // «Buscar sustituta» del ⋯ en una clase CON instructora: enseña la caja de
  // sustituta en su ficha aunque no esté sin cubrir (su instructora no puede).
  const [sustitutaPara, setSustitutaPara] = useState<string | null>(null);
  const [datosSustituta, setDatosSustituta] = useState<{ sesionId: string; datos: DatosSustitutaClase } | null>(null);
  const [errorSustituta, setErrorSustituta] = useState<string | null>(null);
  const [ocupadoSustituta, setOcupadoSustituta] = useState(false);
  const [recargaSustituta, setRecargaSustituta] = useState(0);
  const [ausencias, setAusencias] = useState<AusenciaInstructora[]>([]);
  useEffect(() => { let vivo = true; listarAusencias().then(r => { if (vivo) setAusencias(r); }); return () => { vivo = false; }; }, []);

  // ── Filters (punto 9: sala reduce columnas, instructora atenúa) ─────────────
  const [filtroInstructor, setFiltroInstructor] = useState('');
  const [filtroSala, setFiltroSala] = useState('todas');
  // Panel nuevo: la columna de la izquierda, como la de Bonsai (b-40), con un
  // ojo por clase y por instructora y «Solo con alumnas apuntadas». Atenúan,
  // como el filtro de instructora. Solo cuentan donde se ve la columna.
  const panelNuevo = usePanelNuevo();
  const shellNuevo = useShellNuevo();
  // Horario «Por clase» o «Por alumna» (Turnos de Bonsai): solo con el panel nuevo.
  const [horarioPor, setHorarioPor] = useState<HorarioPor>('clase');
  const columnaCabe = useCoincideMedio('(min-width: 1360px)');
  const conColumna = panelNuevo && columnaCabe;
  // El teléfono con el diseño nuevo: los mismos filtros, en una hoja.
  const router = useRouter();
  const movil = usePanelMovil() && panelNuevo;
  const conFiltrosDeColumna = conColumna || movil;
  const [tiposApagados, setTiposApagados] = useState<ReadonlySet<string>>(() => new Set());
  const [instructorasApagadas, setInstructorasApagadas] = useState<ReadonlySet<string>>(() => new Set());
  const [soloConApuntadas, setSoloConApuntadas] = useState(false);
  const [busqueda, setBusqueda] = useState('');

  const [guardandoSesion, setGuardandoSesion] = useState(false);
  // No dispara re-render (no hace falta pintar un loading): solo evita que
  // ejecutarPasarLista se re-entre para la misma sesión mientras ya está en curso.
  const pasandoListaRef = useRef<Set<string>>(new Set());
  const [avisoInstructora, setAvisoInstructora] = useState<
    {
      sesionId: string; apuntadas: number; instructora: string;
      datos: { clase: string; cuando: string; sala: string; instructora: string };
      email: { clase: string; fecha: string; hora: string; sala: string; instructora: string; anterior: string };
    } | null
  >(null);
  const [confirmarEspera, setConfirmarEspera] = useState<
    { sesionId: string; socioId: string; nombre: string; posicion: number } | null
  >(null);
  // «Avisar a la alumna» del buscador de «Añadir clienta a la clase». Vive aquí
  // y no dentro del buscador porque el alta puede terminar DESPUÉS de cerrarlo
  // (diálogo de lista de espera, aviso de sin bono): la decisión tiene que
  // llegar hasta `confirmarAddReserva`. Vuelve a marcado cada vez que se abre.
  const [avisarAlumna, setAvisarAlumna] = useState(true);

  // Punto 4: diálogo de confirmación para CUBRIR / OFRECER / AJUSTAR_AFORO.
  const [dialogoAccion, setDialogoAccion] = useState<{ tipo: 'OFRECER' | 'AJUSTAR_AFORO'; sesionId: string } | null>(null);
  // Reporta una incidencia (necesario para que el estado INCIDENCIA sea
  // alcanzable: sin esto, `incidencia_texto` nunca lo pondría nadie).
  const [dialogoIncidencia, setDialogoIncidencia] = useState<{ sesionId: string; texto: string } | null>(null);

  // ── Form ─────────────────────────────────────────────────────────────────────

  // Con un tipo archivado no se programan clases nuevas: el primero por defecto
  // y los selectores de crear salen de aquí.
  const tiposProgramables = useMemo(() => tiposParaProgramar(tiposClase), [tiposClase]);
  // Con el alta nueva, a un estudio sin tipo, sala o instructora no se le abre el
  // formulario de siempre (que lo primero que enseña es «para crear la clase
  // falta una sala, una instructora y un tipo de clase»): se le abre «Tu primera
  // clase», que lo crea todo a la vez (fundador, 21-oct: «le sale un aviso en
  // rojo ya; eso da muy mala impresión de primeras»).
  const primeraEnVezDeNueva = primeraClaseNueva && dataLoaded
    && (tiposProgramables.length === 0 || salas.length === 0 || instructores.length === 0);
  useEffect(() => {
    if (!nuevaPedida || altaNueva === null || !dataLoaded || !studio) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- se decide al saber si va con el alta nueva.
    setNuevaPedida(false);
    if (primeraEnVezDeNueva) setPrimeraAbierta(true);
    else openNueva();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nuevaPedida, altaNueva, dataLoaded, studio, primeraEnVezDeNueva]);
  useEffect(() => {
    if (!pedidaSemanal || !dataLoaded || !studio) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- se abre al llegar los datos.
    setPedidaSemanal(false);
    openSemanal();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedidaSemanal, dataLoaded, studio]);

  const emptyForm = useCallback((): FormData => ({
    tipoClaseId: tiposProgramables[0]?.id ?? '',
    salaId: salas[0]?.id ?? '',
    instructorId: queImparten(instructores)[0]?.id ?? '',
    fecha: diaEnEstudio(now),
    horaInicio: '09:00',
    horaFin: tiposProgramables[0]?.duracionMinutos
      ? `${String(9 + Math.floor(tiposProgramables[0].duracionMinutos / 60)).padStart(2, '0')}:${String(tiposProgramables[0].duracionMinutos % 60).padStart(2, '0')}`
      : '10:00',
    aforoMaximo: aforoPorDefectoDeSesion(tiposProgramables[0]?.aforoPorDefecto, salas[0]?.capacidad),
    notas: '',
  }), [tiposProgramables, salas, instructores, now]);

  const [form, setForm] = useState<FormData>(() => emptyForm());

  const instructoresActivos = useMemo(() => queImparten(instructores), [instructores]);

  const instructoresForm = useMemo(() => paraAsignar(instructores, form.instructorId), [instructores, form.instructorId]);

  // ── Derived data (contexto completo — formularios/conflictos) ───────────────
  const todayStr = diaEnEstudio(now);
  const dias = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(semana, i)), [semana]);
  // Semana progresiva: la columna de una sesión ya NO es su día ISO
  // (lunes=0…domingo=6) — es su offset respecto al primer día de la ventana
  // VISIBLE, que puede ser cualquier weekday. `dias` ya es esa ventana; este
  // mapa evita rehacer aritmética de fechas (con riesgo de DST) en cada sitio
  // que necesita "columna de esta sesión".
  const columnaPorFecha = useMemo(() => new Map(dias.map((d, i) => [localDate(d), i])), [dias]);

  const sesionesEnriquecidas = useMemo<SesionEnr[]>(() => {
    const tiposById = new Map(tiposClase.map(t => [t.id, t]));
    const salasById = new Map(salas.map(x => [x.id, x]));
    const instrById = new Map(instructores.map(i => [i.id, i]));
    const agg = new Map<string, { confirmadas: number; asistidas: number; reservadoIds: string[] }>();
    for (const r of reservas) {
      if (r.estado !== 'CONFIRMADA' && r.estado !== 'ASISTIDA') continue;
      let a = agg.get(r.sesionId);
      if (!a) { a = { confirmadas: 0, asistidas: 0, reservadoIds: [] }; agg.set(r.sesionId, a); }
      a.confirmadas++;
      if (r.estado === 'ASISTIDA') a.asistidas++;
      a.reservadoIds.push(r.socioId);
    }
    return sesiones.map(s => {
      const a = agg.get(s.id);
      return {
        ...s,
        tipoClase: tiposById.get(s.tipoClaseId) ?? { nombre: '?', color: 'var(--muted-foreground)' },
        sala: salasById.get(s.salaId) ?? { nombre: '?' },
        instructor: instrById.get(s.instructorId) ?? { nombre: '?' },
        confirmadas: a?.confirmadas ?? 0,
        asistidas: a?.asistidas ?? 0,
        reservadoIds: a?.reservadoIds ?? [],
      };
    });
  }, [sesiones, reservas, tiposClase, salas, instructores]);

  const sesionActual = sesionesEnriquecidas.find(s => s.id === sesionId) ?? null;

  const reservasActuales = useMemo<ReservaEnriquecida[]>(() =>
    sesionActual
      ? reservas
          .filter(r => r.sesionId === sesionActual.id && r.estado !== 'CANCELADA')
          .map(r => ({
            ...r,
            socio: socios.find(s => s.id === r.socioId) ?? null,
            spot: spots.find(sp => sp.id === r.spotId) ?? null,
          }))
      : [],
    [sesionActual, reservas, socios, spots]
  );

  // Solo para EDITAR: «Nueva clase» calcula lo suyo en su propio componente.
  const editando = showForm === 'editar';
  const horaInvalida = !!(editando && form.horaInicio && form.horaFin && form.horaFin <= form.horaInicio);
  // Un <input type="time"> borrado da '': sin hora no hay clase que guardar (y la
  // conversión a instante lanzaría). Mismo criterio que el formulario de series.
  const horaVacia = !!(editando && (!form.horaInicio || !form.horaFin));

  const faltaConfigurar = useMemo(() => {
    if (!editando) return null;
    // La instructora solo se exige al CREAR. El horario propuesto deja clases
    // «Sin instructora» y, al editar una para cambiarle la sala, el formulario
    // obligaba a elegir instructora antes de dejar guardar (evaluación del
    // 13-sep). Editar guarda el mismo `instructorId` que ya tenía la clase.
    return faltaParaCrearClase({
      tipoClaseId: form.tipoClaseId, salaId: form.salaId, instructorId: form.instructorId,
      hayTipos: tiposClase.length > 0, haySalas: salas.length > 0, hayInstructoras: instructores.length > 0,
      exigeInstructora: false,
    });
  }, [editando, form.tipoClaseId, form.salaId, form.instructorId, tiposClase.length, salas.length, instructores.length]);

  // Con el tipo de clase: «Nueva clase» dice qué clase ocupa el hueco que choca.
  const existentesSlot = useMemo<SlotConTipo[]>(() => sesiones.map(s => ({
    id: s.id, salaId: s.salaId, instructorId: s.instructorId,
    inicio: s.inicio, fin: s.fin, cancelada: s.cancelada, tipoClaseId: s.tipoClaseId,
  })), [sesiones]);

  // ── Buscador rápido (Fase 2): sobre TODO el estudio, no solo `datosVista`,
  // porque estos datos vienen del contexto completo. El filtro de instructora
  // es la red de debajo: desde el retiro de Tentare Core ella no llega aquí.
  const candidatasBusqueda = useMemo<SesionBuscable[]>(() => {
    const tiposById = new Map(tiposClase.map(t => [t.id, t]));
    const salasById = new Map(salas.map(s => [s.id, s]));
    const instrById = new Map(instructores.map(i => [i.id, i]));
    const visibles = esInstructorTop && yoTop ? sesiones.filter(s => s.instructorId === yoTop.id) : sesiones;
    return visibles.map(s => ({
      id: s.id, inicio: s.inicio, cancelada: s.cancelada,
      tipoClaseNombre: tiposById.get(s.tipoClaseId)?.nombre ?? '?',
      salaNombre: salasById.get(s.salaId)?.nombre ?? '?',
      instructorNombre: instrById.get(s.instructorId)?.nombre ?? '?',
    }));
  }, [sesiones, tiposClase, salas, instructores, esInstructorTop, yoTop]);

  function saltarAClase(id: string) {
    const s = sesiones.find(x => x.id === id);
    if (!s) return;
    const inicio = new Date(s.inicio);
    setDiaSeleccionado(inicio);
    // Nunca `weekStart(inicio)` a secas: saltar a una clase de mañana dejaba la
    // semana empezando mañana y hoy se caía de la vista. Ver semana-visible.ts.
    setSemana(prev => semanaQueMuestra(inicio, prev, new Date()));
    setVista('dia');
    setSesionId(id);
    setAbiertaSola(false);
    setFichaCerradaAMano(false);
    setPestanaPanel('clientas');
  }

  // ── Enlace directo a una clase: /calendario?sesion=<id> ─────────────────────
  // Lo usa «Hoy en el estudio» (la home) para llevar a la ficha de la clase en
  // vez de duplicar aquí sus acciones —buscar sustituta, pasar lista, resolver
  // una incidencia—, que ya viven en el panel lateral. Es exactamente lo mismo
  // que hace el buscador rápido: `saltarAClase`, no un camino nuevo.
  //
  // Se lee de window.location y no con useSearchParams para no suspender el
  // árbol (mismo motivo que en el resto de pantallas del panel). Y se espera a
  // que `sesiones` tenga la clase: el contexto tarda en cargar y sin esa espera
  // el salto se perdía en silencio en la primera visita.
  const saltoPendiente = useRef<string | null>(null);
  // `&editar=1` se lee AQUÍ, junto a `sesion`: con las clases ya cargadas, el efecto de abajo limpia la URL en el
  // mismo commit y quien la leyera después no encontraría nada.
  const editarPendiente = useRef(false);
  /** `&cancelar=serie` (esta y las siguientes) o `&cancelar=toda`: abre su confirmación, igual que «⋯». */
  // La intención va atada a LA clase del enlace: nunca vale para otra.
  const cancelarPendiente = useRef<{ sesion: string; alcance: 'serie' | 'toda' } | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    saltoPendiente.current = q.get('sesion');
    editarPendiente.current = q.get('editar') === '1';
    const alcance = q.get('cancelar'), sesion = q.get('sesion');
    cancelarPendiente.current = sesion && (alcance === 'serie' || alcance === 'toda') ? { sesion, alcance } : null;
  }, []);
  useEffect(() => {
    const id = saltoPendiente.current;
    if (!id || !sesiones.some(x => x.id === id)) return;
    saltoPendiente.current = null;
    saltarAClase(id);
    // Se limpia la URL para que recargar o compartir el enlace no reabra el
    // panel sobre una clase que quizá ya no exista.
    window.history.replaceState(null, '', window.location.pathname);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `saltarAClase` se redefine en cada render; añadirla dispararía el efecto en bucle. Lo que decide cuándo saltar es la llegada de `sesiones`.
  }, [sesiones]);

  const conflictosForm = useMemo(() => {
    if (!editando || !form.fecha || !form.horaInicio || !form.horaFin) return null;
    const inicio = toISO(form.fecha, form.horaInicio);
    const fin = toISO(form.fecha, form.horaFin);
    if (new Date(fin).getTime() <= new Date(inicio).getTime()) return null;
    const c = detectarConflictos(
      { salaId: form.salaId, instructorId: form.instructorId, inicio, fin },
      existentesSlot,
      sesionId ?? undefined,
    );
    return hayConflicto(c) ? c : null;
  }, [editando, form.fecha, form.horaInicio, form.horaFin, form.salaId, form.instructorId, existentesSlot, sesionId]);

  // Instructora con ausencia vigente ese día (I-1 no lo cubre: una ausencia no
  // es un solape de horario que la BD rechace, así que antes solo se veía
  // como un sufijo de texto en el desplegable, fácil de no ver). Avisa, no
  // bloquea: puede ser una sustitución deliberada.
  const ausenciaInstructorForm = useMemo(() => {
    if (!editando || !form.fecha || !form.instructorId) return null;
    return ausenciaEnFecha(ausencias, form.instructorId, form.fecha);
  }, [editando, form.fecha, form.instructorId, ausencias]);

  // I-2: al editar, cuántas confirmadas quedarían fuera si se baja el aforo.
  const aforoSobrante = useMemo(() => {
    if (showForm !== 'editar' || !sesionActual) return 0;
    return plazasSobrantesTrasAforo(sesionActual.confirmadas, form.aforoMaximo);
  }, [showForm, sesionActual, form.aforoMaximo]);

  const nombreSala = (id: string | null) => salas.find(s => s.id === id)?.nombre ?? 'sala';
  const nombreInstructor = (id: string | null) => instructores.find(i => i.id === id)?.nombre ?? 'instructor';

  // ── Calendar navigation ──────────────────────────────────────────────────────
  function cambiarSemana(delta: number) {
    setSemana(prev => addDays(prev, delta * 7));
  }
  function irAHoy() {
    const hoy = new Date();
    setSemana(weekStart(hoy));
    setDiaSeleccionado(hoy);
    setFichaCerradaAMano(false);
  }
  function cambiarDia(delta: number) {
    setDiaSeleccionado(prev => addDays(prev, delta));
  }
  // Atajos del marco a sangre: ← y → cambian de semana o de día, y T vuelve a hoy. No actúan con un campo enfocado,
  // un diálogo abierto ni una tecla modificadora (⌘T, ⌘←…): solo la tecla sola, sobre la pantalla.
  const atajosRef = useRef({ vista: 'semana' as string, semana: cambiarSemana, dia: cambiarDia, hoy: irAHoy });
  useEffect(() => { atajosRef.current = { vista, semana: cambiarSemana, dia: cambiarDia, hoy: irAHoy }; });
  useEffect(() => {
    if (!shellNuevo) return;
    const alPulsar = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (document.querySelector('[role="dialog"], [data-slot="dialog-content"]')) return;
      const { vista: v, semana: cs, dia: cd, hoy } = atajosRef.current;
      if (v === 'horario') return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const delta = e.key === 'ArrowLeft' ? -1 : 1;
        if (v === 'semana') cs(delta); else cd(delta);
      } else if (e.key === 't' || e.key === 'T') {
        e.preventDefault();
        hoy();
      }
    };
    window.addEventListener('keydown', alPulsar);
    return () => window.removeEventListener('keydown', alPulsar);
  }, [shellNuevo]);
  // El selector de fecha: lleva a ese día sin cambiar de vista (en Semana, a la
  // semana que lo enseña; ver semana-visible.ts).
  function irAFecha(fecha: string) {
    const dia = new Date(`${fecha}T12:00:00`);
    setDiaSeleccionado(dia);
    setSemana(prev => semanaQueMuestra(dia, prev, new Date()));
  }

  // ── Session actions (creación/edición/cancelación — sin cambios de fondo) ───
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('nueva') === '1') {
      // Se abre cuando se sabe qué toca (más abajo, `nuevaPedida`): con el alta
      // nueva y el estudio sin nada creado, «Tu primera clase», no el formulario
      // de siempre con su «para crear la clase falta…».
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setNuevaPedida(true);
      window.history.replaceState({}, '', '/calendario');
    } else if (params.get('recurrentes') === '1') {
      setPedidaSemanal(true);
      window.history.replaceState({}, '', '/calendario');
    } else if (params.get('primera') === '1') {
      // «Crear mi primera clase» del correo del alta nueva. Si este estudio no la
      // tiene, no se abre nada (lo decide `primeraClaseNueva` al pintar).
      setPrimeraAbierta(true);
      window.history.replaceState({}, '', '/calendario');
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(params.get('fecha') ?? '')) {
      // «Ver ese día en el calendario» del aviso de festivos: el día, en vista Día.
      irAFecha(params.get('fecha') as string);
      setVista('dia');
      window.history.replaceState({}, '', '/calendario');
    }
  }, []);

  // Abre «Nueva clase» con este punto de partida. La clave nueva reinicia el
  // formulario (su estado es suyo), y los cierres se piden la primera vez.
  function abrirNueva(
    inicial: InicialNuevaClase,
    opciones: { variante?: 'clase' | 'semanal'; repeticion?: { dias: number[]; hasta: string; cada?: CadaCuanto }; elegir?: boolean } = {},
  ) {
    setVarianteNueva(opciones.variante ?? 'clase');
    setEmpezarEligiendo(!!opciones.elegir);
    setRepeticionNueva(opciones.repeticion);
    setInicialNueva(inicial);
    setClaveNueva(k => k + 1);
    setShowForm('nueva');
    if (cierres === null && studio?.id) {
      // `null` = no se han podido leer: se vuelve a intentar la próxima vez.
      void dbListCierres(studio.id).then(r => { if (r) setCierres(r); });
    }
  }

  function openNueva(prefillFecha?: string, prefillHoraInicio?: string, prefillSalaId?: string, variante: 'clase' | 'semanal' = 'clase') {
    const base = emptyForm();
    // Hoy en hora del ESTUDIO y con el reloj de este momento: abierta al montar
    // (`?nueva=1`), `now` todavía era la fecha fija de hidratación.
    let fecha = prefillFecha ?? hoyEnEstudio();
    let horaInicio = prefillHoraInicio ?? base.horaInicio;
    // Nadie ha elegido hora y la de fábrica ya pasó: la siguiente en punto (una
    // clase en el pasado no se puede crear), o mañana si el día se acaba.
    if (!prefillHoraInicio && sesionYaEmpezada(toISO(fecha, horaInicio))) {
      const siguiente = Number(horaEstudio(new Date()).slice(0, 2)) + 1;
      if (siguiente <= 21) horaInicio = `${String(siguiente).padStart(2, '0')}:00`;
      else if (!prefillFecha) fecha = masDias(fecha, 1);
    }
    // La duración del tipo, desplazada al hueco donde se hizo clic.
    const horaFin = finConDuracion(horaInicio, tiposClase.find(t => t.id === base.tipoClaseId)?.duracionMinutos || 60) ?? base.horaFin;
    const inicio = toISO(fecha, horaInicio);
    const fin = toISO(fecha, horaFin);
    // La sala donde suele darse ese tipo de clase va primero, si está libre
    // (lo hacía la ventana de la clase semanal; ahora vale para las dos).
    const habitual = salaHabitualDelTipo(existentesSlot, base.tipoClaseId, salas);
    const ordenSalas = [habitual, ...salas.map(s => s.id).filter(id => id !== habitual)].filter(Boolean);
    const salaId = prefillSalaId ?? elegirLibre(ordenSalas, 'salaId', inicio, fin, existentesSlot);
    abrirNueva({
      tipoClaseId: base.tipoClaseId,
      fecha,
      horaInicio,
      horaFin,
      salaId,
      // Una instructora crea SU clase: fijada a sí misma, no se le ofrece
      // elegir (la RLS de la 20260731100000 la rechazaría igual si lo hiciera).
      instructorId: esInstructorTop && yoTop ? yoTop.id : elegirLibre(instructoresActivos.map(i => i.id), 'instructorId', inicio, fin, existentesSlot, ausencias),
      aforoMaximo: aforoPorDefectoDeSesion(
        tiposClase.find(t => t.id === base.tipoClaseId)?.aforoPorDefecto,
        salas.find(s => s.id === salaId)?.capacidad,
        base.aforoMaximo,
      ),
      notas: '',
    }, { variante, elegir: true });
  }

  /** «Clase semanal»: el formulario de siempre, repitiéndose desde hoy. */
  function openSemanal() {
    openNueva(undefined, undefined, undefined, 'semanal');
  }

  function openEdit() {
    if (!sesionActual) return;
    const ini = new Date(sesionActual.inicio);
    const fin = new Date(sesionActual.fin);
    setForm({
      tipoClaseId: sesionActual.tipoClaseId,
      salaId: sesionActual.salaId,
      instructorId: sesionActual.instructorId,
      // R-3: hay que extraer fecha/hora en la MISMA zona (Madrid) con la que
      // `toISO` las recombina al guardar — con `getHours()`/`localDate`
      // (zona del navegador) no cambiar nada en el formulario desplazaba la
      // sesión igual que el bug original, solo que al revés.
      fecha: fechaLocalDe(ini),
      horaInicio: horaEstudio(ini),
      horaFin: horaEstudio(fin),
      aforoMaximo: sesionActual.aforoMaximo,
      notas: sesionActual.notas ?? '',
    });
    setShowForm('editar');
  }

  // `&editar=1` (desde la clase de Manager, en el teléfono): además de ir a la clase, abre su formulario, con «solo
  // esta», «esta y las siguientes» y «toda la serie». Solo lo abre; guardar sigue pidiendo confirmación.
  useEffect(() => {
    if (!editarPendiente.current || !sesionActual || esInstructorTop || sesionYaEmpezada(sesionActual.inicio)) return;
    editarPendiente.current = false;
    openEdit();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `openEdit` se redefine en cada render; manda la llegada de la clase.
  }, [sesionActual?.id]);

  // Duplicar: mismo tipo/sala/instructora/aforo, +7 días (nunca el mismo
  // instante — chocaría consigo misma). Nace como clase suelta: sin notas
  // (son de la instancia de origen, no de la plantilla) y sin precio puntual
  // ni serie (el formulario de nueva clase no lleva esos campos).
  function openDuplicar(origen: SesionEnr) {
    const ini = new Date(origen.inicio);
    const fin = new Date(origen.fin);
    abrirNueva({
      tipoClaseId: origen.tipoClaseId,
      salaId: origen.salaId,
      instructorId: origen.instructorId,
      // R-3: mismo motivo que openEdit — extraer en zona de Madrid, la misma
      // que usa `toISO` al recombinar.
      fecha: fechaLocalDe(addDays(ini, 7)),
      horaInicio: horaEstudio(ini),
      horaFin: horaEstudio(fin),
      aforoMaximo: origen.aforoMaximo,
      notas: '',
    });
  }

  // Duplicar la SERIE completa (no una instancia suelta): deriva
  // día(s)/hora/tipo/sala/instructora del tramo FUTURO de la serie de origen
  // (mismo criterio que editarSerieDesde — una serie puede tener un tramo
  // pasado con otra configuración) y abre el modal de recurrentes ya
  // relleno. La copia es una serie totalmente independiente (mismo criterio
  // que "Duplicar" de una instancia no vincula a la original) — se genera
  // desde cero con addSesionesSerie, sin RPC ni tabla nueva.
  function openDuplicarSerie(origen: SesionEnr) {
    if (!origen.serieId) return;
    const futuras = sesionesEnriquecidas.filter(s => s.serieId === origen.serieId && s.inicio >= origen.inicio);
    if (futuras.length === 0) return;

    const diasSemana = [...new Set(futuras.map(s => franjaLocalDe(s.inicio).dow))];
    const ultimaFecha = futuras.reduce((max, s) => (s.inicio > max ? s.inicio : max), futuras[0].inicio);
    const inicioCopia = addDays(new Date(ultimaFecha), 1);
    const nSemanas = Math.max(1, Math.ceil((new Date(ultimaFecha).getTime() - new Date(origen.inicio).getTime()) / (7 * 24 * 3600_000)) + 1);
    const finCopia = addDays(inicioCopia, nSemanas * 7 - 1);

    const ini = new Date(origen.inicio);
    const fin = new Date(origen.fin);
    // El formulario de nueva clase, ya relleno y repitiéndose: mismas reglas que
    // una serie nueva (salta choques y cierres, y dice cuáles).
    abrirNueva({
      tipoClaseId: origen.tipoClaseId,
      salaId: origen.salaId,
      instructorId: origen.instructorId,
      // R-3: mismo motivo que openEdit — extraer en zona de Madrid.
      fecha: fechaLocalDe(inicioCopia),
      horaInicio: horaEstudio(ini),
      horaFin: horaEstudio(fin),
      aforoMaximo: origen.aforoMaximo,
      notas: '',
    }, { variante: 'semanal', repeticion: { dias: diasSemana, hasta: fechaLocalDe(finCopia), cada: semanasEntreClases(futuras.map(s => s.inicio)) } });
  }

  // Compartido por las altas de clases (sueltas y series): invalida el
  // caché de TODAS las semanas que toque una serie (no solo la primera —
  // una serie de varias semanas dejaba el resto con datos obsoletos si ya
  // se habían visitado antes) y navega a la semana de la primera clase si
  // no es la que se está viendo ahora mismo. Llamar a refrescarVista() aquí
  // mismo pediría el rango ANTERIOR a este cambio de semana (React no
  // re-renderiza síncronamente) — por eso solo se invalida caché y se deja
  // que el efecto de claveVista dispare el fetch correcto tras el
  // setSemana; si no navegamos, el caller es responsable de refrescar la
  // vista actual.
  /**
   * Borra del caché TODA ventana que contenga alguna de estas fechas.
   *
   * Se extrae de `invalidarCacheSerieYNavegarSiHaceFalta` para poder usarla sin
   * navegar: mover una clase tiene que invalidar el día de ORIGEN y el de
   * DESTINO, pero no debe llevarte de viaje a otra semana por haberla
   * arrastrado.
   */
  function invalidarCacheDeFechas(fechas: Date[]) {
    for (const [clave] of cacheVistaRef.current) {
      const [desdeIso, hastaIso] = clave.split('_');
      const desdeMs = new Date(desdeIso).getTime();
      const hastaMs = new Date(hastaIso).getTime();
      const tocaAlgunaFecha = fechas.some(f => f.getTime() >= desdeMs && f.getTime() < hastaMs);
      if (tocaAlgunaFecha) cacheVistaRef.current.delete(clave);
    }
  }

  function invalidarCacheSerieYNavegarSiHaceFalta(fechas: Date[]): { navego: boolean } {
    if (fechas.length === 0) return { navego: false };
    // Semana progresiva: ya no hay una partición fija de 7-en-7 días que
    // garantice que cada fecha caiga en EXACTAMENTE una entrada cacheada —
    // el usuario puede haber visitado ventanas que se solapan (p. ej.
    // [3-9 ago] y luego, tras pulsar Hoy otro día, [5-11 ago]), y una fecha
    // nueva puede caer dentro de varias a la vez. Se borra cualquier
    // entrada cuyo rango [desde,hasta) contenga alguna fecha tocada — el
    // caché nunca tiene más de un puñado de entradas vivas, así que esto no
    // es caro.
    invalidarCacheDeFechas(fechas);
    // "¿la primera fecha cae dentro de la ventana visible?" — antes era
    // "¿su weekStart coincide con `semana`?", que dejó de ser equivalente en
    // cuanto weekStart dejó de redondear a lunes (dos fechas de la MISMA
    // ventana progresiva ya no comparten weekStart salvo que una de ellas
    // sea justo el primer día). Sin este cambio, crear una clase el jueves
    // con la ventana abierta en miércoles (ambos en la misma semana visible)
    // disparaba una navegación innecesaria.
    const primera = fechas[0];
    const dentroDeLaVentana = dias.some(d => localDate(d) === localDate(primera));
    if (!dentroDeLaVentana) setSemana(prev => semanaQueMuestra(primera, prev, new Date()));
    return { navego: !dentroDeLaVentana };
  }

  // Crea lo que «Nueva clase» ha dejado listo: una clase, o una serie con las
  // fechas que no chocan. Escribe primero (`addSesion`/`addSesionesSerie` solo
  // pintan lo que la base de datos aceptó) y solo entonces lo anuncia. Una serie
  // entra en UN insert: o se crean todas o ninguna, nunca media.
  async function crearClases(nuevas: SesionNueva[], saltadas: string[], serie: OpcionesSerie): Promise<ResultadoEscritura> {
    if (nuevas.length === 0) return { ok: false, error: 'No hay ninguna fecha libre que crear.' };
    const eraLaPrimera = sinNingunaClase;
    // Una serie «sin fin» o que no es de cada semana lo es aunque hoy tenga una clase.
    const conPatron = serie.sinFin || serie.cadaSemanas > 1 || serie.semanaDelMes != null;
    const enSerie = nuevas.length > 1 || conPatron || (serie.repite && serie.omitidas.length > 0);
    // La serie se registra antes que sus clases, con su patrón y lo que se salta:
    // si no se puede, no se crea nada distinto de lo pedido.
    const registrar = conPatron || serie.omitidas.length > 0;
    const resSerie = enSerie ? await addSesionesSerie(nuevas, registrar ? async series => {
      for (const { serieId, sesiones: suyas } of series) {
        const fechas = suyas.map(s => diaEnEstudio(s.inicio));
        const r = await prepararSerie({ ...serie, serieId, fechas, omitidas: omitidasDeLaSerie(fechas, serie.omitidas) });
        if (!r.ok) return r;
      }
      return { ok: true };
    } : undefined) : null;
    const res = resSerie ?? await addSesion(nuevas[0]);
    if (!res.ok) {
      // Puede haberse creado: el aviso manda a mirarlo aquí, así que el calendario se vuelve a pedir.
      if (res.sinConfirmar) { invalidarHorario(); cacheVistaRef.current.clear(); void refrescarVista(); }
      return res;
    }

    if (nuevas.length > 1) invalidarHorario();
    const { navego: otraSemana } = invalidarCacheSerieYNavegarSiHaceFalta(nuevas.map(s => new Date(s.inicio)));
    if (!otraSemana) void refrescarVista();
    setDiaSeleccionado(new Date(`${diaEnEstudio(nuevas[0].inicio)}T12:00:00`));

    const cuantas = nuevas.length > 1
      ? `${varianteNueva === 'semanal' ? 'Clase semanal creada' : 'Serie creada'} · ${nuevas.length} clases`
      : 'Clase creada';
    const saltos = saltadas.length === 0 ? ''
      : ` · ${saltadas.length === 1 ? 'se ha saltado el' : 'se han saltado:'} ${saltadas.slice(0, 3).join(', ')}${saltadas.length > 3 ? ` y ${saltadas.length - 3} más` : ''}`;
    const texto = `${cuantas}${saltos}${otraSemana ? ': te llevo a esa semana' : ''}`;
    showToast(texto);
    setShowForm(null);
    if (eraLaPrimera && studio?.slug) setPrimeraClaseCreada(nuevas.length);
    return res;
  }

  function cuantasApuntadas(id: string): number {
    return reservas.filter(r => r.sesionId === id && r.estado === 'CONFIRMADA').length;
  }

  // Plazas fijas ancladas al slot de esta clase (día/hora/sala, mismo criterio
  // que el cron). Por el SLOT y no por las reservas 'res-pf-' de la sesión:
  // si la ocurrencia de esta semana no se materializó (sin aforo, cancelada
  // por la socia, plaza de hace menos de una noche) no habría reserva y el
  // aviso se callaría con plaza. Mover UNA clase no mueve la plaza fija —es
  // una excepción puntual, la plaza sigue anclada a su día/hora— y eso
  // conviene decirlo antes de que la propietaria suelte el bloque.
  function cuantasPlazasFijasEnSlot(sesion: SesionSlot): number {
    return plazasFijas.filter(pf => (pf.estado === 'ACTIVA' || pf.estado === 'PAUSADA') && sesionEncajaEnPlaza(pf, sesion)).length;
  }

  function avisoPlazaFijaNoSeMueve(n: number): string {
    return `${n === 1 ? 'Un cliente tiene clase fija' : `${n} clientes tienen clase fija`} a esta hora. Solo se mueve esta clase: la clase fija sigue anclada a su día y hora de siempre. Para cambiar el horario fijo, edita la serie o la clase fija desde la ficha del cliente.`;
  }

  async function avisarCambioInstructora(aviso: NonNullable<typeof avisoInstructora>) {
    showToast('Avisando…');
    const r = await avisarCambioClaseServidor(aviso.sesionId, {
      clase: aviso.datos.clase, cuando: aviso.datos.cuando, sala: aviso.datos.sala,
      instructora: aviso.datos.instructora, instructorActual: aviso.datos.instructora,
      fecha: aviso.email.fecha, hora: aviso.email.hora, instructorAnterior: aviso.email.anterior,
    });
    if (!r) { showToastError('No se ha podido avisar. Inténtalo otra vez.'); return; }

    const faltan = r.sinEmail > 0 ? ` · ${r.sinEmail} sin email guardado` : '';
    if (r.enviados > 0) {
      showToast(`Avisada${r.enviados !== 1 ? 's' : ''} ${r.enviados} cliente${r.enviados !== 1 ? 's' : ''} por email${faltan}`);
    } else if (r.enApp > 0) {
      showToast(`Aviso puesto en la app${faltan}`);
    } else {
      showToastError('No se ha podido avisar. Inténtalo otra vez.');
    }
  }

  // ── Reasignar en lote ──────────────────────────────────────────────────────
  //
  // ⚠️ Lo que se agrupa es la DECISIÓN de avisar, no los correos. El endpoint
  // resuelve destinatarias por sesión en servidor, así que se le llama una vez
  // por clase movida y quien esté en dos recibe dos avisos — que es correcto:
  // son dos clases suyas cambiando, no un mensaje repetido. Lo que se ahorra es
  // contestar «¿aviso a las apuntadas?» una vez por clase.
  function loteReasignable(instructorId: string) {
    const candidatas = sesionesEnriquecidas.filter(x => marcadas.has(x.id));
    // Ya empezada no se puede editar (misma regla que el botón Editar), y una
    // clase que YA la da esa instructora no es un cambio: contarla inflaría el
    // «vas a mover N clases» con clases que no se mueven.
    const mueven = candidatas.filter(x =>
      !sesionYaEmpezada(x.inicio) && !x.cancelada && x.instructorId !== instructorId);
    const descartadas = candidatas.length - mueven.length;
    // Una alumna apuntada a tres de las clases del lote cuenta UNA vez.
    const alumnas = new Set<string>();
    for (const x of mueven) {
      for (const r of reservas) {
        if (r.sesionId === x.id && r.estado === 'CONFIRMADA' && r.socioId) alumnas.add(r.socioId);
      }
    }
    return { mueven, descartadas, alumnas: alumnas.size };
  }

  async function aplicarReasignacionLote(instructorId: string, avisar: boolean) {
    if (reasignando) return;
    const { mueven } = loteReasignable(instructorId);
    if (mueven.length === 0) { setReasignarLote(null); return; }
    setReasignando(true);
    try {
      const nueva = nombreInstructor(instructorId);
      let hechas = 0;
      const fallos: string[] = [];
      for (const ses of mueven) {
        const anterior = nombreInstructor(ses.instructorId);
        const guardado = await updateSesion(ses.id, { instructorId }, { enBloque: true });
        if (!guardado.ok) { fallos.push(guardado.error); continue; }
        hechas++;
        addActividadReciente(
          'SESION_REASIGNADA',
          `Clase de ${ses.tipoClase.nombre} (${formatHora(ses.inicio)}) reasignada: ${anterior} → ${nueva}`,
        );
        if (!avisar) continue;
        const d = new Date(ses.inicio);
        await avisarCambioClaseServidor(ses.id, {
          clase: ses.tipoClase.nombre, cuando: cuandoEstudio(d),
          sala: salas.find(x => x.id === ses.salaId)?.nombre ?? '',
          instructora: nueva, instructorActual: nueva,
          fecha: fechaLargaEstudio(d), hora: horaEstudio(d), instructorAnterior: anterior,
        });
      }
      // Se cuenta lo que de verdad se guardó, no lo que se intentó: decir
      // «6 clases» cuando dos fallaron es justo la escritura optimista que
      // este repo no se permite en ningún sitio.
      if (fallos.length) {
        showToastError(`${hechas} de ${mueven.length} clases pasadas a ${nueva}. ${fallos.length} no se pudieron cambiar.`);
      } else {
        showToast(`${hechas} clase${hechas === 1 ? '' : 's'} ${hechas === 1 ? 'pasada' : 'pasadas'} a ${nueva}${avisar ? ' · clientes avisados' : ''}`);
      }
      salirDeSeleccion();
      void refrescarVista();
    } finally {
      setReasignando(false);
    }
  }

  // ── Eliminar en lote ───────────────────────────────────────────────────────
  //
  // Cada clase pasa por `deleteSesion`, el MISMO camino que «Eliminar» de una
  // suelta: la marca cancelada, avisa a sus alumnas, les devuelve el bono según
  // la política del estudio y solo entonces borra. Un borrado «en masa» por otra
  // vía se saltaría justo lo que evita que una alumna pierda una sesión sin
  // enterarse. Va de una en una (no en paralelo) porque cada una espera a su
  // aviso, y se cuenta lo que de verdad se borró.
  function loteEliminable() {
    const candidatas = sesionesEnriquecidas.filter(x => marcadas.has(x.id));
    const borran = candidatas.filter(x => !sesionYaEmpezada(x.inicio));
    const descartadas = candidatas.length - borran.length;
    const ids = new Set(borran.map(x => x.id));
    const alumnas = new Set<string>();
    for (const r of reservas) {
      if (ids.has(r.sesionId) && (r.estado === 'CONFIRMADA' || r.estado === 'ASISTIDA') && r.socioId) alumnas.add(r.socioId);
    }
    return { borran, descartadas, alumnas: alumnas.size };
  }

  async function aplicarEliminacionLote() {
    if (typeof eliminarLote === 'object' && eliminarLote !== null) return;
    const { borran } = loteEliminable();
    if (borran.length === 0) { setEliminarLote(null); return; }
    let hechas = 0;
    const fallos: string[] = [];
    // Lo que queda a medias en las que SÍ se borraron (P0.3): sesiones que no
    // volvieron al bono y alumnas sin avisar. Antes el lote decía «N clases
    // eliminadas» y se lo callaba.
    let bonosSinDevolver = 0, sinAvisar = 0;
    setEliminarLote({ hechas: 0, total: borran.length });
    for (const ses of borran) {
      const res = await deleteSesion(ses.id);
      if (res.ok) {
        hechas++;
        if (res.avisoBono) bonosSinDevolver++;
        sinAvisar += res.sinAvisar ?? 0;
      } else fallos.push(res.error);
      setEliminarLote({ hechas: hechas + fallos.length, total: borran.length });
    }
    const pendiente = [
      bonosSinDevolver > 0 ? `En ${bonosSinDevolver === 1 ? '1 clase' : `${bonosSinDevolver} clases`} no hemos podido devolver la sesión al bono de algún cliente: revísalo a mano.` : null,
      sinAvisar > 0 ? `A ${sinAvisar === 1 ? '1 cliente no le ha' : `${sinAvisar} clientes no les ha`} llegado el aviso: escríbeles o llámalas.` : null,
    ].filter(Boolean).join(' ');
    (fallos.length || pendiente ? showToastError : showToast)(fallos.length
      ? `${hechas} de ${borran.length} clases eliminadas. ${fallos.length} no se pudieron borrar: ${fallos[0]}${pendiente ? ` ${pendiente}` : ''}`
      : pendiente
        ? `${pendiente} ${hechas === 1 ? 'La clase sí se ha eliminado.' : `Las ${hechas} clases sí se han eliminado.`}`
        : `${hechas} clase${hechas === 1 ? '' : 's'} eliminada${hechas === 1 ? '' : 's'}`);
    salirDeSeleccion();
    invalidarHorario();
    void refrescarVista();
  }

  async function avisarCambioHorarioSala(
    sesionId: string,
    datos: {
      clase: string; cuando: string; d: Date; sala: string;
      instructora: string; instructorActual: string; instructorAnterior?: string;
    },
    opts: { cambioHora: boolean; cambioSala: boolean },
  ) {
    await avisarCambioClaseServidor(sesionId, {
      clase: datos.clase, cuando: datos.cuando, sala: datos.sala,
      instructora: datos.instructora, instructorActual: datos.instructorActual,
      fecha: fechaLargaEstudio(datos.d), hora: horaEstudio(datos.d), instructorAnterior: datos.instructorAnterior ?? '',
      cambioHora: opts.cambioHora, cambioSala: opts.cambioSala,
    });
  }

  async function editarSesion() {
    if (!sesionId || horaInvalida || horaVacia || guardandoSesion || plazasDeEdicionInvalidas(form.aforoMaximo)) return;
    if (sesionActual && sesionYaEmpezada(sesionActual.inicio)) {
      showToastError(MENSAJE_CLASE_YA_EMPEZADA);
      return;
    }
    setGuardandoSesion(true);
    try {
    const nuevoInicio = toISO(form.fecha, form.horaInicio);
    const mismoInstante = (a: string, b: string) => new Date(a).getTime() === new Date(b).getTime();
    const cambioHora = !!sesionActual && !mismoInstante(sesionActual.inicio, nuevoInicio);
    if (cambioHora && sesionYaEmpezada(nuevoInicio)) { showToastError(MENSAJE_HORA_PASADA); return; }
    const cambioSala = !!sesionActual && sesionActual.salaId !== form.salaId;
    const cambioInstructora = !!sesionActual && sesionActual.instructorId !== form.instructorId;
    const guardado = await updateSesion(sesionId, {
      tipoClaseId: form.tipoClaseId,
      salaId: form.salaId,
      instructorId: form.instructorId,
      inicio: nuevoInicio,
      fin: toISO(form.fecha, form.horaFin),
      aforoMaximo: form.aforoMaximo,
      notas: form.notas || null,
    });
    if (!guardado.ok) { showToastError(guardado.error); return; }
    const apuntadas = cuantasApuntadas(sesionId);

    if (sesionActual && (cambioHora || cambioSala || cambioInstructora)) {
      const d = new Date(nuevoInicio);
      const cuando = cuandoEstudio(d);
      const clase = tiposClase.find(t => t.id === form.tipoClaseId)?.nombre ?? sesionActual.tipoClase.nombre;
      const sala = salas.find(s => s.id === form.salaId)?.nombre ?? '';
      const instructora = cambioInstructora ? (instructores.find(x => x.id === form.instructorId)?.nombre ?? '') : '';
      const datos = { clase, cuando, sala, instructora };

      if (cambioInstructora && !cambioHora && !cambioSala) {
        setAvisoInstructora({
          sesionId, apuntadas, instructora, datos,
          email: {
            clase, sala, instructora,
            fecha: fechaLargaEstudio(d), hora: horaEstudio(d),
            anterior: nombreInstructor(sesionActual.instructorId),
          },
        });
      } else {
        void avisarCambioHorarioSala(
          sesionId,
          {
            clase, cuando, d, sala,
            instructora,
            instructorActual: instructores.find(x => x.id === form.instructorId)?.nombre ?? nombreInstructor(sesionActual.instructorId),
            instructorAnterior: cambioInstructora ? nombreInstructor(sesionActual.instructorId) : undefined,
          },
          { cambioHora, cambioSala },
        );
      }
    }
    setShowForm(null);
    showToast('Clase actualizada');
    void refrescarVista();
    } finally {
      setGuardandoSesion(false);
    }
  }


  // Las clases que tocaría «Guardar esta y las siguientes»: la clase abierta y las
  // siguientes de su serie. Una sola definición para la vista previa, el recuento
  // del toast y los avisos.
  function tramoDeLaSerie(desdeId: string | null = sesionId) {
    const base = sesionesEnriquecidas.find(x => x.id === desdeId);
    if (!base?.serieId) return [];
    return sesionesEnriquecidas.filter(s => s.serieId === base.serieId && s.inicio >= base.inicio);
  }

  function edicionDelFormulario(): EdicionDeSerie {
    return {
      tipoClaseId: form.tipoClaseId, salaId: form.salaId, instructorId: form.instructorId,
      aforoMaximo: form.aforoMaximo, horaInicio: form.horaInicio, horaFin: form.horaFin,
      notas: form.notas || null,
    };
  }

  // «Guardar esta y las siguientes» ya no guarda al pulsarlo: primero enseña qué va
  // a pasar (a cuántas alumnas se avisa, plazas fijas, lista de espera…) y guarda
  // al confirmar. Los datos son los mismos que ya tiene el panel en pantalla.
  const [impactoSerie, setImpactoSerie] = useState<{ desdeId: string; ids: string[]; impacto: ImpactoEdicionSerie; cambios: CambioVisible[]; desdeTexto: string } | null>(null);
  // Editar «esta y las siguientes» pone la hora nueva también a esta: si es la
  // de hoy y esa hora ya pasó, quedaría en el pasado con sus reservas (y el cron
  // de plantones las daría por no venidas). Las siguientes son de otras semanas.
  function serieAlPasado(desdeId: string | null = sesionId): boolean {
    const base = sesionesEnriquecidas.find(x => x.id === desdeId);
    if (!base || sesionYaEmpezada(base.inicio)) return false;
    return sesionYaEmpezada(toISO(diaEnEstudio(base.inicio), form.horaInicio));
  }

  // «Toda la serie» = desde la primera que aún no ha empezado: lo ya dado es
  // historia y no se reescribe.
  function pedirConfirmacionSerie(desdeId: string | null = sesionId) {
    if (!sesionId || horaInvalida || horaVacia || guardandoSesion || plazasDeEdicionInvalidas(form.aforoMaximo)) return;
    const base = sesionesEnriquecidas.find(x => x.id === sesionId);
    if (!base || !desdeId) return;
    if (serieAlPasado(desdeId)) { showToastError(MENSAJE_HORA_PASADA); return; }
    const edicion = edicionDelFormulario();
    const impacto = calcularImpactoEdicionSerie({
      tramo: tramoDeLaSerie(desdeId), edicion, reservas, plazasFijas, recuperaciones,
    });
    const cambios: CambioVisible[] = [];
    if (impacto.cambian.hora > 0) cambios.push({ etiqueta: 'Hora', desde: `${horaEstudio(new Date(base.inicio))}–${horaEstudio(new Date(base.fin))}`, a: `${form.horaInicio}–${form.horaFin}` });
    if (impacto.cambian.sala > 0) cambios.push({ etiqueta: 'Sala', desde: nombreSala(base.salaId), a: nombreSala(form.salaId) });
    if (impacto.cambian.instructora > 0) cambios.push({ etiqueta: 'Instructor', desde: nombreInstructor(base.instructorId), a: nombreInstructor(form.instructorId) });
    if (impacto.cambian.tipo > 0) cambios.push({ etiqueta: 'Tipo de clase', desde: base.tipoClase.nombre, a: tiposClase.find(t => t.id === form.tipoClaseId)?.nombre ?? '' });
    if (impacto.cambian.aforo > 0) cambios.push({ etiqueta: 'Aforo', desde: String(base.aforoMaximo), a: String(form.aforoMaximo) });
    if (impacto.cambian.notas > 0) cambios.push({ etiqueta: 'Notas', desde: '', a: form.notas ? 'se actualizan' : 'se quitan' });
    setImpactoSerie({
      desdeId, ids: tramoDeLaSerie(desdeId).map(s => s.id), impacto, cambios,
      desdeTexto: fechaLargaEstudio(new Date(impacto.primeraISO ?? base.inicio)),
    });
  }

  async function editarSerie(desdeId: string, confirmadas: string[]) {
    if (!sesionId || horaInvalida || horaVacia || guardandoSesion || plazasDeEdicionInvalidas(form.aforoMaximo)) return;
    // Otra vez al confirmar: entre pedir la confirmación y darle pueden pasar minutos.
    if (serieAlPasado(desdeId)) { showToastError(MENSAJE_HORA_PASADA); return; }
    setGuardandoSesion(true);
    try {
    // Se calcula ANTES de guardar: es lo que había, no lo que queda.
    const tramo = tramoDeLaSerie(desdeId);
    const n = tramo.length;
    const evaluadas = cambiosPorClase(tramo, edicionDelFormulario());
    const guardado = await editarSerieDesde(desdeId, {
      tipoClaseId: form.tipoClaseId,
      salaId: form.salaId,
      instructorId: form.instructorId,
      aforoMaximo: form.aforoMaximo,
      notas: form.notas || null,
      horaInicio: form.horaInicio,
      horaFin: form.horaFin,
    }, confirmadas);
    if (!guardado.ok) { showToastError(guardado.error); void refrescarVista(); return; }
    invalidarHorario();
    if (guardado.count != null && guardado.count !== n) {
      Sentry.captureMessage('[calendario] editar_serie_desde: filas afectadas no coinciden con las esperadas', {
        level: 'warning', tags: { area: 'calendario', tipo: 'conflicto_edicion' },
        extra: { sesionId, esperadas: n, afectadas: guardado.count },
      });
      showToastError(`Serie actualizada · ${guardado.count} de ${n} clases (la serie cambió mientras la editabas: revisa el calendario)`);
      setShowForm(null);
      void refrescarVista();
      return;
    }
    const base = sesionesEnriquecidas.find(x => x.id === sesionId);
    if (base?.serieId) {
      const clase = tiposClase.find(t => t.id === form.tipoClaseId)?.nombre ?? base.tipoClase.nombre;
      const salaNombre = salas.find(s => s.id === form.salaId)?.nombre ?? '';
      const nuevaInstructora = nombreInstructor(form.instructorId);
      // Se juntan TODAS las clases que cambian y se avisa una sola vez: antes
      // el bucle llamaba al aviso clase a clase y una alumna con plaza en toda
      // la serie recibía un correo por clase (evaluación del 13-sep). El
      // servidor decide a quién avisar en qué clase (lib/avisos-serie.ts).
      const cambios: CambioClaseSerie[] = [];
      for (const c of evaluadas) {
        // La MISMA función que la vista previa (lib/series-impacto-edicion.ts):
        // compara instantes, no texto (ver el porqué allí), y el cambio de
        // INSTRUCTORA cuenta —antes no estaba y una serie de 12 clases pasada a
        // otra profesora no avisaba a nadie—. La comparación es POR SESIÓN y no
        // contra `base`: dentro de una serie puede haber clases con instructoras
        // distintas (una sustitución puntual), y esas también cambian.
        if (!c.avisa) continue;
        const s = c.sesion;
        // R-3: la fecha local del estudio con la hora nueva (no la del navegador).
        const d = new Date(c.nuevoInicio);
        // Mismos datos que el aviso COMPLETO de una clase suelta, no los de
        // `avisarClaseModificada`: ese no lleva instructora, así que el correo
        // habría dicho que algo cambió sin decir qué.
        cambios.push({
          sesionId: s.id, inicio: c.nuevoInicio,
          clase, cuando: cuandoEstudio(d), sala: salaNombre,
          instructora: c.instructora ? nuevaInstructora : '',
          instructorActual: nuevaInstructora,
          instructorAnterior: c.instructora ? nombreInstructor(s.instructorId) : undefined,
          fecha: fechaLargaEstudio(d), hora: horaEstudio(d),
          cambioHora: c.hora, cambioSala: c.sala,
        });
      }
      if (cambios.length > 0) void avisarCambioSerieServidor(cambios);
    }
    setShowForm(null);
    showToast(`Serie actualizada · ${n} clases`);
    void refrescarVista();
    } finally {
      setGuardandoSesion(false);
    }
  }

  // P1-3 (auditoría de producto): "Cancelar"/"Eliminar" clase ejecutaban
  // directo — el número de alumnas afectadas solo aparecía en el toast
  // POSTERIOR. Combinado con P0-1 (ya cerrado: "Eliminar" ahora sí devuelve
  // el bono), un clic accidental en la papelera de una clase llena tenía
  // impacto real y solo se descubría después. Confirmación previa con el
  // conteo, mismo componente que ya usa el resto del panel.
  const [confirmCancelar, setConfirmCancelar] = useState(false);
  const [confirmEliminar, setConfirmEliminar] = useState(false);
  // Desde qué clase se cancela la serie (la abierta, o la primera por dar).
  const [cancelarSerieDesdeId, setCancelarSerieDesdeId] = useState<string | null>(null);
  // «Renovar serie»: se guarda la serie y su nombre al abrir, porque el panel
  // de la clase puede cerrarse (o cambiar de clase) con el diálogo abierto.
  const [renovarSerieDe, setRenovarSerieDe] = useState<{ serieId: string; nombre: string } | null>(null);
  const apuntadasSesionActual = reservasActuales.filter(r => r.estado === 'CONFIRMADA' || r.estado === 'ASISTIDA').length;

  // Lo que se llevaría por delante "Cancelar serie": exactamente el mismo
  // tramo que cancela `cancelarSerieDesde` (esta clase y las siguientes de su
  // serie, sin contar las ya canceladas). Se calcula aquí para poder decirlo
  // ANTES en la confirmación, igual que "Cancelar"/"Eliminar" de una suelta.
  const restantesDesde = (desde: string) => (sesionActual?.serieId
    ? sesionesEnriquecidas.filter(s => s.serieId === sesionActual.serieId && s.inicio >= desde && !s.cancelada && !sesionYaEmpezada(s.inicio))
    : []);
  const sesionesSerieRestantes = sesionActual ? restantesDesde(sesionActual.inicio) : [];
  const todaLaSerie = restantesDesde('').sort((a, b) => a.inicio.localeCompare(b.inicio));
  const primeraPorDarId = todaLaSerie[0]?.id ?? null;
  const iniciosDeLaSerie = sesionActual?.serieId
    ? sesionesEnriquecidas.filter(s => s.serieId === sesionActual.serieId).map(s => s.inicio)
    : [];
  const origenCancelacion = sesionesEnriquecidas.find(s => s.id === cancelarSerieDesdeId);
  const aCancelarDeSerie = origenCancelacion ? restantesDesde(origenCancelacion.inicio) : [];
  const idsACancelar = new Set(aCancelarDeSerie.map(s => s.id));
  const reservasACancelar = reservas.filter(
    r => idsACancelar.has(r.sesionId) && (r.estado === 'CONFIRMADA' || r.estado === 'ASISTIDA'),
  );
  const apuntadasACancelar = reservasACancelar.length;

  // Desde la clase de Manager: solo abre la confirmación de siempre; no cancela nada sin que se confirme.
  useEffect(() => {
    const p = cancelarPendiente.current;
    if (!p) return;
    // Se ha elegido otra clase (la que el mostrador abre sola no cuenta): la intención se pierde.
    if (sesionId && sesionId !== p.sesion && !abiertaSola) { cancelarPendiente.current = null; return; }
    if (!dataLoaded) return;
    // La clase del enlace no ha llegado: se descarta, no se guarda para la siguiente.
    if (!sesiones.some(x => x.id === p.sesion)) { cancelarPendiente.current = null; return; }
    if (sesionActual?.id !== p.sesion) return;
    cancelarPendiente.current = null;
    if (!sesionActual.serieId || esInstructorTop) return;
    // Sin clases por dar en lo pedido no hay nada que preguntar: queda la ficha abierta, con su menú.
    const desde = p.alcance === 'toda' ? primeraPorDarId : sesionesSerieRestantes.length > 0 ? sesionActual.id : null;
    if (desde) setCancelarSerieDesdeId(desde);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- manda la llegada de la clase; el resto se calcula con ella.
  }, [sesionId, sesionActual?.id, dataLoaded, sesiones]);

  async function cancelarSesion() {
    if (!sesionId) return;
    const aCancelar = sesionesEnriquecidas.find(s => s.id === sesionId);
    if (aCancelar && sesionYaEmpezada(aCancelar.inicio)) { showToastError(MENSAJE_CLASE_DADA); return; }
    const guardado = await updateSesion(sesionId, { cancelada: true });
    if (!guardado.ok) { showToastError(guardado.error); return; }
    const sesion = sesionesEnriquecidas.find(s => s.id === sesionId);
    const apuntadas = sesion
      ? reservas.filter(r => r.sesionId === sesionId && (r.estado === 'CONFIRMADA' || r.estado === 'ASISTIDA'))
      : [];
    // Se espera el aviso in-app ANTES de cancelar las reservas: resuelve destinatarios en servidor
    // filtrando por estado = 'CONFIRMADA'. Devuelve además los comprobantes de plaza del correo.
    const { comprobantes } = await avisarClaseCancelada(sesionId);
    // La clase no va a ocurrir: sus reservas activas dejan de estarlo. Sin esto quedaban CONFIRMADA
    // apuntando a una sesión cancelada — la socia veía en su portal una plaza "confirmada" para una
    // clase que nunca iba a pasar, y esa reserva fantasma le seguía comiendo el tope de reservas
    // simultáneas del plan. (El cupo SEMANAL se cuenta en SQL dentro de reservar_plaza, que también
    // excluye las clases canceladas.) Se ESPERA y se cuenta el resultado, igual que cada correo: el
    // toast no puede dar por hecho ni una cosa ni la otra. Cancelar no espera a los correos.
    const { cancelacion: resReservas, avisadas, sinAvisar } = await cancelarYAvisar(apuntadas, {
      comprobante: r => comprobantes[r.socioId],
      enviar: async (r, comprobante) => {
        const socia = socios.find(s => s.id === r.socioId);
        if (!socia?.email) return null;
        // Los datos de la clase los pone el servidor, que ya la ve cancelada.
        return enviarEmailCancelacionClase({ to: socia.email, toName: socia.nombre, sesionId, comprobante });
      },
      cancelar: () => cancelarReservasDeSesiones([sesionId], 'cancelarSesion'),
    });
    setSesionId(null);
    // F-32: si alguna socia no recuperó su sesión de bono, el toast base
    // ("clientas avisadas") ya no puede quedarse tan tranquilo — se añade el
    // mismo aviso que ya usa cancelarReserva (una sola reserva).
    // Lo que quede por arreglar (bono sin devolver, alumnas sin avisar) va
    // primero y en rojo: ver lib/calendario/aviso-tras-cancelar.ts.
    const aviso = avisoTrasCancelar({
      hecho: 'Clase cancelada', confirmacion: 'La clase sí está cancelada',
      reservasCanceladas: resReservas.ok, avisadas, sinAvisar, avisoBono: resReservas.ok ? resReservas.avisoBono : null,
    });
    (aviso.error ? showToastError : showToast)(aviso.texto);
    void refrescarVista();
  }

  // Cancelar la serie entera desde esta clase. `cancelarSerieDesde` ya existía
  // en studio-context (batch atómico + aviso a las socias + cancelación de sus
  // reservas con devolución de bono según la política del estudio) pero no
  // tenía botón: editar serie sí, cancelar serie no, y la única salida era
  // cancelar clase por clase.
  async function cancelarSerie() {
    const desdeId = cancelarSerieDesdeId;
    if (!desdeId) return;
    // El conteo se captura ANTES de escribir: al cerrar el panel el tramo
    // deja de calcularse y el toast se quedaría sin cifra.
    const n = aCancelarDeSerie.length;
    const res = await cancelarSerieDesde(desdeId, { sesiones: [...idsACancelar], reservas: reservasACancelar.map(r => r.id) });
    setSesionId(null);
    if (!res.ok) { showToastError(res.error); void refrescarVista(); return; }
    invalidarHorario();
    // El toast cuenta lo que de verdad salió. Antes decía «clientas avisadas»
    // siempre: `cancelarSerieDesde` disparaba los emails sin esperar
    // el resultado, exactamente el fallo que ya se cerró en `cancelarSesion`
    // (clase suelta) y que su gemelo de serie se había quedado sin heredar.
    const avisadas = res.avisadas ?? 0, sinAvisar = res.sinAvisar ?? 0;
    const aviso = avisoTrasCancelar({
      hecho: `Serie cancelada · ${n} clase${n !== 1 ? 's' : ''}`,
      confirmacion: `La serie sí está cancelada (${n} clase${n !== 1 ? 's' : ''})`,
      avisadas, sinAvisar, enApp: res.enApp, avisoBono: res.avisoBono,
    });
    (aviso.error ? showToastError : showToast)(aviso.texto);
    void refrescarVista();
  }

  async function eliminarSesion() {
    if (!sesionId) return;
    // Espera a que deleteSesion() termine de verdad (incluye avisar a las
    // socias antes de borrar, y el DELETE real) antes de cerrar el panel y
    // anunciar éxito — antes esto no se esperaba, y con el aviso tardando
    // varios segundos la clase seguía visible en el calendario aunque el
    // toast ya dijera "eliminada".
    const res = await deleteSesion(sesionId);
    if (!res.ok) { showToastError(res.error); return; }
    setSesionId(null);
    // F-9 (auditoría 22ª pasada): mismo trato que "Cancelar" — si alguna socia
    // no recuperó su sesión de bono, el toast no puede decir solo "eliminada".
    // Igual que "Cancelar": eliminar también avisa por email e in-app, así que
    // el toast tiene que poder decir que ese aviso no salió.
    const aviso = avisoTrasCancelar({
      hecho: 'Clase eliminada', confirmacion: 'La clase sí se ha eliminado',
      avisadas: res.avisadas ?? 0, sinAvisar: res.sinAvisar ?? 0, enApp: res.enApp, avisoBono: res.avisoBono,
    });
    (aviso.error ? showToastError : showToast)(aviso.texto);
    void refrescarVista();
  }

  function anadirOPreguntarEspera(sesionId: string, socioId: string) {
    const sesion = sesionesEnriquecidas.find(s => s.id === sesionId);
    // Sin las plazas apartadas para ClassPass: el servidor tampoco las da, así
    // que se pregunta por la lista de espera antes, como con la clase llena.
    const apartadas = datosVista?.sesiones.find(s => s.id === sesionId)?.apartadas?.plazas ?? 0;
    const aforoParaTentare = sesion?.aforoMaximo != null ? Math.max(0, sesion.aforoMaximo - apartadas) : sesion?.aforoMaximo;
    const { estado, posicionEspera } = decidirReservaNueva(aforoParaTentare, sesionId, reservas);
    if (estado === 'LISTA_ESPERA') {
      const socio = socios.find(s => s.id === socioId);
      setConfirmarEspera({
        sesionId, socioId,
        nombre: socio ? `${socio.nombre} ${socio.apellidos}`.trim() : 'Este cliente',
        posicion: posicionEspera ?? 1,
      });
      return;
    }
    void confirmarAddReserva(sesionId, socioId);
  }

  // `prefijo`: lo que ya ha pasado antes de reservar (p. ej. «Cuota … asignada»), para que el aviso lo cuente todo.
  async function confirmarAddReserva(sesionId: string, socioId: string, prefijo = ''): Promise<boolean> {
    const socio = socios.find(s => s.id === socioId);
    const nombre = socio ? socio.nombre : 'El cliente';
    // Walk-in (pilar 6): si la clase ya ha empezado, quien se añade desde aquí
    // está delante en ese momento — se marca asistencia en el mismo paso en vez
    // de exigir un segundo clic en "Check-in" sobre la fila recién creada.
    const sesion = sesionesEnriquecidas.find(s => s.id === sesionId);
    const esWalkIn = !!sesion && new Date(sesion.inicio) <= now;
    // Se espera el resultado AUTORITATIVO de addReserva (la RPC del servidor),
    // no la estimación del cliente: antes se tostaba "añadida" incondicionalmente
    // aunque el servidor rechazara la reserva (clase ya empezada, tope semanal,
    // sin bono que cubra el tipo de clase) y la plaza nunca llegara a existir.
    const res = await addReserva(sesionId, socioId, undefined, { checkInInmediato: esWalkIn, avisar: avisarAlumna });
    if (!res.ok) {
      showToastError(prefijo ? `${prefijo}, pero no se ha podido añadir a la clase: ${res.error}` : res.error);
      return false;
    }
    // Si recepción decidió no avisarla, el toast lo recuerda: es la única
    // pista de que la alumna no sabe nada de esta reserva.
    const sinAviso = avisarAlumna ? '' : ' · sin avisarla';
    showToast((prefijo ? `${prefijo} · ` : '') + (res.estado === 'LISTA_ESPERA'
      ? `Clase llena: ${nombre} va a lista de espera`
      : esWalkIn
      ? `${nombre} añadida y registrada como asistencia`
      : `${nombre} añadida a la clase`) + sinAviso);
    void refrescarVista();
    return true;
  }

  // La clase suelta es la tarifa PUNTUAL de una sesión que gasta la reserva
  // (lib/reservas/clase-suelta.ts): la MISMA regla que usa el servidor para
  // vender, así que el botón nunca promete un precio que el servidor no cobra.
  // `null`: desde aquí no se puede vender una clase suelta para esta clase.
  const precioSueltaDe = (sesionId: string): number | null => {
    const sesion = sesionesEnriquecidas.find(s => s.id === sesionId);
    return importeDeClaseSuelta(sesion?.precioPuntual ?? null, planDeClaseSuelta(planesTarifa, sesion?.tipoClaseId ?? null));
  };
  // Por qué no se puede cobrar: que lo diga con lo que hay que hacer.
  const sinPrecioSueltaDe = (sesionId: string): { texto: string; aPaquetes: boolean } => {
    const sesion = sesionesEnriquecidas.find(s => s.id === sesionId);
    return motivoSinClaseSuelta(planesTarifa, sesion?.tipoClaseId ?? null, sesion?.precioPuntual);
  };
  // El recibo de la clase suelta de una reserva (`rec-suelta-<reserva>`), si lo tiene.
  const reciboDeSuelta = (reservaId: string) => {
    const id = idReciboDeClaseSuelta(reservaId);
    return id ? recibos.find(r => r.id === id) : undefined;
  };

  // La pantalla decide cobrar con la cartera que tiene en memoria, y puede ser
  // vieja (un bono renovado desde la app o vendido en otro dispositivo). El
  // servidor la lee al reservar y, si ya traía con qué venir, entra con eso: ni
  // se cobra ni se deja recibo.
  const textoYaCubierta = (nombre: string, c: CubiertaPor) => !c.suelta
    ? `${nombre} entra con su ${c.plan}, que ya cubría esta clase: no se le ha cobrado nada`
    : c.suelta.debe == null
      ? `${nombre} entra con la clase suelta que recuperó: no se le cobra otra. Mira en «Quién me debe» si aún debe aquella`
      : c.suelta.debe > 0
        ? `${nombre} entra con la clase suelta que recuperó: no se le cobra otra. Sigue debiendo ${formatEuro(c.suelta.debe)} de aquella, en «Quién me debe»`
        : `${nombre} entra con la clase suelta que recuperó: no se le cobra otra`;
  // Lo que se le dice a recepción si no ha quedado apuntada: si se llegó a
  // vender y no se pudo deshacer, o si ni siquiera se sabe, «no se le ha
  // cobrado nada» no sería verdad del todo.
  const textoSinApuntar = (r: { error: string; queda?: 'recibo' | 'revisar'; sinRespuesta?: boolean }, nombre: string) =>
    r.sinRespuesta ? `No se ha podido confirmar si ${nombre} ha quedado apuntada: mira la clase antes de cobrarle.`
      : r.queda === 'revisar' ? `${r.error} Su clase suelta no se ha podido deshacer: mira la clase y su ficha antes de cobrarle o de borrar nada.`
      : r.queda === 'recibo' ? `${r.error} Ha quedado un recibo pendiente de esta clase suelta que sobra: elimínalo en «Quién me debe».`
      : `${r.error} No se le ha cobrado nada.`;

  // «Cobrar y añadirla» (maqueta aprobada, 1-oct-2026): la clase suelta se
  // cobra en el mostrador de verdad —efectivo, tarjeta o Bizum—.
  //
  // Orden: PRIMERO la plaza y DESPUÉS el cobro. Al reservar, el servidor le
  // vende la clase suelta (la PUNTUAL de una sesión, con su recibo PENDIENTE) y
  // la reserva la gasta bajo su candado; si la plaza no sale, la anula. Así le
  // vale la política de cancelación del estudio, como a un bono (decisión del
  // fundador, 2-oct-2026). Después se cobra ese recibo por el servidor
  // (`marcarCobrado` → `POST /api/cobros/marcar-cobrado`, con el método): un
  // recibo no nace cobrado desde el navegador.
  async function cobrarSueltaYAnadir(sesionId: string, socioId: string, metodo: MetodoSuelta): Promise<boolean> {
    const precio = precioSueltaDe(sesionId);
    if (precio == null || precio <= 0) return false;
    const sesion = sesionesEnriquecidas.find(s => s.id === sesionId);
    const nombre = socios.find(s => s.id === socioId)?.nombre ?? 'El cliente';
    const esWalkIn = !!sesion && new Date(sesion.inicio) <= now;
    const reserva = await addReserva(sesionId, socioId, undefined, {
      checkInInmediato: esWalkIn, avisar: avisarAlumna, claseSuelta: { importeEsperado: precio },
    });
    if (!reserva.ok) { showToastError(textoSinApuntar(reserva, nombre)); void refrescarVista(); return false; }
    void refrescarVista();
    if (reserva.avisoVenta) {
      showToastError(`${reserva.estado === 'LISTA_ESPERA' ? `${nombre} va a la lista de espera` : `${nombre} está en la clase`}, pero ${reserva.avisoVenta}`);
      return true;
    }
    if (reserva.estado === 'LISTA_ESPERA') {
      showToast(`La clase se ha llenado justo ahora: ${nombre} va a la lista de espera, sin cobrarle nada. Si entra, cóbrale la clase en la puerta`);
      return true;
    }
    if (reserva.cubiertaPor) { showToast(textoYaCubierta(nombre, reserva.cubiertaPor)); return true; }
    if (!reserva.venta) {
      showToastError(`${nombre} está en la clase, pero no se ha podido apuntar su clase suelta. Cóbrasela desde Cobros con «Nuevo cobro».`);
      return true;
    }
    const res = await marcarCobrado(reserva.venta.reciboId, metodo);
    const como = metodo === 'EFECTIVO' ? 'en efectivo' : metodo === 'TARJETA' ? 'con tarjeta' : 'por Bizum';
    // `yaEstaba`: un intento anterior la apuntó y su respuesta no llegó; lo
    // que se cobra es la clase suelta de aquel intento.
    const dondeEsta = reserva.yaEstaba ? `${nombre} ya estaba en la clase` : `${nombre} añadida a la clase`;
    if (res.ok && res.yaEstaba) {
      // Otra pestaña (u otro intento) ya la había cobrado: este clic no ha cobrado nada.
      showToast(`Su clase suelta ya estaba cobrada · ${dondeEsta}. No le cobres otra vez`);
    } else if (res.ok) {
      showToast(`${formatEuro(reserva.venta.importe)} cobrados ${como} · ${dondeEsta}`);
    } else if ('cobroRegistrado' in res) {
      // El dinero entró; falta sellar la factura (se reintenta sola, o espera a
      // que se complete la ficha y el mensaje lo dice): no va en rojo.
      // Un plan sin entregar sí pide actuar (hoy la clase suelta no es renovación, pero no se supone).
      (res.motivo === 'RENOVAR_A_MANO' ? showToastError : showToast)(`${formatEuro(reserva.venta.importe)} cobrados ${como} · ${dondeEsta}. ${res.error}`); // toast-no-es-error: el cobro entró; solo «renuévalo a mano» va en rojo
    } else {
      // El recibo existe, pendiente: queda en «Quién me debe». En rojo y más
      // rato: recepción puede tener ya el dinero en la mano.
      showToastError(`${dondeEsta}, pero no consta el cobro. ${res.error} El recibo queda pendiente en «Quién me debe».`);
    }
    return true;
  }

  // «Cobrar después»: apuntarla y dejarle el recibo pendiente para cobrarlo en
  // Cobros. Es la misma venta (la clase suelta con su recibo pendiente), así
  // que la política de cancelación le vale igual; si cancela, sigue debiéndola
  // como cualquier compra a crédito.
  async function anadirYCobrarDespues(sesionId: string, socioId: string): Promise<boolean> {
    const precio = precioSueltaDe(sesionId);
    if (precio == null || precio <= 0) return false;
    const sesion = sesionesEnriquecidas.find(s => s.id === sesionId);
    const nombre = socios.find(s => s.id === socioId)?.nombre ?? 'El cliente';
    const esWalkIn = !!sesion && new Date(sesion.inicio) <= now;
    const reserva = await addReserva(sesionId, socioId, undefined, {
      checkInInmediato: esWalkIn, avisar: avisarAlumna, claseSuelta: { importeEsperado: precio },
    });
    if (!reserva.ok) {
      showToastError(reserva.sinRespuesta || reserva.queda ? textoSinApuntar(reserva, nombre) : reserva.error);
      void refrescarVista();
      return false;
    }
    void refrescarVista();
    if (reserva.avisoVenta) {
      showToastError(`${reserva.estado === 'LISTA_ESPERA' ? `${nombre} va a la lista de espera` : `${nombre} está en la clase`}, pero ${reserva.avisoVenta}`);
      return true;
    }
    if (reserva.estado === 'LISTA_ESPERA') {
      showToast(`La clase está llena: ${nombre} va a la lista de espera, sin recibo. Si entra, cóbrale la clase en la puerta`);
      return true;
    }
    if (reserva.cubiertaPor) { showToast(textoYaCubierta(nombre, reserva.cubiertaPor)); return true; }
    if (!reserva.venta) {
      showToastError(`${nombre} está en la clase, pero no se ha podido apuntar su clase suelta. Cóbrasela desde Cobros con «Nuevo cobro».`);
      return true;
    }
    showToast(reserva.yaEstaba
      ? `${nombre} ya estaba en la clase · su recibo de ${formatEuro(reserva.venta.importe)} sigue pendiente en Cobros`
      : `${nombre} añadida · recibo de ${formatEuro(reserva.venta.importe)} pendiente en Cobros`);
    return true;
  }

  // Viene a apuntarse con su cuota: se le da aquí, por el MISMO camino que
  // «Asignar plan» de su ficha (`assignPlan`: la cuota, su recibo pendiente y la
  // matrícula si es su primer plan), y después entra con ella, sin clase suelta.
  // Antes la hoja solo sabía vender la clase suelta: el estudio la apuntaba así,
  // le daba la cuota en la ficha, y la clase quedaba pagada dos veces.
  async function darCuotaYAnadir(sesionId: string, socioId: string, planId: string): Promise<boolean> {
    const plan = planesTarifa.find(p => p.id === planId);
    if (!plan) return false;
    const socio = socios.find(s => s.id === socioId);
    const nombre = socio ? socio.nombre : 'El cliente';
    const sesion = sesionesEnriquecidas.find(s => s.id === sesionId);
    // Antes de tocar nada: a una clase terminada o cancelada no se la puede apuntar,
    // y la cuota quedaría dada sin la clase por la que se dio.
    if (!sesion || sesion.cancelada || new Date(sesion.fin) <= new Date()) {
      showToastError('Esta clase ya ha terminado o está cancelada: dale la cuota desde su ficha.');
      return false;
    }
    // Lo mismo que esconde el botón, otra vez aquí: si ya tiene cuota, otra le cobraría el mes dos veces.
    const suya = cuotaQueYaTiene(socioId, suscripciones, planesTarifa, hoyEnEstudio(), sesion.tipoClaseId);
    if (suya) {
      showToastError(`${nombre} ya tiene la cuota «${suya.nombre}»: revísala en su ficha en vez de darle otra.`);
      return false;
    }
    // Igual que en la ficha: si esa cuota ya se cobró en el TPV sin clienta, darla
    // aquí la cobraría dos veces. Si la consulta falla se sigue: el aviso ayuda, no bloquea.
    const tpv = await ventasPorAsignarDePlan(planId);
    if (!esError(tpv) && Array.isArray(tpv.ventas) && tpv.ventas.length > 0) {
      showToastError(`«${plan.nombre}» ya está cobrada en el TPV sin cliente (${tpv.ventas.length === 1 ? '1 venta' : `${tpv.ventas.length} ventas`}). Asígnasela desde su ficha para no cobrarla dos veces.`);
      return false;
    }
    let importeCuota = 0;
    let avisoCuota: string | null = null;
    try {
      // Con «cobro proporcional» activo el recibo es la parte del mes: lo dice `assignPlan`.
      const asignado = await assignPlan(socioId, planId);
      importeCuota = asignado.importeCuota;
      avisoCuota = asignado.avisoCuota ?? null;
    } catch (e) {
      // Lo que no se ha guardado lo dice `assignPlan`; no se la apunta a ciegas.
      showToastError(e instanceof Error ? e.message : 'No se ha podido dar la cuota');
      return false;
    }
    const recibo = importeCuota > 0 ? ` (recibo de ${formatEuro(importeCuota)} pendiente en Cobros)` : avisoCuota ? `. ${avisoCuota}` : '';
    // Si ya se le había vendido una clase suelta para un día que esta cuota cubre, se dice:
    // si no, se le cobraría esa clase dos veces. Anularla es de la ficha (con su confirmación).
    const sueltas = clasesSueltasQueCubreSuCuota({
      socioId, recibos, reservas,
      sesion: sid => { const s = sesionesEnriquecidas.find(x => x.id === sid); return s ? { inicio: s.inicio, tipoClaseId: s.tipoClaseId ?? null, cancelada: s.cancelada } : undefined; },
      // La cuota recién dada, con su primer periodo real (`cicloYCobroDeAlta`, el mismo que usa `assignPlan`).
      suscripciones: [...suscripciones, (() => {
        const { fechaFin, sesionesRestantes } = cicloYCobroDeAlta(plan, new Date().toISOString(), hoyEnEstudio(), studio?.cobroProporcionalAltaActivo === true, studio?.cobroProporcionalDiasMinimos);
        return { id: 'cuota-nueva', studioId: '', socioId, planId, estado: 'ACTIVA' as const, fechaInicio: hoyEnEstudio(), fechaFin, sesionesRestantes, stripeSubscriptionId: null };
      })()],
      planes: planesTarifa,
    }).filter(sc => !sc.pagado);
    const ojo = sueltas.length === 0 ? ''
      : sueltas.length === 1 ? '. Ojo: tiene pendiente una clase suelta de una clase que ya cubre la cuota; anúlala en su ficha'
      : `. Ojo: tiene pendientes ${sueltas.length} clases sueltas de clases que ya cubre la cuota; anúlalas en su ficha`;
    await confirmarAddReserva(sesionId, socioId, `Cuota «${plan.nombre}» asignada a ${nombre}${recibo}${ojo}`);
    // La cuota ya es suya pase lo que pase con la reserva: la hoja se cierra.
    return true;
  }

  // Cortesía: a la clase sin bono y sin cargo. Queda en la actividad para que
  // la propietaria vea quién regaló qué — solo si de verdad entró.
  async function anadirCortesia(sesionId: string, socioId: string) {
    const socio = socios.find(s => s.id === socioId);
    const nombre = socio ? `${socio.nombre} ${socio.apellidos}` : 'El cliente';
    if (await confirmarAddReserva(sesionId, socioId)) {
      addActividadReciente('NUEVA_RESERVA', `Cortesía · ${nombre} añadida sin bono (sin cargo)`, socioId);
    }
  }

  // ── Rediseño: datos de vista (rejilla/métricas/franja/panel) por rango+rol ──
  const [datosVista, setDatosVista] = useState<DatosVista | null>(null);
  // ⚠️ TRES condiciones, y las tres hacen falta para no acusar de vacío a un
  // estudio que no lo está:
  //
  //  · `dataLoaded`: sin él, `sesiones.length === 0` es cierto DURANTE la
  //    carga, y un estudio en marcha vería el bloque un instante antes de que
  //    llegaran sus clases.
  //  · `sesiones` (la lista completa del estudio) y no las de la semana: una
  //    semana sin clases en un estudio en marcha es normal —vacaciones— y ahí
  //    esto sería ruido.
  //  · Y ADEMÁS que la vista actual tampoco traiga ninguna. Es redundante a
  //    propósito: si la lista completa fallara al cargar por cualquier motivo,
  //    `sesiones` quedaría a cero con `dataLoaded` ya en true, y le diríamos
  //    «tu horario está vacío» a alguien que tiene el calendario lleno
  //    delante. Con dos fuentes, para equivocarse tienen que fallar las dos.
  const sinNingunaClase = dataLoaded
    && sesiones.length === 0
    && (datosVista?.sesiones.length ?? 0) === 0;
  const cacheVistaRef = useRef<Map<string, DatosVista>>(new Map());
  // Guarda contra la carrera entre dos fetches de rangos distintos en vuelo a
  // la vez (p. ej. refrescarVista() del rango viejo + el efecto de claveVista
  // para el rango nuevo, disparados casi a la vez al crear una clase que cae
  // en otra semana): solo se aplica la respuesta si su rango sigue siendo el
  // último que se pidió — si no, quien responda último no debería "ganar".
  const ultimaClaveSolicitadaRef = useRef<string>('');

  const rango: RangoFechas = vista === 'dia' ? rangoDia(diaSeleccionado) : rangoSemanaDesde(semana);
  const claveVista = claveRango(rango);

  // P1-2 (auditoría de producto): un fallo de red/500 en la PRIMERA carga
  // dejaba `datosVista` en null para siempre — la pantalla más usada del
  // panel se quedaba en "Cargando…" indistinguible de un cuelgue real, sin
  // botón de reintentar (a diferencia de /centro-de-control, que ya tiene
  // este patrón). Solo se marca error cuando no hay NADA que enseñar
  // todavía: si ya había una vista cargada, una recarga fallida la deja tal
  // cual (silencioso a propósito, mismo criterio de antes) en vez de tapar
  // una rejilla que sigue siendo útil con un error de refresco.
  const [errorCargaVista, setErrorCargaVista] = useState<string | null>(null);

  const cargarDatosVista = useCallback(async (r: RangoFechas) => {
    const clave = claveRango(r);
    ultimaClaveSolicitadaRef.current = clave;
    const cacheado = cacheVistaRef.current.get(clave);
    if (cacheado) { setDatosVista(cacheado); setErrorCargaVista(null); return; }
    setErrorCargaVista(null); // reintento: vuelve a "Cargando…" en vez de dejar el error puesto
    try {
      const res = await fetch(`/api/calendario?desde=${encodeURIComponent(r.desde)}&hasta=${encodeURIComponent(r.hasta)}`, {
        headers: await authHeader(),
      });
      if (!res.ok) {
        // Antes las dos causas decían lo mismo, y encima repetían el título
        // palabra por palabra: «No hemos podido cargar el calendario» arriba y
        // «El servidor no ha podido cargar el calendario» debajo. Dos frases
        // para no decir nada — quien lo lee no sabe si esperar, reintentar o
        // llamar a alguien.
        setDatosVista(prev => {
          if (!prev) setErrorCargaVista(res.status >= 500
            ? 'El servidor ha fallado al responder. Vuelve a intentarlo en un momento.'
            : 'No hemos podido pedir las clases de estos días. Comprueba tu conexión.');
          return prev;
        });
        return;
      }
      const data = (await res.json()) as DatosVista;
      // Defensa ante un payload incompleto (mock de test a medio configurar, o
      // una respuesta real inesperada): sin `sesiones`/`horaApertura` la rejilla
      // reventaría al leer `horaApertura.slice(...)`. Mejor seguir "Cargando…".
      if (!Array.isArray(data?.sesiones) || typeof data?.horaApertura !== 'string') {
        setDatosVista(prev => {
          if (!prev) setErrorCargaVista('La respuesta del servidor llegó incompleta. Reintenta; si sigue igual, avísanos.');
          return prev;
        });
        return;
      }
      cacheVistaRef.current.set(clave, data);
      if (ultimaClaveSolicitadaRef.current !== clave) return; // respuesta obsoleta, se descarta
      setDatosVista(data);
      setErrorCargaVista(null);
    } catch {
      // Sin red: mismo criterio — solo bloquea la pantalla si no hay nada aún.
      setDatosVista(prev => { if (!prev) setErrorCargaVista('No se ha podido conectar. Comprueba tu conexión.'); return prev; });
    }
  }, []);

  useEffect(() => {
    if (!mounted) return;
    void cargarDatosVista(rango);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, claveVista, cargarDatosVista]);

  // Tras cualquier mutación: invalida la caché del rango actual y vuelve a
  // pedirlo — mismo patrón que ya usaba resolverPendiente con resetDatosPilates.
  // «La he cerrado en ClassPass: liberar 1» (hoja de la clase): lo hace el
  // servidor (app/api/plataformas/liberar-apartada) y la vista se vuelve a pedir.
  async function liberarApartada(sesionId: string): Promise<boolean> {
    try {
      const res = await fetch('/api/plataformas/liberar-apartada', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
        body: JSON.stringify({ sesionId }),
      });
      const j = await res.json().catch(() => null) as { error?: string; apartadas?: number } | null;
      if (!res.ok) { showToastError(j?.error ?? 'No se ha podido liberar la plaza. Inténtalo de nuevo.'); return false; }
      showToast(j?.apartadas
        ? `Plaza liberada. Siguen ${j.apartadas} apartadas para ClassPass.`
        : 'Plaza liberada: ya no queda ninguna apartada para ClassPass.');
      await refrescarVista();
      return true;
    } catch {
      showToastError('No se ha podido liberar la plaza. Inténtalo de nuevo.');
      return false;
    }
  }

  const refrescarVista = useCallback(async () => {
    cacheVistaRef.current.delete(claveRango(rango));
    await cargarDatosVista(rango);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rango.desde, rango.hasta, cargarDatosVista]);

  // ── Horario fijo: las clases que se repiten ─────────────────────────────────
  // Todas las clases futuras de cada serie, agrupadas en el servidor
  // (`/api/calendario/horario`). Se pide al entrar en la vista «Horario» o al
  // abrir una clase de una serie (para decir hasta cuándo se repite), y se
  // olvida tras cualquier cambio que lo mueva: crear, editar, cancelar o renovar
  // una serie y dar una plaza fija. `versionHorario` descarta la respuesta de
  // una petición que ya estaba en vuelo cuando se olvidó.
  const [horario, setHorario] = useState<HorarioFijo | null>(null);
  const [errorHorario, setErrorHorario] = useState<string | null>(null);
  const [versionHorario, setVersionHorario] = useState(0);
  const necesitaHorario = vista === 'horario' || Boolean(sesionActual?.serieId);
  useEffect(() => {
    if (!mounted || !necesitaHorario || horario) return;
    let vigente = true;
    void pedirHorario().then(h => {
      if (!vigente) return;
      if (h) { setHorario(h); setErrorHorario(null); }
      else setErrorHorario('Comprueba tu conexión y vuelve a intentarlo.');
    });
    return () => { vigente = false; };
  }, [mounted, necesitaHorario, horario, versionHorario]);
  const invalidarHorario = useCallback(() => {
    setHorario(null);
    setErrorHorario(null);
    setVersionHorario(v => v + 1);
  }, []);

  // ── «Repetir este mes» (P1.7) ────────────────────────────────────────────────
  // Apagado salvo que el servidor diga que está disponible para este estudio
  // (interruptor `CALENDARIO_REPETIR_MES`). Mismo permiso
  // que renovar una serie. El mes es el de lo que se está viendo.
  const [repetirOk, setRepetirOk] = useState(false);
  const [repetirAbierto, setRepetirAbierto] = useState<string | null>(null);
  const gestionaCalendarioTop = puedeGestionarCalendario(rolActual);
  useEffect(() => {
    if (!mounted || !gestionaCalendarioTop) return;
    let vivo = true;
    void repetirMesDisponible().then(d => { if (vivo) setRepetirOk(d); });
    return () => { vivo = false; };
  }, [mounted, gestionaCalendarioTop]);
  // «Plazas libres» (P3.9): igual, apagado salvo que el servidor diga que sí (interruptor
  // `CALENDARIO_PLAZAS_LIBRES`). El enlace va en la línea de cifras, no en la cabecera.
  const [plazasLibresOk, setPlazasLibresOk] = useState(false);
  useEffect(() => {
    if (!mounted || !gestionaCalendarioTop) return;
    let vivo = true;
    void plazasLibresDisponible().then(d => { if (vivo) setPlazasLibresOk(d); });
    return () => { vivo = false; };
  }, [mounted, gestionaCalendarioTop]);
  // El del primer día visible: el 30 de octubre, con la semana empezando ese día,
  // lo natural es repetir octubre, no noviembre.
  const mesVisible = localDate(vista === 'dia' ? diaSeleccionado : semana).slice(0, 7);

  function trasRepetirMes(r: ResultadoRepetir, destino: string) {
    setRepetirAbierto(null);
    invalidarHorario();
    // Las clases las ha creado el servidor: se olvida la caché de todas las semanas.
    cacheVistaRef.current.clear();
    const texto = textoTrasRepetir(r, destino);
    if (r.creadas === 0 || !r.primeraFecha) {
      void refrescarVista();
      showToastError(texto);
      return;
    }
    const primeraFecha = r.primeraFecha;
    // HuellaDeCreacion: a la semana de la primera clase creada, y se señalan.
    const ir = () => {
      const primera = new Date(`${primeraFecha}T12:00:00`);
      if (vista === 'horario') setVista('semana');
      setDiaSeleccionado(primera);
      const { navego } = invalidarCacheSerieYNavegarSiHaceFalta([primera]);
      if (!navego) void refrescarVista();
      señalarClasesCreadas(r.ids);
    };
    ir();
    showToast(texto, { texto: 'Ver', onClick: ir });
  }

  const nombreTipoDe = (id: string) => tiposClase.find(t => t.id === id)?.nombre;
  const nombreSalaDe = (id: string) => salas.find(x => x.id === id)?.nombre;
  // «+ Plaza fija» desde una tarjeta: primero la clienta, luego el mismo
  // diálogo que la ficha, con esa clase ya elegida.
  const [plazaFijaEnTarjeta, setPlazaFijaEnTarjeta] = useState<TarjetaHorario | null>(null);

  function verProximaClase(t: TarjetaHorario) {
    if (sesiones.some(x => x.id === t.proximaSesionId)) { saltarAClase(t.proximaSesionId); return; }
    // Más allá de lo que tiene cargado el panel: al menos se lleva a ese día.
    const inicio = new Date(t.proximaInicio);
    setDiaSeleccionado(inicio);
    setSemana(prev => semanaQueMuestra(inicio, prev, new Date()));
    setVista('dia');
  }

  // Aforo en vivo. Cierra dos agujeros a la vez:
  //
  //  · Lo que ve OTRA gente. Una socia reserva o cancela desde su móvil y esta
  //    rejilla no se enteraba hasta recargar. Igual entre dos ventanas del
  //    propio mostrador.
  //  · Lo que hace UNO MISMO por un camino que se olvidó de refrescar. Esta
  //    pantalla tiene DOS fuentes para el mismo número —`datosVista` (que es lo
  //    que pinta «8/8») y `reservas` del contexto (que es lo que pinta la lista
  //    de asistentes del panel)—, y cada mutación tiene que acordarse de llamar
  //    a `refrescarVista()`. Veinticuatro se acuerdan; `onQuitar` no se acordaba,
  //    y por eso quitar a una alumna la sacaba de la lista y dejaba el contador
  //    en 8/8. Eso se arregla abajo, pero el aviso del servidor lo cubre pase lo
  //    que pase: llega igual aunque el siguiente manejador nuevo vuelva a
  //    olvidarse.
  //
  // No es un sondeo: si nadie toca nada, no se pide nada. Ver
  // `lib/realtime/aforo-en-vivo.ts` para por qué Broadcast y no `postgres_changes`.
  useAforoEnVivo(supabase, {
    studioId: studio?.id,
    alCambiar: () => { void refrescarVista(); },
  });

  // ── Estado derivado por sesión (punto 1) ────────────────────────────────────
  const estadoPorSesion = useMemo(() => {
    const m = new Map<string, EstadoSesion>();
    if (!datosVista) return m;
    for (const s of datosVista.sesiones) {
      const conflicto = hayConflicto(detectarConflictos(
        { salaId: s.salaId, instructorId: s.instructorId, inicio: s.inicio, fin: s.fin },
        existentesSlot, s.id,
      ));
      const confirmadasSinCheckin = datosVista.reservas.filter(r =>
        r.sesionId === s.id && r.estado === 'CONFIRMADA' && !r.checkInEn).length;
      m.set(s.id, estadoSesion(s, now, {
        sustitucionAbierta: s.sustitucionAbierta, conflicto, confirmadasSinCheckin,
        sinCubrir: !!s.ausencia || !!s.instructoraInactiva,
      }));
    }
    return m;
  }, [datosVista, existentesSlot, now]);

  const reservasPorSesion = useMemo(() => {
    const m = new Map<string, import('@/lib/types').Reserva[]>();
    if (!datosVista) return m;
    for (const r of datosVista.reservas) {
      const arr = m.get(r.sesionId) ?? [];
      arr.push(r);
      m.set(r.sesionId, arr);
    }
    return m;
  }, [datosVista]);

  // ── Filtros: la sala reduce; la instructora, la búsqueda y las cifras atenúan ─
  // Atenuar y no esconder: lo que no coincide sigue en su sitio, más apagado, y
  // la semana no cambia de forma al buscar (punto 9 del rediseño anterior, que
  // ahora vale también para «Buscar» y para las cifras del resumen).
  const sesionesVistaFiltradas = useMemo(() => datosVista?.sesiones ?? [], [datosVista]);

  // Solo para decidir si una clase es «futura»: se recalcula al cambiar de datos, no cada segundo.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ahoraVista = useMemo(() => new Date(), [datosVista]);
  const datosPorSesionId = useMemo(() => {
    const m = new Map<string, DatoSesion>();
    if (!datosVista) return m;
    const tiposById = new Map(tiposClase.map(t => [t.id, t]));
    const instrById = new Map(datosVista.instructores.map(i => [i.id, i]));
    for (const s of sesionesVistaFiltradas) {
      m.set(s.id, {
        sesion: s,
        tipo: tiposById.get(s.tipoClaseId) ?? { id: s.tipoClaseId, studioId: s.studioId, nombre: '?', color: '#999' } as import('@/lib/types').TipoClase,
        // RES-8: una clase futura de quien está de baja no enseña su nombre.
        instructor: instructoraVisible(instrById.get(s.instructorId) ?? null, s, ahoraVista),
        reservasSesion: reservasPorSesion.get(s.id) ?? [],
        estado: estadoPorSesion.get(s.id) ?? 'PROGRAMADA',
      });
    }
    return m;
  }, [sesionesVistaFiltradas, reservasPorSesion, estadoPorSesion, tiposClase, datosVista, ahoraVista]);


  // ── Lo que dice cada clase en la rejilla (una marca) y la línea de cifras ────
  const fijasPorSesion = useMemo(() => {
    const m = new Map<string, number>();
    if (!datosVista) return m;
    for (const r of datosVista.reservas) {
      if ((r.estado === 'CONFIRMADA' || r.estado === 'ASISTIDA') && marcaReserva(r, recuperaciones) === 'fija') {
        m.set(r.sesionId, (m.get(r.sesionId) ?? 0) + 1);
      }
    }
    return m;
  }, [datosVista, recuperaciones]);

  // Las clases que se ven: las del día en Día, las siete columnas en Semana; con la sala filtrada.
  const sesionesALaVista = useMemo(() => sesionesVistaFiltradas.filter(s =>
    (filtroSala === 'todas' || s.salaId === filtroSala)
    && (vista === 'dia' ? diaEnEstudio(s.inicio) === localDate(diaSeleccionado) : columnaPorFecha.has(diaEnEstudio(s.inicio)))),
  [sesionesVistaFiltradas, filtroSala, vista, diaSeleccionado, columnaPorFecha]);

  // «La siguiente» de hoy, la que se anuncia en su tarjeta y en el resumen del Día.
  const siguienteHoyId = useMemo(() => siguienteClase(
    sesionesVistaFiltradas.filter(s => diaEnEstudio(s.inicio) === todayStr),
    now,
  ), [sesionesVistaFiltradas, todayStr, now]);

  const tarjetasPorId = useMemo(() => {
    const m = new Map<string, DatosTarjeta>();
    for (const [id, d] of datosPorSesionId) {
      const s = d.sesion as DatosVista['sesiones'][number];
      const r = d.reservasSesion;
      const apuntadas = r.filter(x => x.estado === 'CONFIRMADA' || x.estado === 'ASISTIDA').length;
      const enEspera = r.filter(x => x.estado === 'LISTA_ESPERA').length;
      const instructora = d.instructor?.nombre ?? 'Sin instructor';
      m.set(id, {
        id, inicio: s.inicio, fin: s.fin, cancelada: s.cancelada,
        tipoNombre: d.tipo.nombre, tipoColor: d.tipo.color || 'var(--muted-foreground)',
        instructora, confirmadas: apuntadas, aforo: s.aforoMaximo, enEspera, estado: d.estado, serie: !!s.serieId,
        marca: marcaDeClase({
          estado: d.estado, inicio: s.inicio, fin: s.fin, instructora: d.instructor?.nombre ?? null,
          sustitucionEstado: s.sustitucionEstado, ausencia: s.ausencia, instructoraInactiva: s.instructoraInactiva,
          incidenciaTexto: s.incidenciaTexto, confirmadas: apuntadas,
          asistidas: r.filter(x => x.estado === 'ASISTIDA').length,
          noVinieron: r.filter(x => esNoVinoComprobado(x.estado, x.asistenciaOrigen)).length,
          sinComprobar: r.filter(x => esSinComprobar(x.estado, x.asistenciaOrigen)).length,
          enEspera, aforo: s.aforoMaximo, fijas: fijasPorSesion.get(id) ?? 0,
          floja: !!s.floja, esSiguiente: id === siguienteHoyId,
        }, now),
      });
    }
    return m;
  }, [datosPorSesionId, fijasPorSesion, siguienteHoyId, now]);

  const clasesParaResumen = useMemo<ClaseParaResumen[]>(() => {
    const capacidad = new Map(datosVista?.salas.map(x => [x.id, x.capacidad]));
    return sesionesALaVista.map(s => {
      const t = tarjetasPorId.get(s.id);
      return {
        id: s.id, estado: t?.estado ?? 'PROGRAMADA', cancelada: s.cancelada,
        terminada: now.getTime() >= new Date(s.fin).getTime(),
        floja: !!s.floja, enEspera: t?.enEspera ?? 0, confirmadas: t?.confirmadas ?? 0, aforo: s.aforoMaximo,
        sobreaforo: s.aforoMaximo > (capacidad.get(s.salaId) ?? Infinity),
      };
    });
  }, [sesionesALaVista, tarjetasPorId, datosVista, now]);
  const resumen = useMemo(() => resumenDeVista(clasesParaResumen), [clasesParaResumen]);
  // Una cifra que ya no está (se resolvió lo que contaba) deja de resaltar.
  const filtroResumenVivo = filtroResumen && resumen.cifras.some(c => c.filtro === filtroResumen) ? filtroResumen : null;

  const busquedaNormal = busqueda.trim().toLowerCase();
  const atenuadaPorId = useCallback((id: string) => {
    const d = datosPorSesionId.get(id);
    if (!d) return false;
    if (claseAtenuadaPorInstructor(d.sesion.instructorId, filtroInstructor)) return true;
    if (conFiltrosDeColumna && claseAtenuadaPorColumna(
      { tipoClaseId: d.sesion.tipoClaseId, instructorId: d.sesion.instructorId, apuntadas: tarjetasPorId.get(id)?.confirmadas ?? 0 },
      { tiposApagados, instructorasApagadas, soloConApuntadas },
    )) return true;
    if (filtroResumenVivo) {
      const c = clasesParaResumen.find(x => x.id === id);
      if (!c || !claseEnFiltro(c, filtroResumenVivo)) return true;
    }
    if (busquedaNormal) {
      const sala = datosVista?.salas.find(x => x.id === d.sesion.salaId)?.nombre ?? '';
      const texto = `${d.tipo.nombre} ${sala} ${d.instructor?.nombre ?? ''}`.toLowerCase();
      if (!texto.includes(busquedaNormal)) return true;
    }
    return false;
  }, [datosPorSesionId, filtroInstructor, filtroResumenVivo, clasesParaResumen, busquedaNormal, datosVista, conFiltrosDeColumna, tarjetasPorId, tiposApagados, instructorasApagadas, soloConApuntadas]);

  // ── Columnas (Día por sala / Semana 7 columnas) ─────────────────────────────
  const columnasDia = useMemo(() => {
    if (!datosVista) return [];
    const cols: SesionColumna[] = sesionesVistaFiltradas
      .filter(s => diaEnEstudio(s.inicio) === localDate(diaSeleccionado))
      .map(s => {
        const r = reservasPorSesion.get(s.id) ?? [];
        return {
          id: s.id,
          inicioMin: minutosEnEstudio(s.inicio),
          finMin: minutosEnEstudio(s.fin),
          salaId: s.salaId,
          estado: estadoPorSesion.get(s.id) ?? 'PROGRAMADA',
          confirmadas: r.filter(x => x.estado === 'CONFIRMADA' || x.estado === 'ASISTIDA').length,
          enEspera: r.filter(x => x.estado === 'LISTA_ESPERA').length,
          aforoMaximo: s.aforoMaximo,
          finalizada: now.getTime() >= new Date(s.fin).getTime(),
        };
      });
    return prepararColumnasSalaDia(cols, datosVista.salas, filtroSala);
  }, [datosVista, sesionesVistaFiltradas, diaSeleccionado, reservasPorSesion, estadoPorSesion, filtroSala, now]);

  const columnasSemana = useMemo(() => {
    if (!datosVista) return [];
    const porSala = filtroSala === 'todas' ? sesionesVistaFiltradas : sesionesVistaFiltradas.filter(s => s.salaId === filtroSala);
    const cols: SesionSemana[] = porSala.map(s => {
      const r = reservasPorSesion.get(s.id) ?? [];
      return {
        id: s.id,
        inicioMin: minutosEnEstudio(s.inicio),
        finMin: minutosEnEstudio(s.fin),
        salaId: s.salaId,
        estado: estadoPorSesion.get(s.id) ?? 'PROGRAMADA',
        confirmadas: r.filter(x => x.estado === 'CONFIRMADA' || x.estado === 'ASISTIDA').length,
        enEspera: r.filter(x => x.estado === 'LISTA_ESPERA').length,
        aforoMaximo: s.aforoMaximo,
        dia: columnaPorFecha.get(diaEnEstudio(s.inicio)) ?? 0,
        finalizada: now.getTime() >= new Date(s.fin).getTime(),
      };
    });
    return prepararColumnasDiaSemana(cols, dias, datosVista.horarioSemana);
  }, [datosVista, sesionesVistaFiltradas, reservasPorSesion, estadoPorSesion, filtroSala, now, columnaPorFecha, dias]);

  // ── Móvil: Día y Semana en lista ────────────────────────────────────────────
  // En un teléfono la rejilla de horas no se leía: cabecera, filtros y franja de
  // decisiones se comían ~600 px de 812 y la rejilla quedaba en una tira al fondo,
  // con las clases a 9,5 px. Por debajo de `md` Día y Semana son una lista por
  // hora (components/calendario/vista-agenda.tsx) hecha con las MISMAS columnas
  // que la rejilla, y la página hace scroll entera. Arrastrar se queda en la
  // tablet y el ordenador; en el móvil una clase se mueve desde «Editar».
  const enMovil = useCoincideMedio(CONSULTA_AGENDA);
  // En el ordenador el calendario ocupa justo hasta el fondo de la ventana (ver
  // `useAltoHastaElFondo`): con `calc(100vh - 72px)` la página se desplazaba y
  // la rejilla salía cortada abajo en cuanto había algo más encima.
  const refLienzo = useAltoHastaElFondo<HTMLDivElement>(useCoincideMedio('(min-width: 1024px)'));

  // ── Ventana flotante (solo en un ordenador) ───────────────────────────────
  // «Ampliar a toda la pantalla» ya no vive aquí: es de todo el panel
  // (lib/panel/ampliar.ts) y su botón lo pinta PageHeader junto al título.
  const escritorio = useCoincideMedio(CONSULTA_ESCRITORIO);
  const ventana = useSyncExternalStore(suscribirVentana, estadoVentana, estadoVentanaServidor);
  // Una clase pulsada en la ventana flotante con el Calendario ya abierto: la
  // página no se vuelve a montar, así que `?sesion=` no sirve y avisa con un
  // evento. Sin dependencias a propósito: `saltarAClase` se redefine en cada
  // render y tiene que ser siempre la del render actual.
  useEffect(() => {
    const alSaltar = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (typeof id === 'string' && id) saltarAClase(id);
    };
    window.addEventListener(EVENTO_SALTAR_A_CLASE, alSaltar);
    return () => window.removeEventListener(EVENTO_SALTAR_A_CLASE, alSaltar);
  });
  const agendaSemana = useMemo<DiaDeAgenda[]>(() => {
    if (!datosVista) return [];
    return agendaDeSemana(columnasSemana, datosVista.salas.map(s => s.id)).flatMap(d => {
      const fecha = dias[d.indice];
      if (!fecha) return [];
      return [{
        clave: localDate(fecha), fecha, esHoy: localDate(fecha) === todayStr, cerrado: d.cerrado,
        sesiones: clasesDeAgenda(d.ids, datosPorSesionId, datosVista.salas),
      }];
    });
  }, [datosVista, columnasSemana, dias, todayStr, datosPorSesionId]);
  // El horario del día elegido: en la rejilla del Día, lo que cae fuera sale como
  // «Cerrado» (el eje es uno solo para toda la semana).
  const horarioDiaElegido = useMemo(() => {
    const h = datosVista?.horarioSemana?.find(x => x.dia === (diaSeleccionado.getDay() + 6) % 7);
    return h ? { abierto: h.abierto, aperturaMin: minutosDeHora(h.apertura), cierreMin: minutosDeHora(h.cierre) } : undefined;
  }, [datosVista, diaSeleccionado]);
  const agendaDia = useMemo<DiaDeAgenda[]>(() => {
    if (!datosVista) return [];
    return [{
      clave: localDate(diaSeleccionado), fecha: diaSeleccionado, esHoy: localDate(diaSeleccionado) === todayStr,
      cerrado: horarioDiaElegido ? !horarioDiaElegido.abierto : false,
      sesiones: clasesDeAgenda(agendaDeDia(columnasDia), datosPorSesionId, datosVista.salas),
    }];
  }, [datosVista, columnasDia, diaSeleccionado, todayStr, datosPorSesionId, horarioDiaElegido]);

  // ⚠️ Una clase que la cabecera cuenta y la rejilla no pinta.
  //
  // Las vistas hacen `datos.get(s.id)` y, si no está, un
  // `return null`: el bloque desaparece SIN decir nada, mientras la cabecera de
  // la columna sigue diciendo «1 clase» porque cuenta el mismo array que el
  // bloque no llegó a pintar. Eso es exactamente lo que se ve en el vídeo del
  // arrastre — y por lectura los dos salen del mismo `sesionesVistaFiltradas`,
  // así que no debería poder pasar.
  //
  // No se «arregla» aquí a base de inventar un dato de relleno: si el mapa no
  // la tiene, pintarla con un tipo de clase falso sería peor. Lo que se quita
  // es el silencio, para que la próxima vez haya por dónde empezar en vez de
  // otro vídeo. Va en un efecto y no en el render: `capturarMensaje` encola, y
  // eso es un efecto secundario.
  useEffect(() => {
    const enColumnas = new Set([
      ...columnasDia.flatMap(c => c.sesiones.map(s => s.id)),
      ...columnasSemana.flatMap(c => c.sesiones.map(s => s.id)),
    ]);
    const huerfanas = [...enColumnas].filter(id => !datosPorSesionId.has(id));
    if (huerfanas.length === 0) return;
    capturarMensaje('[calendario] sesión en columnas pero no en datosPorSesionId', 'error', {
      extra: { ids: huerfanas.slice(0, 5), cuantas: huerfanas.length, enColumnas: enColumnas.size },
    });
  }, [columnasDia, columnasSemana, datosPorSesionId]);

  // El horario del estudio, en minutos. La vista de Día lo ensancha sola si hay
  // una clase antes de abrir o después de cerrar (lib/calendario/escala-dia.ts):
  // los límites de lo que se pinta nunca recortan una clase real.
  const aperturaMin = datosVista ? Number(datosVista.horaApertura.slice(0, 2)) * 60 : 8 * 60;
  const cierreMin = datosVista ? Number(datosVista.horaCierre.slice(0, 2)) * 60 : 22 * 60;

  // ── Las 6 acciones con nombre propio (punto 4) ──────────────────────────────

  // Pasar lista marcando solo a quien NO vino (antes «Pasar lista» daba a TODAS
  // por venidas de un toque). Cada escritura se espera y solo se cuentan —y se
  // deshacen— las que el servidor aceptó.
  async function guardarLista(sesionId: string, plan: { vinieron: string[]; noVinieron: string[] }) {
    if (pasandoListaRef.current.has(sesionId)) return;
    pasandoListaRef.current.add(sesionId);
    try {
      // Uno detrás de otro y con la foto que va dejando el anterior: `checkin`
      // pinta su cambio sobre la lista que recibe, y en paralelo cada uno pisaba
      // el del otro (en pantalla solo quedaba marcada la última).
      let foto = reservas;
      const okVino: string[] = [];
      let sinValidarWellhub = 0;
      for (const id of plan.vinieron) {
        const res = await checkin(id, foto);
        if (!res.ok) continue;
        if (res.aviso) sinValidarWellhub++;
        okVino.push(id);
        foto = foto.map(r => (r.id === id ? { ...r, estado: 'ASISTIDA' as const, checkInEn: new Date().toISOString() } : r));
      }
      const okNoVino: string[] = [];
      for (const id of plan.noVinieron) {
        if ((await marcarNoShow(id)).ok) okNoVino.push(id);
      }
      const fallidas = plan.vinieron.length + plan.noVinieron.length - okVino.length - okNoVino.length;
      await refrescarVista();
      if (okVino.length + okNoVino.length === 0) { showToastError('No se ha podido pasar lista. Inténtalo de nuevo.'); return; }
      const partes = [
        `${okVino.length} ${okVino.length === 1 ? 'vino' : 'vinieron'}`,
        ...(okNoVino.length ? [`${okNoVino.length} no`] : []),
        ...(fallidas ? [`${fallidas} sin marcar: inténtalo otra vez`] : []),
        // Marcadas aquí, pero Wellhub no ha validado su check-in: el motivo sale al marcarla en su fila.
        ...(sinValidarWellhub ? [`${sinValidarWellhub} sin validar en Wellhub`] : []),
      ];
      showToast(`Lista pasada · ${partes.join(', ')}`, {
        texto: 'Deshacer',
        onClick: async () => {
          let sinDeshacer = 0;
          // Asistencia segura: si alguna penalización ya movió dinero (recibo o cobro), no se pierde el aviso.
          const avisos: string[] = [];
          for (const id of okVino) if (!(await deshacerCheckin(id)).ok) sinDeshacer++;
          for (const id of okNoVino) {
            const res = await revertirNoShow(id);
            if (!res.ok) sinDeshacer++;
            else if (res.aviso) avisos.push(res.aviso);
          }
          await refrescarVista();
          if (sinDeshacer > 0) showToastError(`${sinDeshacer} ${sinDeshacer === 1 ? 'no se ha podido deshacer' : 'no se han podido deshacer'}: cámbialas en su fila`);
          else if (avisos.length === 1) showToast(avisos[0]);
          else if (avisos.length > 1) showToast(`No-shows quitados, pero ${avisos.length} penalizaciones siguen con recibo o ya cobradas: revísalas en Cobros.`);
        },
      });
    } finally {
      pasandoListaRef.current.delete(sesionId);
    }
  }

  // Las acciones de una fila esperan al servidor y dicen si no la aceptó (la
  // RLS, o la reserva ya no estaba como se veía): si no, el botón no hacía nada
  // y nadie sabía por qué.
  function conAviso(accion: (reservaId: string) => Promise<ResultadoEscritura & { aviso?: string | null }>) {
    return (reservaId: string) => {
      // `aviso`: hecho aquí, pero la plataforma ha dicho algo (Wellhub no validó su check-in).
      void accion(reservaId).then(res => { if (!res.ok) showToastError(res.error); else if (res.aviso) showToast(res.aviso); });
    };
  }

  async function repetirSemanaSiguiente(reservaId: string) {
    const r = reservasActuales.find(x => x.id === reservaId);
    if (!r || !sesionActual) return;
    const destino = buscarSesionSemanaSiguiente(sesiones, sesionActual);
    if (!destino) { showToastError('No hay clase programada la semana que viene en este mismo horario y sala.'); return; }
    // Sin casilla aquí, y se la avisa: es una clase FUTURA que no ha reservado
    // ella, así que si no se le cuenta no tiene forma de saber que va apuntada
    // (ni de cancelarla a tiempo). Es la regla general de las reservas del
    // mostrador; la casilla solo existe donde la clienta suele estar delante.
    const res = await addReserva(destino.id, r.socioId, undefined, { avisar: true });
    if (!res.ok) { showToastError(res.error); return; }
    showToast(res.estado === 'CONFIRMADA' ? 'Añadida a la clase de la semana que viene.' : 'La clase de la semana que viene está llena: añadida a lista de espera.');
  }

  // Atajo pedido tras feedback real de una propietaria en prueba: crear una
  // plaza fija estaba solo en la ficha de la socia (Clientas → ficha →
  // "Plaza fija" → Añadir), sin ningún enlace desde el calendario — nadie la
  // encontraba desde el sitio donde de verdad se decide "esta clienta viene
  // siempre a este hueco". Ancla al slot de la sesión actual (sala/día/hora
  // en local del estudio, mismo criterio que sesionEncajaEnPlaza).
  //
  // Ya no crea en un clic: abre el MISMO diálogo que la ficha, con esta clase y
  // el sitio de esta reserva ya elegidos, para que se vea qué se va a guardar y
  // el resultado sea idéntico venga de donde venga.
  const [plazaFijaDesdeClase, setPlazaFijaDesdeClase] = useState<{ socioId: string; clave: string; spotId: string | null } | null>(null);
  function hacerPlazaFija(reservaId: string) {
    const r = reservasActuales.find(x => x.id === reservaId);
    if (!r || !sesionActual) return;
    setPlazaFijaDesdeClase({ socioId: r.socioId, clave: claveFranjaDeSesion(sesionActual), spotId: r.spotId ?? null });
  }

  function abrirIncidencia(sesionId: string) {
    const actual = datosVista?.sesiones.find(s => s.id === sesionId)?.incidenciaTexto ?? '';
    setDialogoIncidencia({ sesionId, texto: actual ?? '' });
  }

  async function guardarIncidencia() {
    if (!dialogoIncidencia) return;
    const { sesionId, texto } = dialogoIncidencia;
    setDialogoIncidencia(null);
    const guardado = await updateSesion(sesionId, { incidenciaTexto: texto.trim() || null });
    if (!guardado.ok) { showToastError(guardado.error); return; }
    await refrescarVista();
    showToast(texto.trim() ? 'Incidencia registrada' : 'Incidencia borrada');
  }

  async function ejecutarResolverIncidencia(sesionId: string) {
    const prevTexto = datosVista?.sesiones.find(s => s.id === sesionId)?.incidenciaTexto ?? null;
    const guardado = await updateSesion(sesionId, { incidenciaTexto: null });
    if (!guardado.ok) { showToastError(guardado.error); return; }
    await refrescarVista();
    showToast('Incidencia resuelta', {
      texto: 'Deshacer',
      onClick: async () => {
        const vuelta = await updateSesion(sesionId, { incidenciaTexto: prevTexto });
        if (!vuelta.ok) { showToastError(vuelta.error); return; }
        await refrescarVista();
      },
    });
  }

  async function ejecutarOfrecerPlaza(sesionId: string) {
    // Sin red, `fetch` rechaza: sin este catch la promesa se perdía, el diálogo
    // se quedaba abierto y nadie decía nada.
    let res: Response;
    try {
      res = await fetch('/api/reservas/ofrecer-plaza', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
        body: JSON.stringify({ sesionId }),
      });
    } catch {
      showToastError('Sin conexión: no se ha ofrecido la plaza. Revisa tu red e inténtalo de nuevo.');
      return;
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { showToastError(data?.error ?? 'No se ha podido ofrecer la plaza'); return; }
    setDialogoAccion(null);
    invalidarEstadoEstudio();
    await refrescarVista();
    showToast(data.resultado === 'confirmada' ? 'Plaza confirmada a la siguiente en la lista' : 'Oferta de plaza enviada');
  }

  async function ejecutarAjustarAforo(sesionId: string, nuevoAforo: number) {
    const s = datosVista?.sesiones.find(x => x.id === sesionId);
    const prevAforo = s?.aforoMaximo ?? nuevoAforo;
    const guardado = await updateSesion(sesionId, { aforoMaximo: nuevoAforo });
    if (!guardado.ok) { showToastError(guardado.error); return; }
    setDialogoAccion(null);
    await refrescarVista();
    showToast(`Aforo ajustado a ${nuevoAforo}`, {
      texto: 'Deshacer',
      onClick: async () => {
        const vuelta = await updateSesion(sesionId, { aforoMaximo: prevAforo });
        if (!vuelta.ok) { showToastError(vuelta.error); return; }
        await refrescarVista();
      },
    });
  }

  // ── Arrastrar y soltar (Fase 2) ──────────────────────────────────────────────
  const [confirmarArrastre, setConfirmarArrastre] = useState<{
    sesionId: string; nuevoSalaId: string; nuevoInicio: string; nuevoFin: string;
    apuntadas: number; plazasFijas: number;
    /** «a las 10:00», o «al jue 8 oct a las 10:00» si cambia de día. */
    destinoTexto: string;
  } | null>(null);

  const arrastrableSesion = useCallback((d: DatoSesion) =>
    !d.sesion.cancelada && !sesionYaEmpezada(d.sesion.inicio) &&
    (!esInstructorTop || (!!yoTop && d.sesion.instructorId === yoTop.id)),
  [esInstructorTop, yoTop]);

  async function ejecutarMoverSesion(sesionId: string, nuevoSalaId: string, nuevoInicio: string, nuevoFin: string) {
    const sesion = sesionesEnriquecidas.find(s => s.id === sesionId);
    if (!sesion) return;
    // Se vuelve a mirar al ejecutar, no solo al soltar: con gente apuntada hay un
    // diálogo de por medio, y mientras está abierto la hora puede pasar (o la
    // clase empezar).
    if (sesionYaEmpezada(sesion.inicio)) { showToastError(MENSAJE_CLASE_YA_EMPEZADA); return; }
    if (sesionYaEmpezada(nuevoInicio)) { showToastError(MENSAJE_HORA_PASADA); return; }
    const cambioHora = new Date(sesion.inicio).getTime() !== new Date(nuevoInicio).getTime();
    const cambioSala = sesion.salaId !== nuevoSalaId;
    const guardado = await updateSesion(sesionId, { salaId: nuevoSalaId, inicio: nuevoInicio, fin: nuevoFin });
    if (!guardado.ok) { showToastError(guardado.error); return; }
    if (cambioHora || cambioSala) {
      const d = new Date(nuevoInicio);
      void avisarCambioHorarioSala(
        sesionId,
        {
          clase: sesion.tipoClase.nombre, cuando: cuandoEstudio(d), d, sala: nombreSala(nuevoSalaId),
          instructora: nombreInstructor(sesion.instructorId), instructorActual: nombreInstructor(sesion.instructorId),
        },
        { cambioHora, cambioSala },
      );
    }
    showToast('Clase movida');
    // ⚠️ El caché de la vista se invalida por FECHAS, no solo por el rango que
    // se está mirando. `refrescarVista()` a secas solo borra la ventana actual,
    // así que la clase movida se quedaba en la caché del día/semana de DESTINO
    // tal y como estaba ANTES: al ir allí, no aparecía —el dato ya era correcto
    // en el servidor, pero se pintaba una copia vieja—. Y hay que invalidar las
    // dos, origen y destino: en el origen para que deje de verse donde ya no
    // está. Mismo mecanismo que ya usaban crear y crear-recurrentes.
    invalidarCacheDeFechas([new Date(sesion.inicio), new Date(nuevoInicio)]);
    void refrescarVista();
  }

  // Mover una clase a un día y una hora (y, en el Día, a otra sala). Lo usan los
  // dos arrastres: el del Día (hora exacta y sala) y el de la Semana por franjas
  // (otro día, a la misma hora). Reutiliza detectarConflictos/hayConflicto —los
  // mismos que el formulario de editar—, no una comprobación nueva.
  function moverSesionA(sesionId: string, destino: { dia: string; inicioMin: number; salaId?: string }) {
    if (guardandoSesion || !datosVista) return;
    const sesion = sesionesEnriquecidas.find(s => s.id === sesionId);
    if (!sesion || sesion.cancelada) return;
    if (esInstructorTop && (!yoTop || sesion.instructorId !== yoTop.id)) return;
    if (sesionYaEmpezada(sesion.inicio)) { showToastError(MENSAJE_CLASE_YA_EMPEZADA); return; }

    const horaAperturaMin = Number(datosVista.horaApertura.slice(0, 2)) * 60;
    const horaCierreMin = Number(datosVista.horaCierre.slice(0, 2)) * 60;
    const duracionMin = (new Date(sesion.fin).getTime() - new Date(sesion.inicio).getTime()) / 60000;
    const { inicioMin, finMin } = nuevoHorarioArrastrado(duracionMin, destino.inicioMin);
    if (inicioMin < horaAperturaMin || finMin > horaCierreMin) {
      showToastError('Fuera del horario del estudio');
      return;
    }

    // ⚠️ Auditoría 2026-09-25 (RES-7-a): el día es el del ESTUDIO (o el de la
    // columna, que es una fecha de calendario), nunca el del navegador: con el
    // navegador detrás de Madrid, mover una clase de las 10:00 la reprogramaba al
    // día anterior (y avisaba por email a las alumnas).
    const nuevoInicio = toISO(destino.dia, mmA(inicioMin));
    const nuevoFin = toISO(destino.dia, mmA(finMin));
    const nuevoSalaId = destino.salaId ?? sesion.salaId;
    // Por instante, no por texto: `toISO` da «…00.000Z» y la base de datos
    // «…00+00:00», así que comparar las cadenas nunca daba «no se ha movido».
    if (new Date(nuevoInicio).getTime() === new Date(sesion.inicio).getTime() && nuevoSalaId === sesion.salaId) return;
    if (sesionYaEmpezada(nuevoInicio)) { showToastError(MENSAJE_HORA_PASADA); return; }

    const conflicto = detectarConflictos(
      { salaId: nuevoSalaId, instructorId: sesion.instructorId, inicio: nuevoInicio, fin: nuevoFin },
      existentesSlot, sesionId,
    );
    if (hayConflicto(conflicto)) {
      showToastError(`No se puede: ${nombreSala(nuevoSalaId)} o ${nombreInstructor(sesion.instructorId)} ya tienen clase a esa hora`);
      return;
    }

    const apuntadas = cuantasApuntadas(sesionId);
    const enPlazaFija = cuantasPlazasFijasEnSlot(sesion);
    if (apuntadas > 0) {
      // Un desliz en un iPad no debe reprogramar una clase con gente apuntada
      // y avisarla por email sin confirmación previa — a diferencia del
      // formulario de editar (que ya tiene su propia pausa: el botón Guardar).
      setConfirmarArrastre({
        sesionId, nuevoSalaId, nuevoInicio, nuevoFin, apuntadas,
        plazasFijas: enPlazaFija,
        destinoTexto: destino.dia === diaEnEstudio(sesion.inicio) ? `a las ${mmA(inicioMin)}` : `al ${diaCorto(nuevoInicio)} a las ${mmA(inicioMin)}`,
      });
      return;
    }
    // Sin nadie apuntada no hay diálogo — pero con plaza fija en este slot el
    // aviso tiene que llegar igual, así que va en el toast.
    if (enPlazaFija > 0) showToast(avisoPlazaFijaNoSeMueve(enPlazaFija));
    void ejecutarMoverSesion(sesionId, nuevoSalaId, nuevoInicio, nuevoFin);
  }

  function moverEnElDia(sesionId: string, destino: { salaId: string; inicioMin: number }) {
    const s = sesionesEnriquecidas.find(x => x.id === sesionId);
    if (s) moverSesionA(sesionId, { dia: diaEnEstudio(s.inicio), inicioMin: destino.inicioMin, salaId: destino.salaId });
  }

  function moverAOtroDia(sesionId: string, columna: number) {
    const s = sesionesEnriquecidas.find(x => x.id === sesionId);
    const fecha = dias[columna];
    if (s && fecha) moverSesionA(sesionId, { dia: localDate(fecha), inicioMin: minutosEnEstudio(s.inicio) });
  }

  // Tocar un hueco de la rejilla: «Nueva clase» con el día, la hora (y la sala,
  // en el Día) ya puestos.
  function crearEnElDia(destino: { salaId: string; inicioMin: number }) {
    openNueva(localDate(diaSeleccionado), mmA(destino.inicioMin), destino.salaId);
  }
  function crearEnLaSemana(columna: number, hora: number) {
    const fecha = dias[columna];
    if (fecha) openNueva(localDate(fecha), mmA(hora * 60));
  }

  // ── La fecha de la cabecera (se toca para elegir otro día) ────────────────────
  // En el Día del móvil, la tira ya dice qué día es: la fecha dice el mes
  // («Octubre»), como en la maqueta, y así cabe en la fila con Día · Semana · Horario.
  const etiquetaFecha = vista === 'semana' ? rangoCorto(semana, addDays(semana, 6))
    : enMovil ? capitalizarPrimera(FORMATO_MES_LARGO.format(diaSeleccionado))
    : capitalizarPrimera(diaCorto(diaSeleccionado));
  // Los días con clase, para el punto del selector de fecha (todo el estudio; la
  // instructora, solo los suyos — igual que el buscador).
  const diasConClase = useMemo(() => new Set(
    sesiones.filter(s => !s.cancelada && (!esInstructorTop || (!!yoTop && s.instructorId === yoTop.id))).map(s => diaEnEstudio(s.inicio)),
  ), [sesiones, esInstructorTop, yoTop]);

  // ── Dónde va la ficha de la clase (decisión 5) ───────────────────────────────
  // Al lado de la rejilla, sin taparla, si hay sitio: el Día cabe con la ficha
  // desde 1180 px (un iPad en horizontal); la Semana, desde 1440. Si no, en un
  // cajón por encima, y en el móvil, en una hoja desde abajo.
  const fichaAlLadoDia = useCoincideMedio('(min-width: 1180px)');
  const fichaAlLadoSemana = useCoincideMedio('(min-width: 1440px)');
  const modoFicha: ModoFicha = enMovil ? 'hoja' : (vista === 'dia' ? fichaAlLadoDia : fichaAlLadoSemana) ? 'lateral' : 'cajon';

  // La columna de la izquierda (panel nuevo): fuera en Horario, sin clases, y
  // mientras la ficha de una clase va al lado (la rejilla no cabría).
  const columnaVisible = conColumna && vista !== 'horario' && !!datosVista && !sinNingunaClase && !(sesionId && modoFicha === 'lateral');
  const filasColumna = useMemo(() => {
    const tipos = new Map<string, FilaColumna>();
    const instr = new Map<string, FilaColumna>();
    if (!columnaVisible && !movil) return { tipos: [], instructoras: [] };
    for (const s of sesionesALaVista) {
      if (s.cancelada) continue;
      const d = datosPorSesionId.get(s.id);
      if (!d) continue;
      const t = tipos.get(d.tipo.id) ?? { id: d.tipo.id, nombre: d.tipo.nombre, color: d.tipo.color || 'var(--muted-foreground)', clases: 0, apagada: tiposApagados.has(d.tipo.id) };
      t.clases++;
      tipos.set(t.id, t);
      // RES-8: si la tarjeta no enseña su nombre, la columna tampoco.
      if (s.instructorId && d.instructor) {
        const i = instr.get(s.instructorId) ?? { id: s.instructorId, nombre: d.instructor.nombre, color: d.instructor.color || 'var(--muted-foreground)', clases: 0, apagada: instructoraApagada(s.instructorId, filtroInstructor, instructorasApagadas) };
        i.clases++;
        instr.set(i.id, i);
      }
    }
    const porNombre = (a: FilaColumna, b: FilaColumna) => a.nombre.localeCompare(b.nombre, 'es');
    return { tipos: [...tipos.values()].sort(porNombre), instructoras: [...instr.values()].sort(porNombre) };
  }, [columnaVisible, movil, sesionesALaVista, datosPorSesionId, tiposApagados, instructorasApagadas, filtroInstructor]);

  // Las herramientas de la cabecera llevan su nombre si caben (con el menú
  // lateral, desde unos 1400 px); si no, solo el icono, con el nombre al pasar.
  const herramientasConNombre = useCoincideMedio('(min-width: 1400px)');
  // La semana con tarjetas de dos líneas si hay ancho; si no (un iPad en
  // vertical), de tres: hora y plazas, clase, y quién la da.
  const semanaAncha = useCoincideMedio('(min-width: 1180px)');

  // El orden de ‹ ›: el de la vista, por hora y por sala.
  const ordenSalas = useMemo(() => new Map((datosVista?.salas ?? []).map((x, i) => [x.id, i])), [datosVista]);
  const ordenClases = useMemo(() => [...sesionesALaVista]
    .sort((a, b) => a.inicio.localeCompare(b.inicio) || (ordenSalas.get(a.salaId) ?? 0) - (ordenSalas.get(b.salaId) ?? 0))
    .map(s => s.id), [sesionesALaVista, ordenSalas]);

  // El modo mostrador: en el Día de hoy, con la ficha al lado, la clase de ahora
  // se abre sola (lib/calendario/mostrador.ts). Ajuste en render, no efecto: con
  // efecto se pintaba un instante la rejilla sin ficha.
  //
  // Sigue al reloj mientras nadie la toque: acaba una clase y pasa a la
  // siguiente. Y cuenta solo las clases que siguen vivas en el contexto, que se
  // entera antes que `datosVista`: si no, al cancelar o borrar la clase de ahora
  // se volvía a abrir esa misma (y tras borrarla, la ficha apuntaba a una clase
  // que ya no existe y el mostrador dejaba de abrirse).
  const esHoyEnDia = vista === 'dia' && localDate(diaSeleccionado) === todayStr;
  const vivasEnContexto = useMemo(() => new Set(sesionesEnriquecidas.filter(s => !s.cancelada).map(s => s.id)), [sesionesEnriquecidas]);
  const claseDeAhora = esHoyEnDia && modoFicha === 'lateral'
    ? claseDelMostrador(sesionesALaVista.filter(s => vivasEnContexto.has(s.id)), now) : null;
  if (claseDeAhora && !fichaCerradaAMano && !modoSeleccion
    && (sesionId === null || (abiertaSola && sesionId !== claseDeAhora))) {
    setSesionId(claseDeAhora);
    setAbiertaSola(true);
  }
  if (abiertaSola && sesionId !== null && (!esHoyEnDia || modoFicha !== 'lateral' || claseDeAhora === null)) {
    setSesionId(null);
    setAbiertaSola(false);
  }

  // ── La Semana por franjas ────────────────────────────────────────────────────
  const clasesFranjas = useMemo<ClaseEnFranja[]>(() => (vista !== 'semana' ? [] : sesionesALaVista.map(s => ({
    id: s.id,
    dia: columnaPorFecha.get(diaEnEstudio(s.inicio)) ?? 0,
    inicioMin: minutosEnEstudio(s.inicio),
    orden: ordenSalas.get(s.salaId) ?? 0,
  }))), [vista, sesionesALaVista, columnaPorFecha, ordenSalas]);
  const resumenDelDia = useCallback((dia: number) => {
    const ids = new Set(clasesFranjas.filter(c => c.dia === dia).map(c => c.id));
    const r = resumenDeVista(clasesParaResumen.filter(c => ids.has(c.id)));
    return { clases: r.clases, ocupacion: r.ocupacion };
  }, [clasesFranjas, clasesParaResumen]);

  function cerrarFicha() {
    const id = sesionId;
    // Al cerrar desde dentro (× o Esc con el teclado), el foco vuelve a su
    // tarjeta: si no, se quedaba en el aire y había que empezar a tabular otra vez.
    const desdeDentro = modoFicha === 'lateral' && !!document.activeElement?.closest('[data-testid="ficha-clase"]');
    setSesionId(null);
    setAbiertaSola(false);
    if (esHoyEnDia) setFichaCerradaAMano(true);
    if (desdeDentro && id) {
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[role="button"][data-sesion-id="${CSS.escape(id)}"]`)?.focus());
    }
  }
  // Tocar una clase: en «Seleccionar varias» la marca; si no, abre su ficha (o la cierra si ya estaba abierta).
  function abrirClase(id: string) {
    if (modoSeleccion) { alternarMarcada(id); return; }
    if (sesionId === id) { cerrarFicha(); return; }
    setSesionId(id);
    setAbiertaSola(false);
    setPestanaPanel('clientas');
    // Al lado, la ficha va detrás de todas las tarjetas en el orden del
    // teclado: el foco salta a su título, o quien va con el teclado tendría que
    // tabular por todas las clases que quedan para llegar a ella. (El cajón y la
    // hoja son diálogos y ya se llevan el foco.)
    if (modoFicha === 'lateral') {
      requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-testid="ficha-clase"] h2')?.focus({ preventScroll: true }));
    }
  }

  // ── Panel lateral: sesión seleccionada, vista de rol ────────────────────────
  const sesionVista = datosVista?.sesiones.find(s => s.id === sesionId) ?? null;
  const estadoVista = sesionVista ? (estadoPorSesion.get(sesionVista.id) ?? 'PROGRAMADA') : 'PROGRAMADA';

  const nombreClientaResolver = useCallback((socioId: string) => {
    const s = socios.find(x => x.id === socioId);
    return s ? `${s.nombre} ${s.apellidos}` : 'Cliente';
  }, [socios]);

  // ── Ficha clínica / semáforo / IA (sin cambios de fondo, solo reubicados) ──
  const rolCalendario = useRol();
  const verFichaClinica = puedeVerFichaClinica(rolCalendario);
  const verSemaforo = puedeVerSemaforo(rolCalendario);
  const { condicionesSalud, respuestasSesion, registrarRespuestaSesion, cargarFichaClienta, notasInternas, datosIncompletos } = useStudio();

  // ⚠️ Aquí no es solo que la lista se vea vacía. `registrarRespuestaSesion`
  // decide UPDATE vs INSERT buscando en `respuestasSesion`, y con la lista
  // siempre vacía (#1375 la sacó del arranque y nadie escribió la carga) nunca
  // encuentra la respuesta previa: SIEMPRE inserta. La tabla no tiene índice
  // único, así que corregir la respuesta de una alumna añadía una fila más en
  // vez de corregir la que había.
  useEffect(() => { cargarFichaClienta(); }, [cargarFichaClienta]);
  const esInstructor = rolCalendario === 'INSTRUCTOR';
  const yo = instructores.find(i => i.authUserId === user?.id) ?? null;
  const esPropiaClase = sesionActual ? (!esInstructor || (!!yo && sesionActual.instructorId === yo.id)) : false;

  // Piloto de validación de captura por voz (ver lib/piloto-ficha-viva.ts) —
  // gateado a las instructoras del piloto, no visible al resto.
  const enPiloto = enPilotoVoz(yo?.id);
  const [notaVozSocioId, setNotaVozSocioId] = useState<string | null>(null);
  // (El reset de `notaVozSocioId` al cambiar de sesión vive más abajo, junto al
  // del panel de preparación con IA: los dos vigilaban `sesionId` por separado
  // y ahora son un único ajuste en render.)

  const condicionesPorSocio = useMemo(() => {
    const m = new Map<string, typeof condicionesSalud>();
    if (!verFichaClinica) return m;
    for (const c of condicionesSalud) {
      const arr = m.get(c.socioId) ?? [];
      arr.push(c);
      m.set(c.socioId, arr);
    }
    return m;
  }, [condicionesSalud, verFichaClinica]);

  const nivelSemaforoPorSocio = useMemo(() => {
    const m = new Map<string, ReturnType<typeof semaforo>>();
    if (!verSemaforo) return m;
    const grupos = new Map<string, typeof condicionesSalud>();
    for (const c of condicionesSalud) {
      const arr = grupos.get(c.socioId) ?? [];
      arr.push(c);
      grupos.set(c.socioId, arr);
    }
    for (const [socioId, conds] of grupos) m.set(socioId, semaforo(conds));
    return m;
  }, [condicionesSalud, verSemaforo]);

  const semaforoServidor = useSemaforoServidor(rolCalendario);
  const semaforoParaMostrar = semaforoDesdeServidor(rolCalendario) ? semaforoServidor : nivelSemaforoPorSocio;

  const alertasClase = useMemo(() => {
    if (!verFichaClinica) return [] as string[];
    return reservasActuales
      .filter(r => r.estado === 'CONFIRMADA' || r.estado === 'ASISTIDA')
      .map(r => {
        const conds = condicionesPorSocio.get(r.socioId);
        if (!conds || !r.socio) return null;
        return alertaPreClase(r.socio.nombre, conds, now);
      })
      .filter((a): a is string => a !== null);
    // now (no hoyRef, ver comentario abajo) entra por su string de día: pasar
    // el objeto Date entero recalcularía esto en cada render sin motivo, ya
    // que `now` es una instancia nueva cada vez aunque sea el mismo día.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reservasActuales, condicionesPorSocio, verFichaClinica, todayStr]);

  // ── Lo que se ve de cada alumna en la lista (P3.11, `TARJETA_CLASE`) ──────
  // Apagado, o sin nada guardado, es lo de siempre (`TARJETA_DE_SERIE`): solo el
  // punto de color para quien tiene `verSemaforo`. Todo sale de lo que ESTE rol
  // ya tiene cargado: no se pide nada nuevo. Lo de salud lo acota además
  // `saludVisible` (sin la ficha clínica no hay «adaptar», diga lo que diga lo
  // guardado), y las condiciones solo le llegan a la propietaria (RLS).
  const tarjetaEncendida = useInterruptor('tarjetaClase', studio?.id);
  const tarjeta = useMemo(
    () => (tarjetaEncendida ? tarjetaClaseDe(studio?.tarjetaClase) : TARJETA_DE_SERIE),
    [tarjetaEncendida, studio?.tarjetaClase],
  );
  const saludFila = saludVisible(tarjeta, { verSemaforo, verFichaClinica });
  // La primera reserva de cada una en todo el histórico: solo si se pide, y
  // solo con el histórico ENTERO (antes de cargar, o con una página de reservas
  // o de clases que no llegó, todas parecerían nuevas).
  const historialEntero = dataLoaded && !datosIncompletos.includes('reservas') && !datosIncompletos.includes('sesiones');
  const primeraReservaPorSocia = useMemo(
    () => (tarjeta.primeraVez && historialEntero ? hechosDeAsistencia(reservas, sesiones, new Date(0)) : null),
    [tarjeta.primeraVez, historialEntero, reservas, sesiones],
  );
  const notaFijadaDe = useMemo(
    () => (tarjeta.notaFijada ? notaFijadaPorSocia(notasInternas) : new Map<string, string>()),
    [tarjeta.notaFijada, notasInternas],
  );
  // Empezada y terminada, como booleanos: `now` cambia en cada render y la lista
  // no se recalcula por eso, solo cuando cruza el inicio o el fin.
  // (Por instante, no comparando cadenas: la base devuelve `+00:00`, no `Z`.)
  const claseEmpezadaTarjeta = sesionActual ? sesionYaEmpezada(sesionActual.inicio, now) : false;
  const claseTerminadaTarjeta = sesionActual ? sesionYaEmpezada(sesionActual.fin, now) : false;
  const piezasPorReserva = useMemo(() => {
    const m = new Map<string, Pieza[]>();
    if (!tarjetaEncendida || !sesionActual) return m;
    const fichas = new Map(socios.map(x => [x.id, x]));
    const diaClase = diaEnEstudio(sesionActual.inicio);
    for (const r of reservasActuales) {
      if (!r.socioId) continue;
      const ficha = fichas.get(r.socioId);
      const marca = tarjeta.conQueViene ? marcaReserva(r, recuperaciones) : null;
      m.set(r.id, piezasDeTarjeta(tarjeta, {
        estado: r.estado,
        claseEmpezada: claseEmpezadaTarjeta,
        claseTerminada: claseTerminadaTarjeta,
        conQueViene: tarjeta.conQueViene
          ? conQueVieneFila({
            marca: marca === 'fija' || marca === 'recuperacion' ? marca : null,
            // La clase suelta del mostrador lleva el id de la reserva (`crearReservaMostrador`).
            claseSuelta: suscripciones.some(x => x.id === `sus-suelta-${r.id}`),
            cobertura: coberturaDeClase({ socioId: r.socioId, suscripciones, planesTarifa, hoyISO: todayStr, tipoClaseId: sesionActual.tipoClaseId, precioClaseSuelta: null, diaClaseISO: hoyEnEstudio(new Date(sesionActual.inicio)) }),
            pagoCon: pagoConocido(r.bonoSuscripcionId, suscripciones, planesTarifa, todayStr, sesionActual.tipoClaseId),
            bonoAgotado: bonoAgotadoQueCubre({ socioId: r.socioId, suscripciones, planesTarifa, hoyISO: todayStr, tipoClaseId: sesionActual.tipoClaseId }),
          })
          : null,
        confirmacionPedidaEn: r.confirmacionPedidaEn,
        confirmadoEn: r.confirmadoEn,
        cumpleanos: tarjeta.cumpleanos ? textoCumpleanos(ficha?.cumpleMmDd, diaClase, todayStr) : null,
        notaFijada: notaFijadaDe.get(r.socioId) ?? null,
        primeraVez: tarjeta.primeraVez && esPrimeraVez({
          historialCargado: primeraReservaPorSocia !== null,
          historialPrevio: ficha ? tieneHistorialPrevio(ficha) : null,
          primeraReserva: primeraReservaPorSocia?.get(r.socioId)?.primeraReserva ?? null,
          inicioClase: sesionActual.inicio,
        }),
        adaptacion: saludFila.adaptar ? adaptacionPreClase(condicionesPorSocio.get(r.socioId) ?? [], new Date(`${todayStr}T12:00:00Z`)) : null,
      }, { verSemaforo, verFichaClinica }));
    }
    return m;
  }, [tarjetaEncendida, tarjeta, sesionActual, reservasActuales, socios, suscripciones, planesTarifa, recuperaciones, notaFijadaDe,
    primeraReservaPorSocia, saludFila.adaptar, condicionesPorSocio, todayStr, claseEmpezadaTarjeta, claseTerminadaTarjeta, verSemaforo, verFichaClinica]);

  const respuestaPorSocio = useMemo(() => {
    const m = new Map<string, (typeof respuestasSesion)[number]>();
    if (!sesionActual) return m;
    for (const r of respuestasSesion) {
      if (r.sesionId === sesionActual.id) m.set(r.socioId, r);
    }
    return m;
  }, [respuestasSesion, sesionActual]);

  const [prepIA, setPrepIA] = useState<{ resumen: string; evitar: string[]; variantes: string[] } | null>(null);
  // El id de la clase cuya preparación está en vuelo, no un booleano: si la
  // ficha cambia de clase antes de que responda la IA, la nueva no debe salir
  // «Preparando…» ni recibir la preparación (datos de salud) de la anterior.
  const [prepIAEnVuelo, setPrepIAEnVuelo] = useState<string | null>(null);
  const sesionVivaRef = useRef(sesionId);
  useEffect(() => { sesionVivaRef.current = sesionId; }, [sesionId]);
  const [prepIAError, setPrepIAError] = useState(false);
  // «Añadir» a una clienta o una plaza vendida por ClassPass/USC/Wellhub (solo
  // las plataformas activadas en Conexiones). Lo que se escribe en el buscador
  // vive en `AnadirAClase`, que se reinicia al cambiar de clase (`key`).
  const plataformasActivas = usePlataformasActivas();

  // Al cambiar de sesión (o cerrar el drawer) se limpia todo lo que colgaba de
  // la anterior: el socio de la nota de voz y el panel de preparación con IA.
  //
  // Se ajusta DURANTE EL RENDER en vez de en dos `useEffect`, que es lo que
  // documenta React para "resetear estado cuando cambia una prop". Con efecto,
  // el usuario veía un frame con los datos de la sesión ANTERIOR ya pintados y
  // el reset llegaba en un segundo render. Así React descarta el render en
  // curso y vuelve a renderizar antes de tocar el DOM: nunca se pinta.
  // De paso, los dos efectos que vigilaban `sesionId` por separado pasan a ser
  // uno solo.
  const [sesionIdPrevia, setSesionIdPrevia] = useState(sesionId);
  if (sesionId !== sesionIdPrevia) {
    setSesionIdPrevia(sesionId);
    setNotaVozSocioId(null);
    setPrepIA(null);
    setPrepIAError(false);
  }

  async function prepararClaseIA() {
    if (!sesionActual) return;
    const id = sesionActual.id;
    setPrepIAEnVuelo(id);
    setPrepIA(null);
    setPrepIAError(false);
    try {
      const resumen = resumenSaludClase(
        reservasActuales.filter(r => r.estado === 'CONFIRMADA' || r.estado === 'ASISTIDA').map(r => condicionesPorSocio.get(r.socioId) ?? []),
      );
      const res = await fetch('/api/ai/ficha-clinica-clase', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
        // La clase va con el resumen: una instructora solo puede prepararla si
        // la imparte ella (lo comprueba el servidor).
        body: JSON.stringify({ ...resumen, sesionId: sesionActual.id }),
      });
      const data = res.ok ? await res.json() : null;
      if (sesionVivaRef.current !== id) return;
      if (!data) { setPrepIAError(true); return; }
      setPrepIA(data);
    } catch {
      if (sesionVivaRef.current === id) setPrepIAError(true);
    } finally {
      setPrepIAEnVuelo(v => (v === id ? null : v));
    }
  }

  const sociosDisponibles = useMemo(() => {
    const sociosEnClase = new Set(reservasActuales.filter(r => r.estado !== 'CANCELADA').map(r => r.socioId));
    return socios.filter(s => s.activo && !sociosEnClase.has(s.id));
  }, [reservasActuales, socios]);

  const spotsActuales = sesionActual ? spots.filter(sp => sp.salaId === sesionActual.salaId) : [];

  const eventosHistorial = useMemo(() => {
    if (!datosVista || !sesionId) return [];
    const nombrePorId = new Map(datosVista.instructores.map(i => [i.id, i.nombre]));
    const desdeSesion = datosVista.sustituciones.filter(s => s.sesionId === sesionId);
    return historialSustituciones(desdeSesion, id => nombrePorId.get(id) ?? null);
  }, [datosVista, sesionId]);

  // ── La ficha de la clase abierta ─────────────────────────────────────────────
  // Todo lo que hacía el panel de antes sigue aquí (inventario del 1-oct-2026);
  // cambia el orden: lo principal del momento arriba, lo demás en su ⋯.
  const tarjetaActual = sesionId ? tarjetasPorId.get(sesionId) ?? null : null;
  const empezadaActual = sesionActual ? sesionYaEmpezada(sesionActual.inicio, now) : false;
  const terminadaActual = sesionActual ? now.getTime() >= new Date(sesionActual.fin).getTime() : false;
  // Una clase cancelada no pide nada: ni plazas que ofrecer o ajustar, ni
  // sustituta, ni volver a cancelarla.
  const canceladaActual = !!sesionActual?.cancelada;
  const vivaActual = !terminadaActual && !canceladaActual;
  // Por qué «cancelar la serie desde aquí» no incluye esta clase, si no la incluye.
  const sinEstaEnLaSerie = empezadaActual ? 'esta ya ha empezado y se queda' : canceladaActual ? 'esta ya está cancelada' : null;
  const enEsperaActual = reservasActuales.filter(r => r.estado === 'LISTA_ESPERA').length;
  const salaActual = sesionActual ? salas.find(x => x.id === sesionActual.salaId) ?? null : null;
  const sobreaforoActual = !!salaActual && !!sesionActual && sesionActual.aforoMaximo > salaActual.capacidad;
  const vecinasActual = vecinas(ordenClases, sesionId);
  const apuntadasActual = sesionActual?.confirmadas ?? 0;
  const ofrecerActual = !!sesionActual && vivaActual && quedaPlazaPorOfrecer({
    reservas: reservasActuales, apuntadas: apuntadasActual, aforoMaximo: sesionActual.aforoMaximo, ahoraMs: now.getTime(),
  });

  const menuClase: AccionMenu[] = !sesionActual || !esPropiaClase ? [] : [
    ...(!canceladaActual ? [{
      texto: 'Editar esta clase', icono: Pencil, onClick: openEdit,
      desactivada: empezadaActual, nota: empezadaActual ? MENSAJE_CLASE_YA_EMPEZADA : 'Hora, sala, instructor, plazas o notas',
    }] : []),
    { texto: 'Duplicar', icono: Copy, onClick: () => openDuplicar(sesionActual), nota: 'La misma clase, la semana que viene' },
    ...(!canceladaActual ? [
      {
        texto: 'Buscar sustituta', icono: UserCheck, onClick: () => setSustitutaPara(sesionActual.id),
        desactivada: empezadaActual, nota: empezadaActual ? MENSAJE_CLASE_YA_EMPEZADA : 'Su instructor no puede darla',
      },
      { texto: 'Anotar incidencia de sala', icono: Wrench, onClick: () => abrirIncidencia(sesionActual.id), nota: 'Una nota para el equipo; no avisa a nadie' },
    ] : []),
    ...(sesionActual.serieId ? [
      {
        texto: 'Duplicar serie', icono: Copy, onClick: () => openDuplicarSerie(sesionActual), separar: true, dentro: true,
        seccion: horario ? textoRepeticion(sesionActual.inicio, sesionActual.serieId, horario, iniciosDeLaSerie) : 'La serie',
        nota: 'Lo que queda de la serie, desde su última clase',
      },
      ...(!esInstructor ? [{
        texto: 'Renovar serie', icono: RefreshCw, dentro: true, nota: 'La misma clase, más semanas',
        onClick: () => {
          const { dow, hora, minuto } = franjaLocalDe(sesionActual.inicio);
          setRenovarSerieDe({
            serieId: sesionActual.serieId!,
            nombre: nombreSerie(
              { diaSemana: dow, hora: `${String(hora).padStart(2, '0')}:${String(minuto).padStart(2, '0')}`, salaId: sesionActual.salaId, tipoClaseId: sesionActual.tipoClaseId },
              id => tiposClase.find(t => t.id === id)?.nombre,
              id => salas.find(x => x.id === id)?.nombre,
            ),
          });
        },
      }] : []),
      // Con una sola clase viva por delante haría lo mismo que «Cancelar esta
      // clase». Fuera del rol INSTRUCTOR: la RLS le deja tocar solo sus propias
      // clases, y un lote sobre la serie podría cancelar media y decir que fue bien.
      // Con esta ya empezada o ya cancelada, el lote no la incluye
      // (`sesionesSerieRestantes` va sin ellas), y el texto tiene que decirlo.
      ...(sesionesSerieRestantes.length > (sinEstaEnLaSerie ? 0 : 1) && !esInstructor ? [{
        texto: sinEstaEnLaSerie ? 'Cancelar las siguientes' : 'Cancelar esta y las siguientes', icono: Ban, dentro: true, peligro: true,
        onClick: () => setCancelarSerieDesdeId(sesionId),
        nota: sinEstaEnLaSerie
          ? `${sesionesSerieRestantes.length === 1 ? 'La próxima' : `Las ${sesionesSerieRestantes.length} próximas`}; ${sinEstaEnLaSerie}`
          : `${sesionesSerieRestantes.length} clases; las de antes no se tocan`,
      }] : []),
      // Solo si por delante de esta quedan clases sin dar.
      ...(todaLaSerie.length > sesionesSerieRestantes.length && primeraPorDarId !== sesionId && !esInstructor ? [{
        texto: 'Cancelar toda la serie', icono: Ban, dentro: true, peligro: true,
        onClick: () => setCancelarSerieDesdeId(primeraPorDarId),
        nota: `${todaLaSerie.length} clases por dar; las ya dadas no se tocan`,
      }] : []),
    ] as AccionMenu[] : []),
    ...(!empezadaActual ? [
      ...(!canceladaActual ? [{
        texto: 'Cancelar esta clase', icono: Ban, peligro: true, separar: true, onClick: () => setConfirmCancelar(true),
        nota: apuntadasActual > 0 ? `Avisa a ${apuntadasActual === 1 ? 'la apuntada' : `las ${apuntadasActual} apuntadas`}` : 'No tiene clientes apuntados',
      }] : []),
      ...(!esInstructor ? [{ texto: 'Eliminar', icono: Trash2, peligro: true, separar: canceladaActual, onClick: () => setConfirmEliminar(true), nota: 'Solo si la creaste por error' }] : []),
    ] as AccionMenu[] : []),
  ];

  // Las cifras de la lista, las mismas que ve la instructora (`lib/asistencia/lista-clase.ts`).
  const cifrasListaActual = contadoresDeReservas(reservasActuales);
  const estadoFicha = sesionActual ? estadoDeFicha({
    estado: estadoVista, inicio: sesionActual.inicio, fin: sesionActual.fin,
    marca: tarjetaActual?.marca ?? { aviso: null, extra: null },
    apuntadas: apuntadasActual, enLista: cifrasListaActual.reservas, asistidas: cifrasListaActual.vinieron,
    sinComprobar: cifrasListaActual.sinComprobar, noVinieron: cifrasListaActual.noVinieron,
    sinMarcar: reservasActuales.filter(r => r.estado === 'CONFIRMADA' && !r.checkInEn).length,
    aforo: sesionActual.aforoMaximo, enEspera: enEsperaActual,
  }, now) : null;

  const explicacionFicha = !sesionActual ? null
    : estadoVista === 'SIN_INSTRUCTORA' && !terminadaActual ? porQueSinCubrir({
      instructora: sesionActual.instructor.nombre === '?' ? null : sesionActual.instructor.nombre,
      ausencia: sesionVista?.ausencia ?? null,
      instructoraInactiva: !!sesionVista?.instructoraInactiva,
      motivoBaja: sesionVista?.motivoBaja ?? null,
      sustitucionAbierta: !!sesionVista?.sustitucionAbierta,
    })
    : estadoVista === 'INCIDENCIA' ? sesionActual.incidenciaTexto ?? null
    : estadoVista === 'CONFLICTO' ? 'La sala o el instructor ya tienen otra clase a esa hora.'
    : null;

  const BOTON_PRINCIPAL = 'inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 text-[14px] font-semibold text-brand-foreground transition-[filter] hover:brightness-95 disabled:opacity-50';
  const BOTON_SECUNDARIO = 'inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 text-[14px] font-semibold text-foreground transition-colors hover:bg-muted';
  const floja = sesionVista?.floja ?? null;
  // ── Sustituta (PR4 del rediseño): la caja de la ficha y sus acciones ───────
  // Se enseña en una clase sin cubrir, en una con búsqueda abierta, o cuando se
  // ha pedido desde su «⋯» («Buscar sustituta» de una clase CON instructora).
  if (sustitutaPara && sustitutaPara !== sesionId) setSustitutaPara(null);
  const mostrarSustituta = !!sesionActual && esPropiaClase && !empezadaActual && !canceladaActual
    && (estadoVista === 'SIN_INSTRUCTORA' || sustitutaPara === sesionActual.id || !!sesionVista?.sustitucionId);
  const datosSustitutaActual = datosSustituta && datosSustituta.sesionId === sesionId ? datosSustituta.datos : null;
  // Se pide SOLO cuando la caja se pinta: sin búsqueda abierta, la lectura
  // calcula el orden con `rankear_candidatas`, y eso no se hace por abrir una clase cualquiera.
  useEffect(() => {
    if (!mostrarSustituta || !sesionId) return;
    let vivo = true;
    void (async () => {
      try {
        const res = await fetch(`/api/sustituciones/clase?sesionId=${encodeURIComponent(sesionId)}`, { headers: await authHeader() });
        const data = await res.json().catch(() => null) as (DatosSustitutaClase & { error?: string }) | null;
        if (!vivo) return;
        if (!res.ok || !data) { setErrorSustituta(data?.error ?? 'No se ha podido ver quién puede darla. Vuelve a intentarlo.'); return; }
        setErrorSustituta(null);
        setDatosSustituta({ sesionId, datos: data });
      } catch {
        if (vivo) setErrorSustituta('No se ha podido ver quién puede darla. Revisa la conexión.');
      }
    })();
    return () => { vivo = false; };
  }, [mostrarSustituta, sesionId, recargaSustituta]);

  // Del equipo, las que podrían darla de verdad (lo que filtraba el diálogo de
  // antes): imparten, no están ausentes ese día y no tienen otra clase a esa
  // hora. `confirmar_sustitucion` no mira ausencias; esto sí.
  const opcionesSustituta = useMemo(() => {
    if (!sesionActual) return [];
    return instructoresActivos
      .filter(i => i.id !== sesionActual.instructorId
        && !ausenciaEnFecha(ausencias, i.id, sesionActual.inicio)
        && !sesiones.some(x => !x.cancelada && x.id !== sesionActual.id && x.instructorId === i.id
          && x.inicio < sesionActual.fin && sesionActual.inicio < x.fin))
      .map(i => ({ id: i.id, nombre: i.nombre, telefono: i.telefono ?? null }));
  }, [sesionActual, instructoresActivos, ausencias, sesiones]);

  async function pedirSustituciones(metodo: 'POST' | 'PATCH', cuerpo: Record<string, unknown>) {
    const res = await fetch('/api/sustituciones', {
      method: metodo,
      headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
      body: JSON.stringify(cuerpo),
    }).catch(() => null);
    const data = await res?.json().catch(() => null) as Record<string, unknown> | null;
    return { ok: !!res?.ok, data, error: typeof data?.error === 'string' ? data.error : null };
  }
  // Una acción a la vez; al terminar se relee la caja y la rejilla (la marca de
  // la clase cambia: buscando, espera tu visto bueno, cubierta…).
  async function enSustituta(accion: () => Promise<void>) {
    if (ocupadoSustituta) return;
    setOcupadoSustituta(true);
    try { await accion(); } finally {
      setOcupadoSustituta(false);
      setRecargaSustituta(n => n + 1);
      void refrescarVista();
    }
  }
  function buscarSustituta() {
    if (!sesionActual) return;
    const id = sesionActual.id;
    void enSustituta(async () => {
      const r = await pedirSustituciones('POST', { sesionId: id });
      if (!r.ok) { showToastError(r.error ?? 'No se ha podido empezar a buscar. Inténtalo otra vez.'); return; }
      const sust = r.data?.sustitucion as { estado?: string } | undefined;
      if (r.data?.yaExistia && sust?.estado === 'confirmada') {
        showToastError('A esta clase ya la cubrió una sustituta: para cambiar quién la da, edita la clase');
        return;
      }
      showToast(sust?.estado === 'contactando' ? 'Buscando sustituta: avisada la que mejor encaja'
        : sust?.estado === 'agotada' ? 'No hay a quién avisar: asígnala tú'
        : 'Búsqueda abierta: dale el visto bueno para avisar a la primera');
    });
  }
  function avisarCandidata(instructorId: string) {
    const sustitucionId = datosSustitutaActual?.sustitucion?.id;
    if (!sustitucionId) return;
    void enSustituta(async () => {
      const r = await pedirSustituciones('PATCH', { action: 'contactar', sustitucionId, instructorId });
      if (r.ok) showToast(`Avisada ${nombreInstructor(instructorId)}`);
      else showToastError(r.error ?? 'No se ha podido avisarla. Inténtalo otra vez.');
    });
  }
  function volverABuscar() {
    const sustitucionId = datosSustitutaActual?.sustitucion?.id;
    if (!sustitucionId) return;
    void enSustituta(async () => {
      const r = await pedirSustituciones('PATCH', { action: 'recalcular', sustitucionId });
      if (!r.ok) showToastError(r.error ?? 'No se ha podido volver a buscar. Inténtalo otra vez.');
    });
  }
  function descartarBusqueda() {
    const sustitucionId = datosSustitutaActual?.sustitucion?.id;
    if (!sustitucionId) return;
    void enSustituta(async () => {
      const r = await pedirSustituciones('PATCH', { action: 'descartar', sustitucionId });
      if (!r.ok) { showToastError(r.error ?? 'No se ha podido parar la búsqueda.'); return; }
      showToast('Búsqueda parada');
      setSustitutaPara(null);
    });
  }
  // «¿Ya sabes quién la da?»: siempre por el POST con `asignarA` (el servidor
  // decide si abre la baja o confirma sobre la que ya había).
  function asignarDirecta(instructorId: string, avisarClientas: boolean) {
    if (!sesionActual) return;
    const id = sesionActual.id;
    const apuntadas = apuntadasActual;
    void enSustituta(async () => {
      const r = await pedirSustituciones('POST', { sesionId: id, asignarA: instructorId, avisar: avisarClientas });
      if (!r.ok) { showToastError(r.error ?? 'No se ha podido asignar la clase. Sigue como estaba.'); return; }
      const alumnas = r.data?.alumnas as { avisadas?: number; total?: number; skipped?: boolean; desactivado?: boolean } | null | undefined;
      // `desactivado` llega con total 0 (el servidor ni las cuenta): se mira
      // antes que el total, o el «no se las ha avisado» no salía nunca.
      const sobreClientas = !alumnas || alumnas.skipped ? ''
        : alumnas.desactivado ? (apuntadas > 0 ? ' · sin avisar a los clientes (el aviso está apagado en Sustituciones)' : '')
        : (alumnas.total ?? 0) > 0 ? ` · avisadas ${alumnas.avisadas ?? 0} de ${alumnas.total} clientes` : '';
      showToast(`Clase cubierta con ${nombreInstructor(instructorId)}${sobreClientas}`);
      setSustitutaPara(null);
    });
  }

  const principalFicha = !sesionActual || !esPropiaClase ? null : (
    <>
      {mostrarSustituta && (
        <SustitutaDeClase
          datos={datosSustitutaActual}
          cargando={!datosSustitutaActual && !errorSustituta}
          error={errorSustituta}
          opciones={opcionesSustituta}
          apuntadas={apuntadasActual}
          avisoClientasApagado={studio?.avisarAlumnas === false}
          mensajeWhatsApp={o => o.telefono
            ? enlaceWhatsApp(o.telefono, `Hola! ¿Podrías cubrir la clase de ${sesionActual.tipoClase.nombre} el ${diaCorto(sesionActual.inicio)} a las ${horaEstudio(sesionActual.inicio)}? Avísame si puedes 🙏`)
            : null}
          ocupado={ocupadoSustituta}
          nombreDe={nombreInstructor}
          onBuscar={buscarSustituta}
          onAvisar={avisarCandidata}
          onVolverABuscar={volverABuscar}
          onDescartar={descartarBusqueda}
          onAsignar={asignarDirecta}
        />
      )}
      {estadoVista === 'INCIDENCIA' && (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={BOTON_PRINCIPAL} onClick={() => void ejecutarResolverIncidencia(sesionActual.id)}>Resolver</button>
          <button type="button" className={BOTON_SECUNDARIO} onClick={() => abrirIncidencia(sesionActual.id)}>Cambiar la nota</button>
        </div>
      )}
      {estadoVista === 'CONFLICTO' && !empezadaActual && (
        <button type="button" className={BOTON_PRINCIPAL} onClick={openEdit}>Cambiar la hora o la sala</button>
      )}
      {ofrecerActual && (
        <button type="button" className={BOTON_SECUNDARIO} onClick={() => setDialogoAccion({ tipo: 'OFRECER', sesionId: sesionActual.id })}>
          Ofrecer la plaza libre a la lista de espera
        </button>
      )}
      {vivaActual && sobreaforoActual && salaActual && (
        <button type="button" className={BOTON_SECUNDARIO} onClick={() => setDialogoAccion({ tipo: 'AJUSTAR_AFORO', sesionId: sesionActual.id })}>
          Ajustar las plazas a {salaActual.capacidad} (las de la sala)
        </button>
      )}
      {vivaActual && floja && (
        <div className="rounded-xl bg-muted/60 px-3.5 py-3 text-[13px] text-foreground">
          <p className="flex items-start gap-2 text-pretty">
            <TrendingDown size={15} className="mt-0.5 shrink-0 text-warning" aria-hidden />
            <span>
              <b className="font-semibold">Va floja:</b> lleva {floja.reservasAhora} de {floja.aforo}, y a {floja.diasVista === 1 ? 'un día' : `${floja.diasVista} días`} suele llevar {floja.referenciaHabitual} ({floja.ocurrencias} semanas comparadas).
            </span>
          </p>
          {puedeVer(rolActual, '/centro-de-control') && (
            <Link href="/rendimiento?tab=oportunidades" className="mt-2 inline-flex items-center gap-1 text-[12.5px] font-semibold text-brand-medio hover:underline">
              Qué hacer, en Rendimiento<ArrowRight size={13} aria-hidden />
            </Link>
          )}
        </div>
      )}
    </>
  );
  const hayPrincipal = !!sesionActual && esPropiaClase && (
    mostrarSustituta || estadoVista === 'INCIDENCIA'
    || (estadoVista === 'CONFLICTO' && !empezadaActual)
    || ofrecerActual || (vivaActual && (sobreaforoActual || !!floja))
  );

  if (!mounted) return null;

  const cerradosSemana = columnasSemana.map(c => c.cerrado);
  const fichaAbierta = !!sesionActual && !!sesionId && (modoFicha === 'lateral' || !showForm);
  const fichaLateral = modoFicha === 'lateral' && fichaAbierta && vista !== 'horario';
  const puedeCrear = gestionaClientas || creaClasesPropias;
  const ficha = sesionActual && (
    <FichaClase
      modo={modoFicha}
      abierta={fichaAbierta && vista !== 'horario'}
      onCerrar={cerrarFicha}
      onTocar={abiertaSola ? () => setAbiertaSola(false) : undefined}
      titulo={sesionActual.tipoClase.nombre}
      color={sesionActual.tipoClase.color}
      cuando={`${capitalizarPrimera(diaCorto(sesionActual.inicio))} · ${horaEstudio(sesionActual.inicio)} – ${horaEstudio(sesionActual.fin)}`}
      donde={[
        salaActual?.nombre,
        sesionVista ? (datosPorSesionId.get(sesionVista.id)?.instructor?.nombre ?? 'Sin instructor')
          : sesionActual.instructor.nombre === '?' ? 'Sin instructor' : sesionActual.instructor.nombre,
      ].filter(Boolean).join(' · ')}
      repeticion={sesionActual.serieId ? textoRepeticion(sesionActual.inicio, sesionActual.serieId, horario, iniciosDeLaSerie) : null}
      pastilla={estadoFicha?.pastilla ?? null}
      cifra={estadoFicha?.cifra}
      explicacion={canceladaActual && !empezadaActual && puedeGestionarSede(rolActual) ? (
        <>
          {explicacionFicha}
          <ReabrirClase
            key={`reabrir-${sesionActual.id}`} sesionId={sesionActual.id}
            alReabrir={() => { resetDatosPilates(); refrescarVista(); showToast('Clase abierta de nuevo'); }}
            claseBoton={buttonVariants({ variant: 'outline', size: 'sm' })} clasePrincipal={buttonVariants({ size: 'sm' })}
          />
        </>
      ) : explicacionFicha}
      onAnterior={vecinasActual.anterior ? () => { setSesionId(vecinasActual.anterior); setAbiertaSola(false); setPestanaPanel('clientas'); } : undefined}
      onSiguiente={vecinasActual.siguiente ? () => { setSesionId(vecinasActual.siguiente); setAbiertaSola(false); setPestanaPanel('clientas'); } : undefined}
      menu={menuClase}
      pieMenu={empezadaActual && esPropiaClase ? 'Una clase que ya ha empezado no se cancela ni se borra: su asistencia es la historia de tus clientes.' : undefined}
      principal={hayPrincipal ? principalFicha : undefined}
      pestana={pestanaPanel}
      onPestana={setPestanaPanel}
      nClientas={reservasActuales.filter(r => r.estado !== 'CANCELADA' && r.estado !== 'LISTA_ESPERA').length}
      // Con TODAS las suyas: `reservasActuales` ya viene sin las canceladas y su contador salía siempre a 0.
      cifras={cifrasDeClase(sesionActual ? reservas.filter(r => r.sesionId === sesionActual.id) : [])}
      conPlazas={spotsActuales.length > 0}
      clientas={
        <>
          {((verFichaClinica && alertasClase.length > 0) || gestionaClientas) && (
            <div className={movil ? undefined : 'space-y-2.5 px-5 pt-3'}>
              {verFichaClinica && alertasClase.length > 0 && (
                <AdaptacionesClase
                  key={`adaptaciones-${sesionActual.id}`}
                  alertas={alertasClase}
                  puedePreparar={esPropiaClase}
                  preparando={prepIAEnVuelo !== null && prepIAEnVuelo === sesionId}
                  preparacion={prepIA}
                  error={prepIAError}
                  onPreparar={prepararClaseIA}
                  onCerrarPreparacion={() => setPrepIA(null)}
                />
              )}
              {gestionaClientas && (
                <AnadirAClase
                  key={`anadir-${sesionActual.id}`}
                  sesionId={sesionActual.id}
                  confirmadas={sesionActual.confirmadas}
                  aforo={sesionActual.aforoMaximo}
                  plataformas={plataformasActivas}
                  clientas={sociosDisponibles}
                  avisar={avisarAlumna}
                  onAvisar={setAvisarAlumna}
                  hrefQr={studio?.controlAccesoQr !== false ? `/calendario/pase?sesion=${encodeURIComponent(sesionActual.id)}` : null}
                  showToast={showToast}
                  onPlazaPlataforma={refrescarVista}
                  // Las apartadas para ClassPass (de /api/calendario) y, para quien
                  // gestiona el calendario, «La he cerrado en ClassPass: liberar 1».
                  apartadas={datosVista?.sesiones.find(s => s.id === sesionActual.id)?.apartadas ?? null}
                  onLiberarApartada={puedeGestionarCalendario(rolActual) ? (() => liberarApartada(sesionActual.id)) : null}
                  // Con qué viene cada una: la MISMA regla que ve la alumna al
                  // reservar y que sigue el servidor para elegir bono.
                  coberturaDe={socioId => lineaCoberturaMostrador(coberturaDeClase({
                    socioId, suscripciones, planesTarifa, hoyISO: hoyEnEstudio(),
                    tipoClaseId: sesionActual.tipoClaseId, precioClaseSuelta: precioSueltaDe(sesionActual.id),
                    diaClaseISO: hoyEnEstudio(new Date(sesionActual.inicio)),
                  }))}
                  precio={precioSueltaDe(sesionActual.id)}
                  sinPrecio={sinPrecioSueltaDe(sesionActual.id)}
                  onAnadir={socioId => anadirOPreguntarEspera(sesionActual.id, socioId)}
                  onCobrarYAnadir={mueveDinero ? ((socioId, metodo) => cobrarSueltaYAnadir(sesionActual.id, socioId, metodo)) : null}
                  onAnadirYCobrarDespues={mueveDinero ? (socioId => anadirYCobrarDespues(sesionActual.id, socioId)) : null}
                  onCortesia={socioId => void anadirCortesia(sesionActual.id, socioId)}
                  sinCortesiaPorBaja={socioId => ultimoDiaSinCoberturaPorBaja(socioId, suscripciones, planesTarifa, recuperaciones, hoyEnEstudio(),
                    hoyEnEstudio(new Date(sesionActual.inicio)), sesionActual.tipoClaseId,
                    exigePlanAlReservar(tiposClase.find(t => t.id === sesionActual.tipoClaseId)?.reservaExigirPlan ?? studio?.reservaExigirPlan ?? true, planesTarifa))}
                  hrefVenderBono={puedeVer(rolActual, '/pos') ? (socioId => `/pos?clienta=${encodeURIComponent(socioId)}`) : null}
                  cuotas={cuotasQueCubren(planesTarifa, sesionActual.tipoClaseId).map(p => ({ id: p.id, nombre: p.nombre, precio: Number(p.precio) }))}
                  cuotaQueYaTiene={socioId => cuotaQueYaTiene(socioId, suscripciones, planesTarifa, hoyEnEstudio(), sesionActual.tipoClaseId)}
                  onDarCuota={mueveDinero ? ((socioId, planId) => darCuotaYAnadir(sesionActual.id, socioId, planId)) : null}
                />
              )}
            </div>
          )}
          {/* Con su clave: las marcas de «pasar lista» a medias son de ESTA clase. */}
          <ClientasDeClase
            key={`clientas-${sesionActual.id}`}
            sesionId={sesionActual.id}
            reservas={reservasActuales}
            nombreClienta={nombreClientaResolver}
            pasarLista={estadoVista === 'SIN_PASAR_LISTA'}
            checkinAbierto={checkinAbierto(sesionActual.inicio, now)}
            checkinDesde={diaEnEstudio(sesionActual.inicio) === todayStr ? horaEstudio(aperturaCheckin(sesionActual.inicio)) : null}
            empezada={empezadaActual}
            onCheckin={conAviso(id => checkin(id))}
            onDeshacerCheckin={conAviso(deshacerCheckin)}
            onNoShow={conAviso(marcarNoShow)}
            onRevertirNoShow={conAviso(revertirNoShow)}
            onAprobar={id => resolverPendiente(id, true)}
            onRechazar={id => resolverPendiente(id, false)}
            resolviendoId={resolviendoReserva}
            onQuitar={gestionaClientas ? (id: string) => {
              const marca = marcaReserva({ id }, recuperaciones); // antes de cancelar
              const suelta = reciboDeSuelta(id); // ídem
              // El aviso de bono no devuelto, y lo que decidió el servidor sobre
              // la plaza fija, la recuperación y la clase suelta (su política).
              void cancelarReserva(id).then(async res => {
                if (!res.ok) showToastError(res.error);
                else {
                  const texto = [textoTrasQuitar(res, marca), res.avisoBono,
                    avisoClaseSueltaAlQuitar({ recibo: suelta, reservaId: id, bonoDevuelto: !!res.bonoDevuelto, tardia: !!res.tardia })]
                    .filter(Boolean).join(' · ');
                  if (texto) (res.avisoBono ? showToastError : showToast)(texto);
                }
                // ⚠️ Sin esto el contador se quedaba en «8/8» con la clienta ya
                // fuera de la lista: `cancelarReserva` actualiza `reservas` del
                // contexto (de donde sale la lista) y NO `datosVista` (de donde
                // sale el número).
                await refrescarVista();
              });
            } : undefined}
            onRepetirSemanaSiguiente={gestionaClientas ? repetirSemanaSiguiente : undefined}
            onHacerPlazaFija={gestionaClientas ? hacerPlazaFija : undefined}
            plazaFijaExistePara={socioId => plazasFijas.some(p => p.socioId === socioId && plazaFijaViva(p, hoyEnEstudio())
              && !!sesionActual && sesionEncajaEnPlaza(p, sesionActual))}
            finPlazaFijaDe={socioId => sesionActual ? finDeSusPlazas(plazasFijas.filter(p => p.socioId === socioId && sesionEncajaEnPlaza(p, sesionActual)), hoyEnEstudio()) : null}
            // Escribe en `notas_progreso` (detalle clínico): la misma puerta que
            // la ficha de salud, no solo el piloto (FICHA-CLINICA.md §11, #561).
            onNotaVoz={verFichaClinica && enPiloto && esPropiaClase ? setNotaVozSocioId : undefined}
            marcaDe={r => marcaReserva(r, recuperaciones)}
            semaforoPorSocio={saludFila.color ? (socioId => {
              const nivel = semaforoParaMostrar.get(socioId);
              return nivel ? { color: SEMAFORO_META[nivel].color, label: SEMAFORO_META[nivel].label } : undefined;
            }) : undefined}
            sitioDe={r => (r.spotId ? spots.find(sp => sp.id === r.spotId)?.nombre ?? null : null)}
            piezasDe={tarjetaEncendida ? (r => piezasPorReserva.get(r.id) ?? []) : undefined}
            onGuardarLista={plan => guardarLista(sesionActual.id, plan)}
            filaExtra={verFichaClinica ? (r => r.estado === 'ASISTIDA' ? (
              <div className="mt-1.5 flex items-center gap-1 pl-[52px]">
                {(() => {
                  // 38ª pasada de auditoría: sin consentimiento de salud vigente,
                  // la RLS de `respuestas_sesion` rechaza la escritura en
                  // silencio — deshabilitar el botón es lo que evita que el
                  // mostrador pulse algo que el servidor va a tirar.
                  const tieneConsentimiento = Boolean(socios.find(x => x.id === r.socioId)?.consentimientoSalud);
                  return RESPUESTAS_ORDEN.map(resp => {
                    const rm = RESPUESTA_META[resp];
                    const activa = respuestaPorSocio.get(r.socioId)?.respuesta === resp;
                    return (
                      <button
                        key={resp}
                        type="button"
                        disabled={!tieneConsentimiento}
                        onClick={async () => {
                          const res = await registrarRespuestaSesion({ socioId: r.socioId, sesionId: sesionActual?.id ?? null, respuesta: resp });
                          if (!res.ok) showToastError(res.error);
                        }}
                        title={tieneConsentimiento ? rm.label : 'Pide primero el consentimiento de datos de salud desde su ficha'}
                        aria-label={rm.label}
                        aria-pressed={activa}
                        className={cn(
                          'flex size-7 items-center justify-center rounded-md text-xs transition-all',
                          !tieneConsentimiento ? 'cursor-not-allowed opacity-20' : activa ? 'scale-110 ring-2' : 'opacity-45 hover:opacity-100',
                        )}
                        style={activa && tieneConsentimiento ? { backgroundColor: rm.bg, boxShadow: `0 0 0 2px ${rm.color}` } : { backgroundColor: rm.bg }}
                      >
                        {rm.emoji}
                      </button>
                    );
                  });
                })()}
              </div>
            ) : null) : undefined}
          />
        </>
      }
      plazas={spotsActuales.length > 0 ? (
        <SpotMap
          spots={spotsActuales}
          reservas={reservasActuales}
          socios={socios}
          onCheckin={checkinAbierto(sesionActual.inicio, now) ? conAviso(id => checkin(id)) : undefined}
          onQuitarSpot={conAviso(liberarSpot)}
          onAsignarSpot={async (spotId, socioId) => {
            const res = await asignarSpot(sesionActual.id, socioId, spotId);
            if (!res.ok) showToastError(res.error ?? 'No hemos podido asignar el sitio. Inténtalo de nuevo.');
          }}
        />
      ) : undefined}
      sustituciones={<HistorialSesion eventos={eventosHistorial} />}
    />
  );

  // Lo que la cabecera necesita, igual en el ordenador y en el teléfono.
  const comunCabecera = {
    // Su tutorial enseña los bloques de las clases: con el Calendario vacío (o
    // con «Tu primera clase» delante) no se abre solo. Fundador, 21-oct: lo
    // primero que se ve no puede dar mala impresión. Con el botón, se abre.
    tutorialAbreSolo: dataLoaded && !!datosVista && !sinNingunaClase && !(primeraAbierta && primeraClaseNueva),
    conHorario: !esInstructorTop,
    hrefEscanear: puedeGestionarCalendario(rolActual) && studio?.controlAccesoQr !== false ? '/calendario/pase' : null,
    hrefImportar: gestionaClientas ? '/calendario/importar' : null,
    repetirMes: repetirOk ? { texto: `Repetir ${nombreMes(mesVisible)}`, onAbrir: () => setRepetirAbierto(mesVisible) } : null,
    seleccion: gestionaClientas && vista !== 'horario' ? { activa: modoSeleccion, onAlternar: () => (modoSeleccion ? salirDeSeleccion() : setModoSeleccion(true)) } : null,
    // Quien gestiona el estudio empieza eligiendo cómo y con qué tipo
    // («Empezar»); la instructora que crea sus clases va directa a la suya.
    onCrear: primeraEnVezDeNueva ? () => setPrimeraAbierta(true) : gestionaClientas || creaClasesPropias ? () => openNueva() : null,
  };
  // Los de la columna del ordenador; en el teléfono, en «Filtrar».
  const filtrosColumna = {
    soloConApuntadas,
    onSoloConApuntadas: setSoloConApuntadas,
    tipos: filasColumna.tipos,
    onTipo: (id: string) => setTiposApagados(s => alternarEnConjunto(s, id)),
    instructoras: filasColumna.instructoras,
    onInstructora: (id: string) => {
      const r = alternarInstructora(id, filasColumna.instructoras.map(x => x.id), filtroInstructor, instructorasApagadas);
      setInstructorasApagadas(r.apagadas);
      setFiltroInstructor(r.filtroInstructorId);
    },
    hayApagadas: tiposApagados.size > 0 || instructorasApagadas.size > 0 || soloConApuntadas || filtroInstructor !== '',
    onVerTodo: () => { setTiposApagados(new Set()); setInstructorasApagadas(new Set()); setSoloConApuntadas(false); setFiltroInstructor(''); },
  };
  const selectorFecha = (etiqueta: string, porSemana: boolean) => (
    <SelectorFecha
      etiqueta={etiqueta}
      abrirEn={vista === 'semana' ? localDate(semana) : localDate(diaSeleccionado)}
      desde={porSemana ? localDate(semana) : localDate(diaSeleccionado)}
      hasta={porSemana ? localDate(addDays(semana, 6)) : localDate(diaSeleccionado)}
      hoy={todayStr}
      diasConClase={diasConClase}
      onElegir={irAFecha}
      onSemanaQueViene={() => irAFecha(masDias(todayStr, 7))}
    />
  );
  const tarjetaSiguiente = esHoyEnDia && siguienteHoyId ? tarjetasPorId.get(siguienteHoyId) : undefined;
  const minutosParaSiguiente = tarjetaSiguiente ? Math.round((new Date(tarjetaSiguiente.inicio).getTime() - now.getTime()) / 60_000) : 0;
  const lineaSiguiente = tarjetaSiguiente ? (
    <>
      Siguiente: <b className="font-semibold text-foreground">{tarjetaSiguiente.tipoNombre} {horaEstudio(tarjetaSiguiente.inicio)}</b>
      {minutosParaSiguiente > 0 && minutosParaSiguiente <= 180 ? ` · en ${minutosParaSiguiente < 60 ? `${minutosParaSiguiente} min` : `${Math.floor(minutosParaSiguiente / 60)} h${minutosParaSiguiente % 60 ? ` ${minutosParaSiguiente % 60}` : ''}`}` : ''} · {tarjetaSiguiente.confirmadas} de {tarjetaSiguiente.aforo}
    </>
  ) : null;
  const marcarTodasLasDeLaVista = () => setMarcadas(new Set([...datosPorSesionId.keys()].filter(id => {
    const d = datosPorSesionId.get(id);
    return d && !sesionYaEmpezada(d.sesion.inicio);
  })));
  const semanaDeLaTira = semanaQueMuestra(diaSeleccionado, semana, now);
  const cuerpo = (
      <ReanimarAlCambiar clave={vista === 'horario' ? 'horario' : claveVista} className={movil ? undefined : 'flex-1 min-h-0 px-4 lg:px-6 pb-4 lg:pb-6'} animClassName="calendario-vista-in">
        {vista === 'horario' && panelNuevo && horarioPor === 'alumna' ? (
          <>
            {!movil && <SelectorHorarioPor valor={horarioPor} onCambio={setHorarioPor} />}
            <ClasesFijasPorAlumna
              puedeGestionar={gestionaClientas}
              onToast={(m, o) => (o?.variant === 'error' ? showToastError(m) : showToast(m))}
            />
          </>
        ) : vista === 'horario' ? (
          <>
          {panelNuevo && !movil && <SelectorHorarioPor valor={horarioPor} onCambio={setHorarioPor} />}
          <VistaHorario
            horario={horario}
            error={errorHorario}
            onReintentar={invalidarHorario}
            hoy={todayStr}
            nombreTipo={nombreTipoDe}
            nombreSala={nombreSalaDe}
            nombreInstructora={id => nombreInstructoraDeClase(id, instructores)}
            nombreClienta={nombreClientaResolver}
            puedeRenovar={!esInstructorTop}
            puedeAsignarPlaza={gestionaClientas}
            onRenovar={t => setRenovarSerieDe({ serieId: t.serieId, nombre: nombreSerie(t, nombreTipoDe, nombreSalaDe) })}
            onAnadirPlaza={setPlazaFijaEnTarjeta}
            onVerClase={verProximaClase}
            onCrearRecurrente={gestionaClientas ? openSemanal : undefined}
            alumnasPidenPlaza={gestionaClientas ? studio?.plazaFijaSolicitarDesdeApp === true : undefined}
            plazasSeApruebanSolas={studio?.plazaFijaAprobacion === 'AUTOMATICA'}
            hrefAjustePeticiones={gestionaClientas && puedeAbrirEnConfiguracion(rolActual, HREF_PETICIONES_PLAZA_FIJA) ? HREF_PETICIONES_PLAZA_FIJA : null}
          />
          </>
        ) : movil && !datosVista && errorCargaVista ? (
          <Vacio titulo="No hemos podido cargar el calendario" accion={<Boton onClick={() => void cargarDatosVista(rango)}>Reintentar</Boton>}>{errorCargaVista}</Vacio>
        ) : !datosVista && errorCargaVista ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-4 text-center">
            <p className="text-[13px] font-medium text-foreground">No hemos podido cargar el calendario</p>
            <p className="text-[12px] text-muted-foreground">{errorCargaVista}</p>
            <button
              onClick={() => void cargarDatosVista(rango)}
              className="rounded-lg border border-border px-4 py-2 text-[12px] font-bold transition-colors hover:bg-muted"
            >
              Reintentar
            </button>
          </div>
        ) : !datosVista ? (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">Cargando…</div>
        ) : sinNingunaClase ? (
          // ⚠️ CERO sesiones en TODO el estudio, no «cero esta semana»: una
          // semana vacía en un estudio en marcha es normal (vacaciones) y aquí
          // sería ruido.
          <CalendarioSinClases
            puedeCrear={gestionaClientas}
            hayTiposDeClase={tiposProgramables.length > 0}
            puedeCrearTipos={puedeAbrirEnConfiguracion(rolActual, '/configuracion?tab=clases&abrir=tipos-de-clase')}
            // El mismo camino que el botón de la cabecera: «Empezar» (una vez o
            // cada semana, con un tipo o desde cero).
            // Con el alta nueva, la propietaria crea la primera con su clase y su
            // precio a la vez («Tu primera clase»), no solo la clase.
            onCrearClase={primeraClaseNueva ? () => setPrimeraAbierta(true) : () => openNueva()}
            altaNueva={primeraClaseNueva ? { apertura: studio?.horaApertura, cierre: studio?.horaCierre } : null}
          />
        ) : movil ? (
          <AgendaMovil
            modo={vista === 'dia' ? 'dia' : 'semana'}
            dias={vista === 'dia' ? agendaDia : agendaSemana}
            seleccionadaId={sesionId}
            marcadas={marcadas}
            enSeleccion={modoSeleccion}
            onSeleccionar={abrirClase}
            atenuada={d => atenuadaPorId(d.sesion.id)}
            marcaDe={id => tarjetasPorId.get(id)?.marca}
            accion={gestionaClientas && (modoSeleccion || agendaDia.some(d => d.sesiones.length > 0)) ? (
              <button type="button" onClick={() => (modoSeleccion ? salirDeSeleccion() : setModoSeleccion(true))}>{modoSeleccion ? 'Listo' : 'Seleccionar'}</button>
            ) : undefined}
            siguiente={lineaSiguiente && <p className="mv-nota">{lineaSiguiente}</p>}
          />
        ) : enMovil ? (
          <VistaAgenda
            modo={vista === 'dia' ? 'dia' : 'semana'}
            dias={vista === 'dia' ? agendaDia : agendaSemana}
            seleccionadaId={sesionId}
            marcadas={marcadas}
            onSeleccionar={abrirClase}
            atenuada={d => atenuadaPorId(d.sesion.id)}
            marcaDe={id => tarjetasPorId.get(id)?.marca}
          />
        ) : (
          <div
            className={cn('grid h-full min-h-0 gap-3', fichaLateral ? 'grid-cols-[minmax(0,1fr)_400px]' : 'grid-cols-1')}
          >
            {vista === 'dia' ? (
              <VistaDiaSalas
                key={localDate(diaSeleccionado)}
                columnas={columnasDia}
                tarjetas={tarjetasPorId}
                aperturaMin={aperturaMin}
                cierreMin={cierreMin}
                horarioDia={horarioDiaElegido}
                pxPorHora={fichaLateral ? 80 : 88}
                ahoraMin={esHoyEnDia ? minutosEnEstudio(now) : null}
                seleccionadaId={sesionId}
                marcadas={marcadas}
                enSeleccion={modoSeleccion}
                atenuada={atenuadaPorId}
                onSeleccionar={abrirClase}
                arrastrable={id => { const d = datosPorSesionId.get(id); return !!d && arrastrableSesion(d); }}
                onMover={moverEnElDia}
                onCrearEn={puedeCrear ? crearEnElDia : undefined}
              />
            ) : sesionesALaVista.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border px-6 text-center">
                <CalendarDays size={22} className="text-muted-foreground" aria-hidden />
                <p className="text-[14px] font-semibold text-foreground">No hay clases del {rangoCorto(semana, addDays(semana, 6))}</p>
                <p className="max-w-sm text-[13px] text-muted-foreground text-pretty">
                  {filtroSala !== 'todas' ? 'En esta sala no hay ninguna estos días. Prueba con «Todas las salas».' : 'Puede que sean vacaciones. Si no, crea una clase o importa tu horario.'}
                </p>
              </div>
            ) : (
              <SemanaFranjas
                fechas={dias}
                hoyIndex={dias.some(d => localDate(d) === todayStr) ? dias.findIndex(d => localDate(d) === todayStr) : null}
                clases={clasesFranjas}
                tarjetas={tarjetasPorId}
                cerrados={cerradosSemana}
                resumenDia={resumenDelDia}
                compacta={fichaLateral || !semanaAncha}
                seleccionadaId={sesionId}
                marcadas={marcadas}
                enSeleccion={modoSeleccion}
                atenuada={atenuadaPorId}
                onSeleccionar={abrirClase}
                arrastrable={id => { const d = datosPorSesionId.get(id); return !!d && arrastrableSesion(d); }}
                onMoverADia={moverAOtroDia}
                onCrearEn={puedeCrear ? crearEnLaSemana : undefined}
              />
            )}
            {fichaLateral && ficha}
          </div>
        )}
      </ReanimarAlCambiar>
  );

  return (
    // Desde `md` el calendario ocupa justo hasta el fondo de la ventana y lo que
    // se desplaza es la rejilla, no la página (ver LienzoCalendario). Desde `lg`
    // el alto lo pone `refLienzo` midiendo lo que hay encima y debajo; el `calc`
    // de `md` es solo el punto de partida. En el móvil Día y Semana son una lista
    // y es la PÁGINA la que hace scroll.
    <div ref={refLienzo} data-tour="calendario-vista" className={movil ? undefined : 'flex flex-col md:h-[calc(100vh-136px)]'}>
    {movil && (
      <Pantalla>
        <CabeceraCalendarioMovil
          {...comunCabecera}
          titulo={vista === 'horario' ? (horarioPor === 'alumna' ? 'Clases fijas' : 'Horario') : capitalizarPrimera(FORMATO_MES_LARGO.format(vista === 'semana' ? semana : diaSeleccionado))}
          vista={vista}
          vistaActual={vista === 'horario' && horarioPor === 'alumna' ? 'fijas' : vista}
          onVista={v => { setVista(v); setHorarioPor('clase'); setFiltroResumen(null); }}
          masVistas={[
            ...(comunCabecera.conHorario ? [{ id: 'fijas', texto: 'Clases fijas', alElegir: () => { setVista('horario'); setHorarioPor('alumna'); setFiltroResumen(null); } }] : []),
            ...(plazasLibresOk ? [{ id: 'plazas-libres', texto: 'Plazas libres', alElegir: () => router.push('/calendario/plazas-libres') }] : []),
          ]}
          // En el Día, la tira ya cambia de día: las flechas pasan de semana.
          navegacion={vista === 'horario' ? null : {
            onAnterior: () => (vista === 'semana' ? cambiarSemana(-1) : irAFecha(masDias(localDate(diaSeleccionado), -7))),
            onSiguiente: () => (vista === 'semana' ? cambiarSemana(1) : irAFecha(masDias(localDate(diaSeleccionado), 7))),
            onHoy: irAHoy,
            textoAnterior: 'Semana anterior',
            textoSiguiente: 'Semana siguiente',
            fecha: selectorFecha(rangoCorto(vista === 'semana' ? semana : semanaDeLaTira, addDays(vista === 'semana' ? semana : semanaDeLaTira, 6)), vista === 'semana'),
          }}
          salas={datosVista?.salas ?? salas}
          filtroSala={filtroSala}
          onSala={setFiltroSala}
          filtros={filtrosColumna}
          busqueda={{ candidatas: candidatasBusqueda, texto: busqueda, onTexto: setBusqueda, onSeleccionar: saltarAClase }}
        />
        {vista === 'dia' && (
          <TiraDias
            dias={Array.from({ length: 7 }, (_, i) => localDate(addDays(semanaDeLaTira, i)))}
            elegido={localDate(diaSeleccionado)} hoy={todayStr} conClase={diasConClase} onElegir={irAFecha}
          />
        )}
        <DecisionesPendientes en="/calendario" />
        {vista !== 'horario' && datosVista && !sinNingunaClase && <CifrasCalendario resumen={resumen} activo={filtroResumenVivo} onFiltro={setFiltroResumen} />}
        {cuerpo}
      </Pantalla>
    )}
    {!movil && <LienzoCalendario>
    <div
      data-calendario-marco
      className={cn(
        'flex min-h-0 flex-1 flex-col overflow-hidden',
        // Marco a sangre: el calendario va directo sobre el lienzo, sin tarjeta dentro de la tarjeta.
        !shellNuevo && 'rounded-3xl border border-border bg-card shadow-[0_20px_50px_-24px_rgba(0,0,0,0.18)]',
      )}
    >
      <ConColumna columna={columnaVisible ? (
        <ColumnaCalendario
          abrirEn={vista === 'semana' ? localDate(semana) : localDate(diaSeleccionado)}
          desde={vista === 'semana' ? localDate(semana) : localDate(diaSeleccionado)}
          hasta={vista === 'semana' ? localDate(addDays(semana, 6)) : localDate(diaSeleccionado)}
          hoy={todayStr}
          diasConClase={diasConClase}
          onElegirDia={irAFecha}
          {...filtrosColumna}
        />
      ) : null}>
      <div className="shrink-0 space-y-3 px-4 pt-4 pb-3 lg:px-6 lg:pt-5 escritorio-bajo:space-y-2 escritorio-bajo:pt-3 escritorio-bajo:pb-2">
        <CabeceraCalendario
          {...comunCabecera}
          vista={vista}
          onVista={v => { setVista(v); setFiltroResumen(null); }}
          compacta={!herramientasConNombre}
          ventana={escritorio ? (
            <button
              type="button"
              onClick={(e) => (ventana.abierta ? actualizarVentana({ abierta: false }) : abrirVentanaDesde(e.currentTarget))}
              aria-pressed={ventana.abierta}
              aria-label={ventana.abierta ? 'Cerrar la ventana flotante' : 'Abrir en una ventana flotante'}
              title={ventana.abierta
                ? 'Cerrar la ventana flotante'
                : 'Ventana flotante: la agenda del día a mano mientras usas el resto del panel'}
              className={cn(BOTON_VENTANA, ventana.abierta && 'bg-muted text-foreground')}
            >
              <PictureInPicture2 size={15} />
            </button>
          ) : undefined}
          buscador={<BuscadorCalendario candidatas={candidatasBusqueda} texto={busqueda} onTexto={setBusqueda} onSeleccionar={saltarAClase} compacto={!herramientasConNombre} />}
          navegacion={vista === 'horario' ? null : {
            onAnterior: () => (vista === 'semana' ? cambiarSemana(-1) : cambiarDia(-1)),
            onSiguiente: () => (vista === 'semana' ? cambiarSemana(1) : cambiarDia(1)),
            onHoy: irAHoy,
            textoAnterior: vista === 'semana' ? 'Semana anterior' : 'Día anterior',
            textoSiguiente: vista === 'semana' ? 'Semana siguiente' : 'Día siguiente',
            fecha: selectorFecha(etiquetaFecha, vista === 'semana'),
          }}
          salas={datosVista?.salas ?? salas}
          instructoras={conColumna ? [] : instructoresActivos}
          filtroSala={filtroSala}
          filtroInstructora={filtroInstructor}
          onSala={setFiltroSala}
          onInstructora={v => { setFiltroInstructor(v); setInstructorasApagadas(new Set()); }}
        />
        {/* En el móvil, el Día lleva la semana en una tira: un toque y a otro día. */}
        {enMovil && vista === 'dia' && (
          <TiraDias
            dias={Array.from({ length: 7 }, (_, i) => localDate(addDays(semanaQueMuestra(diaSeleccionado, semana, now), i)))}
            elegido={localDate(diaSeleccionado)}
            hoy={todayStr}
            conClase={diasConClase}
            onElegir={irAFecha}
          />
        )}
        {!(vista !== 'horario' && datosVista && !sinNingunaClase) && <DecisionesPendientes en="/calendario" />}
        {vista !== 'horario' && datosVista && !sinNingunaClase && (
          <ResumenCalendario
            resumen={resumen}
            activo={filtroResumenVivo}
            onFiltro={setFiltroResumen}
            junto={<DecisionesPendientes en="/calendario" />}
            enlace={plazasLibresOk ? { href: '/calendario/plazas-libres', texto: 'Plazas libres', titulo: 'Cuántas plazas quedan en cada clase y dónde cabe otro cliente con clase fija' } : null}
            extra={lineaSiguiente && (
              <span className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground"><Clock3 size={14} aria-hidden /><span>{lineaSiguiente}</span></span>
            )}
          />
        )}
      </div>

      {cuerpo}
      </ConColumna>
    </div>
    </LienzoCalendario>}

      {/* ── Selección múltiple: barra de acción ──────────────────────────────────
          Flotante y anclada abajo: en semana hay que poder seguir marcando
          clases de días distintos sin que la barra tape la rejilla. En portal:
          un `fixed` dentro de la página se anclaba a ella. */}
      {modoSeleccion && movil && (
        <BarraClasesMarcadas
          n={marcadas.size}
          instructores={instructoresActivos.map(i => ({ id: i.id, nombre: nombreEnLista(i, instructoresActivos) }))}
          onPasarlas={id => setReasignarLote({ instructorId: id, nombre: nombreInstructor(id) })}
          onMarcarTodas={marcarTodasLasDeLaVista}
          onEliminar={esInstructor ? null : () => setEliminarLote('confirmar')}
          onSalir={salirDeSeleccion}
        />
      )}
      {modoSeleccion && !movil && createPortal(
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(6rem+env(safe-area-inset-bottom,0px))] z-40 flex justify-center px-4 lg:bottom-4">
          <div className="pointer-events-auto flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3 shadow-[0_20px_50px_-20px_rgba(0,0,0,0.35)]">
            <span className="flex items-center gap-2 text-[14px] font-medium text-foreground">
              {marcadas.size === 0 ? 'Toca las clases que quieras cambiar' : (
                <>
                  <span className="flex size-7 items-center justify-center rounded-full bg-brand text-[13px] font-bold text-brand-foreground">{marcadas.size}</span>
                  {` clase${marcadas.size === 1 ? '' : 's'} marcada${marcadas.size === 1 ? '' : 's'}`}
                </>
              )}
            </span>
            {marcadas.size > 0 && (
              <select
                aria-label="Pasar las clases marcadas a"
                className="min-h-9 rounded-lg border border-border bg-card px-2.5 text-[13.5px] text-foreground"
                value=""
                onChange={e => {
                  const id = e.target.value;
                  if (!id) return;
                  setReasignarLote({ instructorId: id, nombre: nombreInstructor(id) });
                }}
              >
                <option value="">Pasarlas a…</option>
                {instructoresActivos.map(i => (
                  <option key={i.id} value={i.id}>{nombreEnLista(i, instructoresActivos)}</option>
                ))}
              </select>
            )}
            <button
              onClick={marcarTodasLasDeLaVista}
              className="rounded-lg px-2.5 py-1.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              Marcar todas las de esta vista
            </button>
            {marcadas.size > 0 && !esInstructor && (
              <button
                onClick={() => setEliminarLote('confirmar')}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-destructive/40 px-3 text-[13.5px] font-semibold text-destructive transition-colors hover:bg-destructive/10"
              >
                <Trash2 size={14} aria-hidden />Eliminar
              </button>
            )}
            <button
              onClick={salirDeSeleccion}
              className="rounded-lg px-2.5 py-1.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              Salir
            </button>
          </div>
        </div>,
        anfitrionPortal(),
      )}

      {/* La ficha en cajón (iPad en vertical) o en hoja (móvil); al lado, va dentro de la rejilla. */}
      {!fichaLateral && vista !== 'horario' && ficha}

      {toastMsg && <Toast message={toastMsg} onDismiss={dismissToast} action={toastAction} variant={toastVariant} />}

      {verFichaClinica && notaVozSocioId && sesionActual && yo && (
        <ModalNotaVoz
          socioId={notaVozSocioId}
          nombreSocia={nombreClientaResolver(notaVozSocioId)}
          instructorId={yo.id}
          sesionId={sesionActual.id}
          onClose={() => setNotaVozSocioId(null)}
        />
      )}

      {plazaFijaEnTarjeta && (
        <ElegirClienta
          titulo="Añadir clase fija"
          subtitulo={nombreSerie(plazaFijaEnTarjeta, nombreTipoDe, nombreSalaDe)}
          clientas={socios
            .filter(s => s.activo && !plazaFijaEnTarjeta.plazasFijas.some(p => p.socioId === s.id))
            .map(s => ({
              id: s.id,
              nombre: `${s.nombre} ${s.apellidos}`,
              sinCuota: !cuotaParaPlazaFija(s.id, suscripciones, planesTarifa, todayStr, plazaFijaEnTarjeta.tipoClaseId),
            }))
            // Primero las que pueden tenerla: con cuota que incluya la clase.
            .sort((a, b) => Number(a.sinCuota) - Number(b.sinCuota) || a.nombre.localeCompare(b.nombre, 'es'))}
          onClose={() => setPlazaFijaEnTarjeta(null)}
          onElegir={socioId => {
            const t = plazaFijaEnTarjeta;
            setPlazaFijaEnTarjeta(null);
            setPlazaFijaDesdeClase({
              socioId,
              clave: claveFranjaDeSesion({ salaId: t.salaId, tipoClaseId: t.tipoClaseId, inicio: t.proximaInicio }),
              spotId: null,
            });
          }}
        />
      )}

      {plazaFijaDesdeClase && (
        <DialogoPlazaFija
          socioId={plazaFijaDesdeClase.socioId}
          claveInicial={plazaFijaDesdeClase.clave}
          spotInicial={plazaFijaDesdeClase.spotId}
          onClose={() => setPlazaFijaDesdeClase(null)}
          onGuardada={(guardadas, movida) => {
            setPlazaFijaDesdeClase(null);
            invalidarHorario();
            showToast(textoClasesFijasGuardadas(guardadas, movida));
            // Las reservas de las próximas semanas las acaba de crear el servidor.
            void refrescarVista();
          }}
        />
      )}


      {impactoSerie && (
        <DialogoImpactoEdicion
          impacto={impactoSerie.impacto}
          cambios={impactoSerie.cambios}
          desdeTexto={impactoSerie.desdeTexto}
          guardando={guardandoSesion}
          onClose={() => setImpactoSerie(null)}
          onConfirm={() => { void editarSerie(impactoSerie.desdeId, impactoSerie.ids).finally(() => setImpactoSerie(null)); }}
        />
      )}

      <ConfirmDialog
        open={confirmCancelar}
        onOpenChange={setConfirmCancelar}
        titulo="¿Cancelar esta clase?"
        descripcion={apuntadasSesionActual > 0
          ? `${apuntadasSesionActual} cliente${apuntadasSesionActual !== 1 ? 's' : ''} apuntada${apuntadasSesionActual !== 1 ? 's' : ''} se quedará${apuntadasSesionActual !== 1 ? 'n' : ''} sin plaza y recibirá${apuntadasSesionActual !== 1 ? 'n' : ''} un aviso.`
          : 'La clase no tiene clientes apuntados.'}
        textoConfirmar="Cancelar clase"
        destructivo
        onConfirm={() => void cancelarSesion()}
      />

      <ConfirmDialog
        // Solo sobre la serie de la clase que se está viendo: si cambia, la pregunta se cierra.
        open={!!cancelarSerieDesdeId && !!origenCancelacion && origenCancelacion.serieId === sesionActual?.serieId}
        onOpenChange={abierto => { if (!abierto) setCancelarSerieDesdeId(null); }}
        titulo={`¿Cancelar ${aCancelarDeSerie.length === 1 ? 'la próxima clase' : `${aCancelarDeSerie.length} clases`} de esta serie?`}
        descripcion={`${cancelarSerieDesdeId !== sesionId ? 'Todas las que quedan por dar.' : sinEstaEnLaSerie ? `Desde la próxima: ${sinEstaEnLaSerie}.` : 'Desde esta clase en adelante.'} ${apuntadasACancelar > 0
          ? `${apuntadasACancelar} reserva${apuntadasACancelar !== 1 ? 's' : ''} se cancelará${apuntadasACancelar !== 1 ? 'n' : ''}${(studio?.cancelacionClaseDevuelveBono ?? true) ? ': se les devuelve la sesión del bono' : ''} y los clientes recibirán un aviso. Las clases anteriores de la serie no se tocan.`
          : 'Ninguna tiene clientes apuntados, y las clases anteriores de la serie no se tocan.'}`}
        textoConfirmar="Cancelar serie"
        destructivo
        onConfirm={() => void cancelarSerie()}
      />

      <ConfirmDialog
        open={confirmEliminar}
        onOpenChange={setConfirmEliminar}
        titulo="¿Eliminar esta clase?"
        descripcion={apuntadasSesionActual > 0
          ? `${apuntadasSesionActual} cliente${apuntadasSesionActual !== 1 ? 's' : ''} apuntada${apuntadasSesionActual !== 1 ? 's' : ''} se quedará${apuntadasSesionActual !== 1 ? 'n' : ''} sin plaza${apuntadasSesionActual !== 1 ? 's' : ''}${(studio?.cancelacionClaseDevuelveBono ?? true) ? ': su bono se devuelve' : ''} y recibirá${apuntadasSesionActual !== 1 ? 'n' : ''} un aviso.`
          : 'La clase no tiene clientes apuntados.'}
        textoConfirmar="Eliminar clase"
        destructivo
        onConfirm={() => void eliminarSesion()}
      />

      {/* ── Panel lateral crear / editar ────────────────────────────────────────── */}
      <DashboardDrawer
        open={!!showForm}
        onClose={() => setShowForm(null)}
        label={modoCajon === 'editar' ? 'Editar clase' : varianteNueva === 'semanal' && !esInstructorTop ? 'Nueva clase semanal' : 'Nueva clase'}
        // En ordenador, más ancho que el cajón de 420 px de siempre: Momence crea la
        // clase en una página entera; aquí se sigue viendo la semana al lado.
        desdeAbajo={movil}
        backdropClassName={movil ? 'mv mv-velo' : undefined}
        sheetClassName={movil ? 'mv-hoja mv-hoja-grande mv-adapta mv-formulario' : 'relative w-full lg:w-[600px] bg-card h-full flex flex-col shadow-[-20px_0_60px_-20px_rgba(0,0,0,0.3)]'}
      >
        {modoCajon === 'nueva' ? (
          inicialNueva && (
            <FormularioNuevaClase
              key={claveNueva}
              inicial={inicialNueva}
              tiposClase={tiposClase}
              salas={salas}
              instructores={instructores}
              ausencias={ausencias}
              existentes={existentesSlot}
              studio={studio}
              planes={planesTarifa}
              cierres={cierres ?? SIN_CIERRES}
              rol={rolActual}
              esInstructora={esInstructorTop}
              variante={varianteNueva}
              repeticion={repeticionNueva}
              empezarEligiendo={empezarEligiendo}
              onCrearTipo={addTipoClase}
              onVariante={setVarianteNueva}
              onCrear={crearClases}
              onCerrar={() => setShowForm(null)}
            />
          )
        ) : (
          <FormularioEditarClase
            form={form}
            setForm={setForm}
            tiposClase={tiposClase}
            salas={salas}
            instructores={instructoresForm}
            ausencias={ausencias}
            studio={studio}
            esInstructora={esInstructorTop}
            tipoActualId={sesionActual?.tipoClaseId}
            enSerie={showForm === 'editar' && !!sesionActual?.serieId}
            avisos={{
              faltaConfigurar, horaInvalida, horaVacia,
              conflictos: conflictosForm,
              aforoSobrante,
              confirmadas: sesionActual?.confirmadas ?? 0,
              ausencia: ausenciaInstructorForm,
            }}
            nombreSala={nombreSala}
            nombreInstructor={nombreInstructor}
            formatHora={formatHora}
            guardando={guardandoSesion}
            onGuardar={() => void editarSesion()}
            onGuardarSerie={() => pedirConfirmacionSerie()}
            onGuardarTodaLaSerie={primeraPorDarId && primeraPorDarId !== sesionId ? () => pedirConfirmacionSerie(primeraPorDarId) : undefined}
            onCerrar={() => setShowForm(null)}
          />
        )}
      </DashboardDrawer>

      {primeraAbierta && primeraClaseNueva && (
        <PrimeraClaseEnCalendario
          onCerrar={() => setPrimeraAbierta(false)}
          // La clase la ha creado el servidor: se olvida la caché de las semanas.
          onCreada={() => { cacheVistaRef.current.clear(); invalidarHorario(); void refrescarVista(); }}
        />
      )}

      {primeraClaseCreada != null && studio?.slug && (
        <ListoParaReservar
          slug={studio.slug}
          nombreEstudio={studio.nombre ?? 'tu estudio'}
          clasesCreadas={primeraClaseCreada}
          onSeguir={() => setPrimeraClaseCreada(null)}
        />
      )}


      {repetirAbierto && (
        <DialogoRepetirMes
          mes={repetirAbierto}
          onCerrar={() => setRepetirAbierto(null)}
          onHecho={trasRepetirMes}
          onIncierto={() => { invalidarHorario(); cacheVistaRef.current.clear(); void refrescarVista(); }}
        />
      )}

      {renovarSerieDe && (
        <DialogoRenovarSerie
          serieId={renovarSerieDe.serieId}
          nombre={renovarSerieDe.nombre}
          // Al cerrar también se olvida el horario: «Renovar sola» se guarda sin
          // renovar, y la tarjeta tiene que decir si se renueva sola.
          onClose={() => { setRenovarSerieDe(null); invalidarHorario(); }}
          onHecho={(mensaje, renovada) => {
            setRenovarSerieDe(null);
            invalidarHorario();
            showToast(mensaje);
            // Las clases nuevas las ha creado el servidor: se olvida la caché de
            // todas las semanas y se vuelve a pedir la que se está viendo.
            if (renovada) {
              cacheVistaRef.current.clear();
              void refrescarVista();
            }
          }}
        />
      )}

      {/* Clase llena: se pregunta ANTES de dejar a nadie en lista de espera. */}
      <Dialog open={confirmarEspera !== null} onOpenChange={open => !open && setConfirmarEspera(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[15px] font-semibold text-foreground">
              Esta clase está llena
            </DialogTitle>
          </DialogHeader>
          <p className="text-[13px] text-muted-foreground mt-2">
            <strong className="text-foreground">{confirmarEspera?.nombre}</strong> no entra en la
            clase: quedaría en <strong className="text-foreground">lista de espera, en el puesto nº {confirmarEspera?.posicion}</strong>.
            Solo entrará si alguien cancela.
          </p>
          <div className="flex gap-2 mt-4">
            <button
              className="flex-1 justify-center py-2.5 rounded-xl border border-border text-[13px] font-medium text-foreground hover:bg-muted transition-colors"
              onClick={() => setConfirmarEspera(null)}
            >
              No, déjalo
            </button>
            <button
              className="flex-1 justify-center py-2.5 rounded-xl bg-brand text-brand-foreground text-[13px] font-bold hover:opacity-90 transition-opacity"
              onClick={() => {
                if (confirmarEspera) void confirmarAddReserva(confirmarEspera.sesionId, confirmarEspera.socioId);
                setConfirmarEspera(null);
              }}
            >
              Sí, a la lista de espera
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* La clase ya está guardada; lo único que se decide aquí es si se avisa. */}
      {/* ── Confirmación del lote ─────────────────────────────────────────────────
          Lo que se agrupa aquí es LA DECISIÓN, no los correos: cada clase que
          cambia genera su aviso, porque cada una es información distinta para
          quien está apuntada. Lo que desaparece es tener que contestar «¿aviso?»
          una vez por clase.
          El recuento de arriba sí es de PERSONAS distintas, no de reservas:
          «2 alumnas» con una apuntada a las dos clases, no «3». */}
      <Dialog open={eliminarLote !== null} onOpenChange={open => { if (!open && eliminarLote === 'confirmar') setEliminarLote(null); }}>
        <DialogContent className="max-w-md" data-testid="eliminar-lote">
          {(() => {
            const { borran, descartadas, alumnas } = loteEliminable();
            const enCurso = typeof eliminarLote === 'object' && eliminarLote !== null ? eliminarLote : null;
            const n = borran.length;
            return (
              <>
                <DialogHeader>
                  <DialogTitle className="text-[15px] font-semibold text-foreground">
                    {enCurso ? `Eliminando ${enCurso.hechas} de ${enCurso.total}…` : `¿Eliminar ${n} clase${n === 1 ? '' : 's'}?`}
                  </DialogTitle>
                </DialogHeader>
                <p className="mt-2 text-[13px] text-muted-foreground">
                  {enCurso
                    ? 'No cierres esta ventana: cada clase avisa a sus clientes antes de borrarse.'
                    : alumnas === 0
                      ? 'Ninguna tiene clientes apuntados.'
                      : <><strong className="text-foreground">{alumnas} cliente{alumnas === 1 ? '' : 's'}</strong> apuntada{alumnas === 1 ? '' : 's'} se quedará{alumnas === 1 ? '' : 'n'} sin plaza{(studio?.cancelacionClaseDevuelveBono ?? true) ? ': su bono se devuelve' : ''} y recibirá{alumnas === 1 ? '' : 'n'} un aviso por cada clase suya que se borre.</>}
                  {!enCurso && descartadas > 0 && (
                    <> {descartadas} de las marcadas no se {descartadas === 1 ? 'borra' : 'borran'}: ya {descartadas === 1 ? 'empezó' : 'empezaron'}.</>
                  )}
                </p>
                {!enCurso && <p className="mt-2 text-[12px] text-muted-foreground">No se puede deshacer.</p>}
                <div className="mt-4 flex gap-2">
                  <button
                    disabled={!!enCurso}
                    className="flex-1 justify-center rounded-xl border border-border py-2.5 text-[13px] font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50"
                    onClick={() => setEliminarLote(null)}
                  >
                    Cancelar
                  </button>
                  <button
                    disabled={!!enCurso || n === 0}
                    className="flex-1 justify-center rounded-xl bg-destructive py-2.5 text-[13px] font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                    onClick={() => void aplicarEliminacionLote()}
                  >
                    {enCurso ? 'Eliminando…' : `Eliminar ${n} clase${n === 1 ? '' : 's'}`}
                  </button>
                </div>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>

      <Dialog open={reasignarLote !== null} onOpenChange={open => !open && setReasignarLote(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[15px] font-semibold text-foreground">
              {(() => {
                const n = reasignarLote ? loteReasignable(reasignarLote.instructorId).mueven.length : 0;
                return `¿Pasar ${n} clase${n === 1 ? '' : 's'} a ${reasignarLote?.nombre}?`;
              })()}
            </DialogTitle>
          </DialogHeader>
          {reasignarLote && (() => {
            const { mueven, descartadas, alumnas } = loteReasignable(reasignarLote.instructorId);
            return (
              <>
                <p className="text-[13px] text-muted-foreground mt-2">
                  {alumnas === 0
                    ? 'No hay ningún cliente apuntado en esas clases.'
                    : <>Hay <strong className="text-foreground">{alumnas} cliente{alumnas === 1 ? '' : 's'}</strong> apuntada{alumnas === 1 ? '' : 's'} en total. Si avisas, {alumnas === 1 ? 'recibe' : 'reciben'} un correo por cada clase suya que cambie.</>}
                  {descartadas > 0 && (
                    <> {descartadas} de las marcadas no se {descartadas === 1 ? 'mueve' : 'mueven'}: ya {descartadas === 1 ? 'la da' : 'las da'} ese instructor, o la clase ya empezó.</>
                  )}
                </p>
                <div className="flex flex-wrap gap-2 mt-4">
                  <button
                    disabled={reasignando}
                    className="flex-1 justify-center py-2.5 rounded-xl border border-border text-[13px] font-medium text-foreground hover:bg-muted transition-colors disabled:opacity-50"
                    onClick={() => setReasignarLote(null)}
                  >
                    Cancelar
                  </button>
                  <button
                    disabled={reasignando || mueven.length === 0}
                    className="flex-1 justify-center py-2.5 rounded-xl border border-border text-[13px] font-medium text-foreground hover:bg-muted transition-colors disabled:opacity-50"
                    onClick={() => void aplicarReasignacionLote(reasignarLote.instructorId, false)}
                  >
                    Cambiar sin avisar
                  </button>
                  <button
                    disabled={reasignando || mueven.length === 0}
                    className="flex-1 justify-center py-2.5 rounded-xl bg-brand text-brand-foreground text-[13px] font-bold hover:opacity-90 transition-opacity disabled:opacity-50"
                    onClick={() => void aplicarReasignacionLote(reasignarLote.instructorId, true)}
                  >
                    {reasignando ? 'Cambiando…' : alumnas === 0 ? 'Cambiar' : 'Cambiar y avisar'}
                  </button>
                </div>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>

      <Dialog open={avisoInstructora !== null} onOpenChange={open => !open && setAvisoInstructora(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[15px] font-semibold text-foreground">
              ¿Aviso {avisoInstructora?.apuntadas === 0
                ? 'a los clientes apuntados'
                : avisoInstructora?.apuntadas === 1 ? 'al cliente' : `a los ${avisoInstructora?.apuntadas} clientes`}?
            </DialogTitle>
          </DialogHeader>
          <p className="text-[13px] text-muted-foreground mt-2">
            Has cambiado quién da la clase{avisoInstructora?.instructora ? <>: ahora la da <strong className="text-foreground">{avisoInstructora.instructora}</strong></> : null}.
            {' '}Puedo avisarlas por email y por la app. El horario y la sala no cambian.
          </p>
          <div className="flex gap-2 mt-4">
            <button
              className="flex-1 justify-center py-2.5 rounded-xl border border-border text-[13px] font-medium text-foreground hover:bg-muted transition-colors"
              onClick={() => setAvisoInstructora(null)}
            >
              No hace falta
            </button>
            <button
              className="flex-1 justify-center py-2.5 rounded-xl bg-brand text-brand-foreground text-[13px] font-bold hover:opacity-90 transition-opacity"
              onClick={() => {
                const aviso = avisoInstructora;
                setAvisoInstructora(null);
                if (!aviso) return;
                void avisarCambioInstructora(aviso);
              }}
            >
              Sí, avisar
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Fase 2: confirmación al arrastrar una clase con clientas apuntadas ──── */}
      <Dialog open={confirmarArrastre !== null} onOpenChange={open => !open && setConfirmarArrastre(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[15px] font-semibold text-foreground">
              ¿Mover {confirmarArrastre?.destinoTexto} y avisar{' '}
              {confirmarArrastre?.apuntadas === 1 ? 'al cliente' : `a los ${confirmarArrastre?.apuntadas} clientes`}?
            </DialogTitle>
          </DialogHeader>
          <p className="text-[13px] text-muted-foreground mt-2">
            Hay reservas confirmadas en esta clase: al moverla les avisamos por email del nuevo horario.
          </p>
          {(confirmarArrastre?.plazasFijas ?? 0) > 0 && (
            <p className="text-[13px] text-muted-foreground mt-2">
              {avisoPlazaFijaNoSeMueve(confirmarArrastre?.plazasFijas ?? 0)}
            </p>
          )}
          <div className="flex gap-2 mt-4">
            <button
              className="flex-1 justify-center py-2.5 rounded-xl border border-border text-[13px] font-medium text-foreground hover:bg-muted transition-colors"
              onClick={() => setConfirmarArrastre(null)}
            >
              Cancelar
            </button>
            <button
              className="flex-1 justify-center py-2.5 rounded-xl bg-brand text-brand-foreground text-[13px] font-bold hover:opacity-90 transition-opacity"
              onClick={() => {
                const c = confirmarArrastre;
                setConfirmarArrastre(null);
                if (!c) return;
                void ejecutarMoverSesion(c.sesionId, c.nuevoSalaId, c.nuevoInicio, c.nuevoFin);
              }}
            >
              Mover y avisar
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Punto 4: diálogos de CUBRIR / OFRECER / AJUSTAR_AFORO ───────────────── */}
      {dialogoAccion?.tipo === 'OFRECER' && (
        <DialogoDecision
          abierto
          titulo="Ofrecer la plaza libre"
          cuerpo={<p>Se ofrecerá el hueco libre a la siguiente persona en lista de espera. Si no pides plan para reservar, o ahora no vendes ninguno, no se comprueba que lo tenga.</p>}
          onConfirmar={() => void ejecutarOfrecerPlaza(dialogoAccion.sesionId)}
          textoConfirmar="Ofrecer plaza"
          onCerrar={() => setDialogoAccion(null)}
        />
      )}

      {dialogoAccion?.tipo === 'AJUSTAR_AFORO' && (() => {
        const s = datosVista?.sesiones.find(x => x.id === dialogoAccion.sesionId);
        if (!s) return null;
        const sala = datosVista?.salas.find(x => x.id === s.salaId);
        if (!sala) return null;
        const r = reservasPorSesion.get(s.id) ?? [];
        const confirmadas = r.filter(x => x.estado === 'CONFIRMADA' || x.estado === 'ASISTIDA').length;
        const permitido = puedeAjustarAforoASalaCapacidad(confirmadas, sala.capacidad);
        return (
          <DialogoDecision
            abierto
            titulo={`Ajustar aforo a ${sala.capacidad}`}
            cuerpo={<p>{permitido
              ? `Se bajará el aforo de esta clase a ${sala.capacidad} (capacidad de ${sala.nombre}). No afecta a ningún cliente confirmado.`
              : motivoAforoBloqueado(confirmadas, sala.capacidad)}</p>}
            onConfirmar={permitido ? () => void ejecutarAjustarAforo(s.id, sala.capacidad) : null}
            textoConfirmar="Ajustar"
            onCerrar={() => setDialogoAccion(null)}
          />
        );
      })()}

      {/* ── Reportar/editar incidencia (necesario para que el estado INCIDENCIA sea alcanzable) ── */}
      <Dialog open={dialogoIncidencia !== null} onOpenChange={open => !open && setDialogoIncidencia(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[15px] font-semibold text-foreground">Incidencia de esta clase</DialogTitle>
          </DialogHeader>
          <textarea
            className={inputCls + ' resize-none h-24 mt-2'}
            placeholder="Ej. sala sin luz, gotera, se ha ido la calefacción..."
            value={dialogoIncidencia?.texto ?? ''}
            onChange={e => setDialogoIncidencia(prev => prev && { ...prev, texto: e.target.value })}
          />
          <p className="text-[11px] text-muted-foreground mt-1">Una nota para tu equipo, solo en esta clase. Déjalo en blanco y guarda para borrarla.</p>
          {/* ⚠️ El ejemplo de este campo era «reformer averiado», y aquí eso no
              hace nada: es una nota de texto. Quien de verdad baja el aforo de
              todas las clases de esa sala es «Averías de máquina»
              (en Salas, dentro de Configuración), y con el ejemplo anterior la propietaria
              escribía la avería aquí, se quedaba tranquila y seguía vendiendo
              una plaza que no existía. Dos cosas con el mismo vocabulario y
              distinto efecto: ahora esta se queda con lo que sí resuelve y
              señala a la otra. */}
          <Link
            href="/configuracion?tab=estudio&abrir=salas"
            className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-brand-medio hover:underline"
          >
            ¿Se ha averiado una máquina? Márcalo en Salas y baja el aforo solo
            <ChevronRight size={12} />
          </Link>
          <div className="flex gap-2 mt-4">
            <button className="flex-1 justify-center py-2.5 rounded-xl border border-border text-[13px] font-medium text-foreground hover:bg-muted transition-colors" onClick={() => setDialogoIncidencia(null)}>
              Cancelar
            </button>
            <button className="flex-1 justify-center py-2.5 rounded-xl bg-brand text-brand-foreground text-[13px] font-bold hover:opacity-90 transition-opacity" onClick={guardarIncidencia}>
              Guardar
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Con la columna (panel nuevo), cabecera y rejilla a su derecha; sin ella, el mismo árbol de siempre. */
function ConColumna({ columna, children }: { columna: React.ReactNode | null; children: React.ReactNode }) {
  if (!columna) return <>{children}</>;
  return (
    <div className="flex min-h-0 flex-1">
      {columna}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
    </div>
  );
}
