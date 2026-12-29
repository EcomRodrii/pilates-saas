'use client';

import { origenPublico } from '@/lib/legal-info';
import { AyudaDelPaso } from '@/components/guia/ayuda-del-paso';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useId, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useStudio } from '@/lib/studio-context';
import type { Instructor, Rol, Sesion, TipoClase } from '@/lib/types';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { MarcoFormulario } from '@/components/configuracion/tipo-clase/marco';
import { Campo, Tarjeta, areaCls, botonPrincipal, botonSecundario, campoCls } from '@/components/configuracion/tipo-clase/piezas';
import {
  Plus, Pencil, Trash2, Users, Mail, Phone, Calendar, Check, X, ShieldCheck, KeyRound, History,
  CalendarClock, CalendarOff, Copy, Star, Search, MoreVertical, Camera, Loader2, Clock, Download,
  ChevronLeft, ChevronRight, Plane, Stethoscope, AlertTriangle, MessageCircle, Bell, Euro, TrendingUp,
  Network, ArrowLeftRight,
  ChevronDown, SlidersHorizontal,
} from 'lucide-react';
import { ProfileAvatar, AvatarPicker } from '@/components/ui/profile-avatar';
import { formatFechaHora, formatFechaLarga, uid as generarId, cn, hoyEnEstudio, masDias, cuandoEstudio, fechaLargaEstudio, horaEstudio } from '@/lib/utils';
import { mapLimit } from '@/lib/concurrency';
import { resumenHoras } from '@/lib/equipo/horas-contrato.ts';
import { subirFotoInstructor, eliminarFotoInstructor, validarFotoPerfil } from '@/lib/portal-storage';
import {
  generarEnlaceDisponibilidad, listarValoraciones, listarAusencias, crearAusencia, borrarAusencia,
  avisarCambioClaseServidor,
  leerTarifasEquipo, actualizarTarifaInstructor, tarjetasEquipo,
  type ValoracionDetalle, type AusenciaInstructora,
} from '@/lib/api-client';
import { usePanelMovil } from '@/lib/panel/panel-movil';
import { HojaMovil } from '@/components/ui/hoja-movil';
import { PageHeader } from '@/components/ui/page-header';
import { AvisoControlHorario } from '@/components/equipo/aviso-control-horario';
import { AvisoRegistroDeCambios } from '@/components/equipo/aviso-registro-de-cambios';
import { EliminarPersonaDialog } from '@/components/equipo/eliminar-persona-dialog';
import { NOMBRE_PERSONA_ELIMINADA, puedeEliminarDefinitivamente } from '@/lib/equipo/eliminar-persona-reglas';
import { seAnotanSusCambios } from '@/lib/auditoria/aviso-equipo';
import { EmptyState } from '@/components/ui/empty-state';
import { esRutaCongelada } from '@/lib/frozen-features';
import { Toast, useToast } from '@/components/ui/toast';
import { invitarAlEquipo } from '@/lib/api-client';
import { ausenciaHoy, AUSENCIA_ETIQUETA } from '@/lib/ausencias';
import { useRol } from '@/lib/permisos';
import { rolesQuePuedeAsignar, puedeGestionarEquipo, puedeVer, ETIQUETA_ROL } from '@/lib/permisos-reglas';
import { reiniciaAccesoAlCambiarEmail } from '@/lib/equipo/reinicio-acceso';
import { cambiosDeFicha, type CamposFicha } from '@/lib/equipo/cambios-ficha';
import {
  DIAS, DIAS_LARGOS, estado as estadoTarjeta, cifras as cifrasTarjeta, accion as accionTarjeta,
  filtrar as filtrarMiembros, ordenar as ordenarMiembros, ordenesDisponibles, situacionDe,
  horas as textoHoras, horasCsv, valoracionMedia,
  type MiembroCompleto, type FiltroEstado, type FiltroRol, type Orden, type Situacion, type AccionTipo,
} from '@/lib/equipo-tarjetas.ts';
import { ERROR_RED } from '@/lib/errores';
import { enlaceWhatsApp } from '@/lib/decision/mensajes-socia';
import { enlaceInvitacionWhatsApp } from '@/lib/equipo/invitacion-whatsapp';
import { useInterruptor } from '@/lib/estudio/interruptores-cliente';
import { usePanelNuevo } from '@/lib/estudio/panel-nuevo-cliente';
import { MenuAcciones, type AccionMenu } from '@/components/ui/menu-acciones';
import { BotonVivo, PantallaVacia, colorDeOcupacion } from '@/components/dashboard/vivo';
import { BOTON_BORDE, BOTON_MENU, PestanasVivas } from '@/components/dashboard/vivo-seccion';
import { CifrasEquipo, SemanaDelEquipo } from '@/components/equipo/resumen-equipo';
import { fichaConEseCorreo, imparteClases, nombreEnLista, queImparten } from '@/lib/equipo';

type FiltroEstadoEquipo = FiltroEstado;

// Enlaces sin login que la propietaria puede mandar a una instructora. Scopes
// separados a propósito (mínimo privilegio): el de disponibilidad no permite
// desconvocar clases. Ver lib/sustituciones/token.ts.
type EnlaceScope = 'disponibilidad' | 'reportar_baja';

const TEXTOS_ENLACE: Record<EnlaceScope, { titulo: string; explicacion: string; whatsapp: string; menu: string }> = {
  disponibilidad: {
    titulo: 'Enlace de disponibilidad',
    explicacion: 'Lo abre en el móvil y marca cuándo puede cubrir clases en unos segundos, sin descargar nada ni crear cuenta.',
    whatsapp: 'marca aquí tu disponibilidad para cubrir clases (30 seg, sin instalar nada):',
    menu: 'Enlace de disponibilidad',
  },
  reportar_baja: {
    titulo: 'Enlace para avisar de una baja',
    explicacion: 'Lo abre en el móvil el día que no pueda dar una clase y avisa ella misma: nosotros buscamos sustituta y te avisamos. Sin que tenga que llamarte.',
    whatsapp: 'guárdate este enlace: si algún día no puedes dar una clase, avisas desde aquí y buscamos sustituta (sin instalar nada):',
    menu: 'Enlace para avisar de una baja',
  },
};

const COLORES = ['#F7A6C4', '#14B8A6', '#7C3AED', '#EC4899', '#059669', '#0EA5E9', '#D97706', '#DC2626'];

const inputCls = 'w-full rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15 transition-all';
const labelCls = 'text-[12px] font-semibold text-foreground block mb-1.5';

// Auditoría integral 2026-08-21: ETIQUETA_ROL (lib/permisos-reglas.ts) es
// ahora la fuente única de "cómo se llama este rol" — ROL_DESC (abajo) sigue
// aquí porque es contenido propio de esta pantalla (descripción larga del
// selector de rol), no un catálogo duplicado en más sitios.
const ROL_DESC: Record<Rol, string> = {
  PROPIETARIO: 'Acceso total: negocio, marketing, automatizaciones y equipo.',
  MANAGER: 'Lleva el día a día de la sede: horario, clientes, lista de espera, sustituciones y equipo. No ve facturación, informes de ingresos ni ajustes del negocio, y no puede dar acceso de propietario.',
  RECEPCION: 'Reservas, clientes, cobros y caja, sin acceso a marketing, informes ni ajustes del negocio.',
  INSTRUCTOR: 'Calendario, citas (sin precios), miembros, oferta digital, comunidad y mensajería, sin datos de facturación.',
};

// `tempId` es el id que usará la ficha si es de alta: se genera al abrir el
// modal (no al guardar) para poder subir la foto ANTES de que la instructora
// exista en BD — el storage necesita una clave estable desde el primer upload.
type Form = { tempId: string; nombre: string; email: string; telefono: string; color: string; avatar: string | null; fotoUrl: string | null; activo: boolean; rol: Rol; bio: string };
/** Lo que se guarda de una ficha, normalizado igual al abrir y al guardar. */
function fichaDesdeForm(f: Form): CamposFicha {
  return {
    nombre: f.nombre.trim(),
    email: f.email.trim() || null,
    telefono: f.telefono.trim() || null,
    color: f.color,
    avatar: f.avatar,
    fotoUrl: f.fotoUrl,
    activo: f.activo,
    rol: f.rol,
    bio: f.bio.trim() || null,
  };
}

const emptyForm = (): Form => ({ tempId: `ins-${generarId()}`, nombre: '', email: '', telefono: '', color: '#F7A6C4', avatar: null, fotoUrl: null, activo: true, rol: 'INSTRUCTOR', bio: '' });

const ORDEN_LABEL: Record<Orden, string> = {
  'nombre-az': 'Nombre A-Z', 'nombre-za': 'Nombre Z-A', 'mas-clases': 'Más clases',
  'peor-ocupacion': 'Peor ocupación', 'mayor-coste': 'Mayor coste',
};
const ESTADO_LABEL: Record<FiltroEstadoEquipo, string> = { activas: 'Activas', inactivas: 'Inactivas', todas: 'Todas' };

// Una franja de color por situación (I-4 del rediseño). `mostrador` y `flojo`
// no tenían token propio en globals.css — el resto (clase/libre/direccion) sí
// reutiliza brand/success/muted, como pide la tarea.
const SITUACION_ESTILO: Record<Situacion, { fondo: string; tinta: string; punto: string }> = {
  clase: { fondo: 'bg-success/10', tinta: 'text-success', punto: 'bg-success' },
  mostrador: { fondo: 'bg-sky-500/10', tinta: 'text-sky-700 dark:text-sky-400', punto: 'bg-sky-600' },
  flojo: { fondo: 'bg-rose-500/10', tinta: 'text-rose-700 dark:text-rose-400', punto: 'bg-rose-600' },
  // Mismo tono que "flojo" (ámbar/rosa de aviso) pero distinguible: esto no
  // es "sus clases van mal", es "puede que ya ni trabaje aquí".
  inactiva: { fondo: 'bg-amber-500/10', tinta: 'text-amber-700 dark:text-amber-400', punto: 'bg-amber-600' },
  libre: { fondo: 'bg-muted', tinta: 'text-muted-foreground', punto: 'bg-muted-foreground/40' },
  direccion: { fondo: 'bg-brand/10', tinta: 'text-brand-secondary', punto: 'bg-brand-secondary' },
};

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

const sinSuscripcion = () => () => {};

export default function EquipoPage() {
  const miRol = useRol();
  const gestiona = miRol !== 'INSTRUCTOR';
  const uid = useId();
  const router = useRouter();
  const { instructores, sesiones, tiposClase, salas, reservas, addInstructor, updateInstructor, deleteInstructor, actividadReciente, dependencySnapshots, studio, dataLoaded } = useStudio();
  // «Avisar por WhatsApp» a quien está sin acceso (P3.14, opción B), apagado tras
  // `EQUIPO_INVITAR_WHATSAPP`. El WhatsApp NUNCA lleva el enlace de invitación:
  // ver `lib/equipo/invitacion-whatsapp.ts`.
  const avisarPorWhatsApp = useInterruptor('invitarWhatsApp', studio?.id);
  // Panel nuevo (interruptor `panelNuevo`, 14-oct-2026): cifras de color arriba,
  // el reparto de la semana, quién no está y un vacío que enseña. Apagado, la
  // pantalla es la de siempre: todo lo nuevo va detrás de esto.
  const panelNuevo = usePanelNuevo();
  // El dominio de la app: el de producción (como el correo de invitación) y, si
  // no está configurado, el de la pestaña ('' al pintar en el servidor).
  const origenPestana = useSyncExternalStore(sinSuscripcion, () => window.location.origin, () => '');
  const origen = origenPublico(process.env.NEXT_PUBLIC_APP_URL || origenPestana);
  // A quién se le ha mandado la invitación por correo en esta pantalla: a gerencia
  // y recepción solo se les dice «mira tu correo» si es verdad.
  const [invitadosAhora, setInvitadosAhora] = useState<ReadonlySet<string>>(() => new Set());

  const [tab, setTab] = useState<'equipo' | 'actividad'>('equipo');
  const [modal, setModal] = useState<'nuevo' | 'editar' | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState<Form>(emptyForm());
  // Cómo estaba la ficha al abrirla: al guardar solo se manda lo que difiere
  // (ver `lib/equipo/cambios-ficha.ts`).
  const [fichaAbierta, setFichaAbierta] = useState<CamposFicha | null>(null);
  const [subiendoFoto, setSubiendoFoto] = useState(false);
  const [errorFoto, setErrorFoto] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [errorGuardar, setErrorGuardar] = useState('');
  const { message: toastMsg, variant: toastVariant, show: showToast, showError: showToastError, dismiss: dismissToast } = useToast();
  const [invitarAhora, setInvitarAhora] = useState(false);
  const [invitando, setInvitando] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [confirmDel, setConfirmDel] = useState<Instructor | null>(null);
  // «Eliminar definitivamente» (art. 17): solo la propietaria, y solo a alguien ya de baja.
  const [eliminarDef, setEliminarDef] = useState<{ id: string; nombre: string } | null>(null);
  const [eliminando, setEliminando] = useState(false);
  const [enlace, setEnlace] = useState<
    { instructor: MiembroCompleto; scope: EnlaceScope; url: string | null; loading: boolean; error: string | null; copiado: boolean } | null
  >(null);

  // La rejilla de tarjetas: un único fetch a un endpoint que ya recorta cada
  // ficha al rol de quien mira (ver app/api/equipo/tarjetas/route.ts). Se
  // repite cada vez que cambia `instructores` (tras un alta/edición/baja).
  const [tarjetas, setTarjetas] = useState<MiembroCompleto[]>([]);
  const [cargandoTarjetas, setCargandoTarjetas] = useState(true);
  // ⚠️ Un fallo de carga NO es un equipo vacío. Antes `tarjetasEquipo()`
  // devolvía `[]` ante un 500 o un corte de red, y esta pantalla lo pintaba
  // como «Aún no hay nadie en el equipo» — con su botón invitando a dar de
  // alta otra vez a instructoras que ya existen.
  const [falloTarjetas, setFalloTarjetas] = useState(false);
  const recargarTarjetas = useCallback(() => {
    tarjetasEquipo().then(items => {
      setFalloTarjetas(items === null);
      setTarjetas(items ?? []);
      setCargandoTarjetas(false);
    });
  }, []);
  useEffect(() => { recargarTarjetas(); }, [recargarTarjetas, instructores]);

  // Red de seguridad además de Realtime (studio-context.tsx): si por lo que
  // sea (token rotado, conexión que se cayó un instante) el canal se pierde
  // algún evento, volver a esta pestaña ya refresca la rejilla sin necesidad
  // de recargar la página entera.
  useEffect(() => {
    function onVisible() { if (document.visibilityState === 'visible') recargarTarjetas(); }
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [recargarTarjetas]);

  // Ausencias vigentes del estudio → distintivo "De vacaciones/De baja" en la lista.
  const [ausencias, setAusencias] = useState<AusenciaInstructora[]>([]);
  // Tarifa por hora — solo se usa para prefilling el formulario de edición
  // (PROPIETARIO/MANAGER pueden fijarla, decisión ya cerrada); la rejilla
  // nunca la pinta directamente, así que no es una fuga nueva.
  const [tarifas, setTarifas] = useState<Record<string, number | null>>({});
  const [relaciones, setRelaciones] = useState<Record<string, 'CONTRATADA' | 'AUTONOMA' | null> | null>(null);
  const [tarifaHoraInput, setTarifaHoraInput] = useState('');
  // Horas semanales de contrato: mismo origen (instructor_tarifas) y mismo
  // criterio de privacidad que la tarifa — se lee para el formulario y para el
  // diálogo de horas, nunca se pinta en la rejilla.
  const [horasContrato, setHorasContrato] = useState<Record<string, number | null>>({});
  const [horasContratoInput, setHorasContratoInput] = useState('');
  const horasContratoValidas = horasContratoInput.trim() === ''
    || (Number.isFinite(Number(horasContratoInput)) && Number(horasContratoInput) >= 0 && Number(horasContratoInput) <= 168);
  // El `min={0}` del input es solo una pista visual del navegador — no impide
  // escribir un negativo. El servidor (app/api/equipo/tarifas/route.ts) ya lo
  // rechazaba con un 400 y su mensaje de error, pero el diálogo se cerraba
  // igual (updateInstructor había ido bien) y ese error solo se veía en un
  // toast fácil de perder — parecía que "no había pasado nada" (#869).
  // Bloquear el guardado aquí, antes del round-trip, lo hace imposible de
  // pasar por alto.
  const tarifaValida = tarifaHoraInput.trim() === ''
    || (Number.isFinite(Number(tarifaHoraInput)) && Number(tarifaHoraInput) >= 0 && Number(tarifaHoraInput) <= 999.99);

  useEffect(() => {
    let vivo = true;
    listarAusencias().then(r => { if (vivo) setAusencias(r); });
    if (gestiona) {
      leerTarifasEquipo().then(leidas => {
        if (!vivo) return;
        const r = leidas ?? [];
        setTarifas(Object.fromEntries(r.map(t => [t.instructorId, t.tarifaHora])));
        setHorasContrato(Object.fromEntries(r.map(t => [t.instructorId, t.horasSemanalesContrato])));
        // `null` = no se han podido leer: el aviso de control horario se calla
        // antes que decir «falta decirlo» de alguien de quien no lo sabemos.
        setRelaciones(leidas ? Object.fromEntries(leidas.map(t => [t.instructorId, t.relacionLaboral ?? null])) : null);
      });
    }
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Filtros + orden ──────────────────────────────────────────────────────
  const [busca, setBusca] = useState('');
  const [estadoF, setEstadoF] = useState<FiltroEstadoEquipo>('activas');
  const [filtroRol, setFiltroRol] = useState<FiltroRol>('todos');
  const [orden, setOrden] = useState<Orden>('nombre-az');
  const ordenesPermitidos = useMemo(() => ordenesDisponibles(miRol), [miRol]);

  const filtrados = useMemo(
    () => filtrarMiembros(tarjetas, { busca, estadoF, rol: filtroRol }),
    [tarjetas, busca, estadoF, filtroRol],
  );
  const ordenados = useMemo(() => ordenarMiembros(filtrados, orden), [filtrados, orden]);
  const hayFiltro = busca.trim() !== '' || filtroRol !== 'todos';

  // ── Menú "…" de una tarjeta y detalle de día de la semana: un único oyente
  // de documento para toda la pantalla, no uno por tarjeta. ──────────────────
  // En el teléfono con la forma nueva: el equipo en filas, y cada persona en una hoja con todo lo de su tarjeta.
  const formaMovil = usePanelMovil() && panelNuevo;
  const [verMiembro, setVerMiembro] = useState<string | null>(null);
  const [verFiltros, setVerFiltros] = useState(false);
  const [menuCardId, setMenuCardId] = useState<string | null>(null);
  const [diaSel, setDiaSel] = useState<{ id: string; i: number } | null>(null);
  useEffect(() => {
    function alPulsar(e: PointerEvent) {
      if (!menuCardId) return;
      const target = e.target as HTMLElement;
      if (target.closest?.('[data-menu-equipo]')) return;
      setMenuCardId(null);
    }
    function alTeclear(e: KeyboardEvent) {
      if (e.key === 'Escape') { setMenuCardId(null); setDiaSel(null); }
    }
    document.addEventListener('pointerdown', alPulsar, true);
    document.addEventListener('keydown', alTeclear);
    return () => {
      document.removeEventListener('pointerdown', alPulsar, true);
      document.removeEventListener('keydown', alTeclear);
    };
  }, [menuCardId]);

  // ── Reordenar sin saltos: la Web Animations API compone la transición, no
  // recalcula layout. Solo se anima cuando el ORDEN de verdad cambia (no al
  // teclear, no al abrir un menú) y nunca si `prefers-reduced-motion`. ───────
  const reducedMotion = usePrefersReducedMotion();
  const fichaRefs = useRef(new Map<string, HTMLElement>());
  const cajasPrevias = useRef(new Map<string, DOMRect>());
  const ordenPrevio = useRef<string | null>(null);
  const ordenClave = ordenados.map(m => m.id).join('|');
  useLayoutEffect(() => {
    const cambio = ordenPrevio.current !== null && ordenPrevio.current !== ordenClave;
    if (cambio && !reducedMotion) {
      fichaRefs.current.forEach((el, id) => {
        if (!el || !el.isConnected) return;
        const antes = cajasPrevias.current.get(id);
        if (!antes) return;
        const ahora = el.getBoundingClientRect();
        const dx = antes.left - ahora.left;
        const dy = antes.top - ahora.top;
        if (Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
        el.animate(
          [{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }],
          { duration: 420, easing: 'cubic-bezier(.2,.9,.25,1)', composite: 'add' },
        );
      });
    }
    ordenPrevio.current = ordenClave;
    const snapshot = new Map<string, DOMRect>();
    fichaRefs.current.forEach((el, id) => { if (el?.isConnected) snapshot.set(id, el.getBoundingClientRect()); });
    cajasPrevias.current = snapshot;
    // Solo depende de la CLAVE de orden, no de `ordenados` entero: escribir en
    // el buscador no debe disparar esto salvo que el conjunto/orden cambie de
    // verdad.
  }, [ordenClave, reducedMotion]);

  // ── "Enlace copiado ✓" + aviso con Deshacer (5 s) ───────────────────────
  const [pedido, setPedido] = useState<Record<string, boolean>>({});
  const [aviso, setAviso] = useState<{ texto: string; deshacer: (() => void) | null } | null>(null);
  const avisoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lanzarAviso = useCallback((texto: string, deshacer?: () => void) => {
    if (avisoTimer.current) clearTimeout(avisoTimer.current);
    setAviso({ texto, deshacer: deshacer ?? null });
    avisoTimer.current = setTimeout(() => setAviso(null), 5000);
  }, []);

  const [verValor, setVerValor] = useState<Instructor | null>(null);
  const [verHoras, setVerHoras] = useState<Instructor | null>(null);
  const [reasignarDe, setReasignarDe] = useState<Instructor | null>(null);
  const [verAusencias, setVerAusencias] = useState<Instructor | null>(null);

  function instructorDe(m: MiembroCompleto): Instructor | null {
    return instructores.find(i => i.id === m.id) ?? null;
  }

  async function abrirEnlace(m: MiembroCompleto, scope: EnlaceScope) {
    setEnlace({ instructor: m, scope, url: null, loading: true, error: null, copiado: false });
    const r = await generarEnlaceDisponibilidad(m.id, scope);
    setEnlace(prev => (prev && prev.instructor.id === m.id && prev.scope === scope
      ? { ...prev, loading: false, url: 'url' in r ? r.url : null, error: 'error' in r ? r.error : null }
      : prev));
  }
  async function copiarEnlace(url: string) {
    try { await navigator.clipboard.writeText(url); } catch { /* el input readonly permite copiar a mano */ }
    setEnlace(prev => (prev ? { ...prev, copiado: true } : prev));
  }

  // La acción principal de la tarjeta ("Pedirle disponibilidad" → copia el
  // enlace directamente, sin abrir diálogo — mismo criterio que pedía el
  // rediseño). El resto de tipos de acción abren lo que ya existía.
  async function ejecutarAccion(m: MiembroCompleto, tipo: AccionTipo) {
    if (tipo === 'avisos') { lanzarAviso('Tus avisos están arriba, en la campana de notificaciones.'); return; }
    if (tipo === 'mensaje') { router.push('/mensajeria'); return; }
    if (tipo === 'hecho') { lanzarAviso('El enlace sigue en tu portapapeles.'); return; }
    if (tipo === 'horas') { setMenuCardId(null); setVerHoras(instructorDe(m)); return; }
    // 'pedir'
    const r = await generarEnlaceDisponibilidad(m.id, 'disponibilidad');
    if ('error' in r) { lanzarAviso(`No se ha podido generar el enlace: ${r.error}`); return; }
    try { await navigator.clipboard.writeText(r.url); } catch { /* el diálogo secundario del menú permite copiar a mano */ }
    setPedido(prev => ({ ...prev, [m.id]: true }));
    lanzarAviso(`Enlace de disponibilidad de ${m.nombre.split(' ')[0]} copiado`, () => {
      setPedido(prev => { const p = { ...prev }; delete p[m.id]; return p; });
      setAviso(null);
    });
  }

  // Carga semanal para el modal de horas/ausencias (siguen operando sobre
  // `sesiones` en crudo, como antes del rediseño).
  async function enviarInvitacion(i: Instructor) {
    setMenuCardId(null);
    setInvitando(i.id);
    // Sin red, `fetch` lanza: sin el catch el botón se quedaba en «Enviando…».
    const res = await invitarAlEquipo(i.id).catch(() => ({ error: ERROR_RED }));
    setInvitando(null);
    if ('ok' in res) {
      showToast(`Invitación enviada a ${res.email}`);
      setInvitadosAhora((prev) => new Set(prev).add(i.id));
    } else showToastError(res.error);
  }

  /** El wa.me del aviso, o null si está apagado o no hay nada cierto que decirle. */
  function avisoWhatsApp(m: MiembroCompleto): string | null {
    const slug = studio?.slug?.trim();
    if (!avisarPorWhatsApp || !puedeGestionarEquipo(miRol) || m.conAcceso || !slug || !origen) return null;
    return enlaceInvitacionWhatsApp({
      nombre: m.nombre, rol: m.rol, activo: m.activo, email: m.email, telefono: m.telefono,
      estudio: studio?.nombre ?? '', urlApp: `${origen}/portal/${encodeURIComponent(slug)}/acceso/elegir`,
      invitacionEnviada: invitadosAhora.has(m.id),
    });
  }

  // La ficha que se edita tiene usuario si tiene cuenta, correo o un rol de panel (misma regla que
  // la lista de Usuarios). Sin nada de eso es solo una ficha y su rol se elige aquí.
  const fichaEditada = modal === 'editar' ? instructores.find(i => i.id === editId) : undefined;
  const fichaConUsuario = puedeGestionarEquipo(miRol) && !!fichaEditada
    && (!!fichaEditada.authUserId || !!fichaEditada.email || (fichaEditada.rol ?? 'INSTRUCTOR') !== 'INSTRUCTOR');

  function openNuevo() { setForm(emptyForm()); setEditId(null); setErrorGuardar(''); setInvitarAhora(false); setModal('nuevo'); }

  // `/equipo?nuevo=1` abre el alta directamente: desde el calendario, cuando una
  // clase no se puede crear porque todavía no hay ninguna instructora. Se quita
  // de la URL para que recargar no vuelva a abrirlo.
  useEffect(() => {
    const qs = new URLSearchParams(window.location.search);
    if (qs.get('nuevo') !== '1' || !gestiona) return;
    qs.delete('nuevo');
    window.history.replaceState(null, '', window.location.pathname + (qs.size ? `?${qs}` : ''));
    // Una sola vez al montar, leyendo la URL: no hay cascada que evitar.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    openNuevo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // `/equipo?persona=<id>` (su ficha en Tentare Manager): su tarjeta a la vista, con todo lo que se le puede hacer abierto.
  // El menú y no «Editar»: sus tarifas llegan aparte, y editar antes de tenerlas las enseñaría vacías.
  const personaAbierta = useRef(false);
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('persona');
    if (personaAbierta.current || !id || !tarjetas.some(t => t.id === id)) return;
    personaAbierta.current = true;
    setMenuCardId(id);
    setVerMiembro(id); // en el teléfono, su hoja
    fichaRefs.current.get(id)?.scrollIntoView({ block: 'center' });
  }, [tarjetas]);
  function openEditar(m: MiembroCompleto) {
    const i = instructorDe(m);
    if (!i) return;
    const abierto: Form = { tempId: i.id, nombre: i.nombre, email: i.email ?? '', telefono: i.telefono ?? '', color: i.color, avatar: i.avatar ?? null, fotoUrl: i.fotoUrl ?? null, activo: i.activo, rol: i.rol, bio: i.bio ?? '' };
    setForm(abierto);
    setFichaAbierta(fichaDesdeForm(abierto));
    setEditId(i.id);
    const tarifaActual = tarifas[i.id];
    setTarifaHoraInput(tarifaActual == null ? '' : String(tarifaActual));
    const horasActuales = horasContrato[i.id];
    setHorasContratoInput(horasActuales == null ? '' : String(horasActuales));
    setModal('editar');
  }

  /** ¿Guardar este correo le reinicia el acceso? (`lib/equipo/reinicio-acceso.ts`) */
  function accesoSeReinicia(id: string, emailNuevo: string | null): boolean {
    const antes = instructores.find(x => x.id === id);
    if (!antes) return false;
    return reiniciaAccesoAlCambiarEmail({
      emailAntes: antes.email ?? null,
      emailNuevo,
      tieneCuenta: Boolean(antes.authUserId),
      rol: antes.rol ?? null,
      esPropia: Boolean(tarjetas.find(t => t.id === id)?.esYo),
    });
  }

  // Alta con el correo de alguien que está de baja: no se crea una segunda ficha, se reactiva la suya.
  const conEseCorreo = modal === 'nuevo' ? fichaConEseCorreo(instructores, form.email) : null;
  const deBaja = conEseCorreo && conEseCorreo.activo === false ? conEseCorreo : null;

  async function guardar() {
    if (!form.nombre.trim()) return;
    const fields = fichaDesdeForm(form);
    if (modal === 'nuevo') {
      setGuardando(true);
      setErrorGuardar('');
      // Al reactivar va el rol elegido ahora, no el que tuviera antes. El nombre y los demás datos se
      // quedan como estaban: el historial es de esa persona y el correo podría haberlo heredado otra.
      const res = deBaja
        ? await updateInstructor(deBaja.id, {
          activo: true, rol: fields.rol,
          ...(fields.rol === 'INSTRUCTOR' ? { daClases: true } : {}),
        })
        : await addInstructor({ ...fields, authUserId: null }, form.tempId);
      setGuardando(false);
      if (!res.ok) { setErrorGuardar(res.error); return; }
      if (deBaja && (deBaja.authUserId || !invitarAhora)) {
        showToast(`${deBaja.nombre} vuelve a estar en tu equipo, con su historial`);
      } else if (fields.email && invitarAhora) {
        const inv = await invitarAlEquipo(deBaja?.id ?? form.tempId);
        if ('ok' in inv) showToast(`${deBaja?.nombre ?? fields.nombre} ya está en tu equipo: invitación enviada a ${fields.email}`);
        // Medio fallo: la ficha sí, la invitación no. Hay algo que hacer: en rojo.
        else showToastError(`${deBaja?.nombre ?? fields.nombre} ya está en tu equipo, pero la invitación no salió: ${inv.error}`);
      } else if (fields.email) {
        showToast(`${fields.nombre} ya está en tu equipo: todavía sin invitar`);
      } else {
        showToast(`${fields.nombre} ya está en tu equipo`);
      }
    } else if (editId) {
      // Solo lo tocado: una pantalla abierta desde antes no puede reescribir el rol
      // (u otro dato) que alguien cambió mientras en otro sitio.
      const cambios = fichaAbierta ? cambiosDeFicha(fichaAbierta, fields) : fields;
      const sinCambiosFicha = Object.keys(cambios).length === 0;
      // Misma regla que el servidor: con el correo nuevo tendrá que volver a entrar.
      const reinicia = 'email' in cambios && accesoSeReinicia(editId, fields.email);
      if (!sinCambiosFicha) {
        const res = await updateInstructor(editId, cambios);
        if (!res.ok) { showToastError(res.error); setModal(null); return; }
      }
      const tarifaAnterior = tarifas[editId] ?? null;
      const tarifaNueva = tarifaHoraInput.trim() === '' ? null : Number(tarifaHoraInput);
      const horasAnteriores = horasContrato[editId] ?? null;
      const horasNuevas = horasContratoInput.trim() === '' ? null : Number(horasContratoInput);
      let mensaje = !reinicia ? 'Cambios guardados'
        : !fields.email ? `Cambios guardados: ${fields.nombre} se ha quedado sin acceso hasta que le pongas un correo`
          : `Cambios guardados: ${fields.nombre} tendrá que entrar con ${fields.email}: envíale la invitación`;
      // Tarifa y horas viven en la misma fila, así que van en la MISMA llamada:
      // dos PATCH seguidos sobre `instructor_tarifas` se pisan el uno al otro
      // (el upsert manda la fila entera con lo que traiga cada uno).
      const cambiaTarifa = tarifaNueva !== tarifaAnterior || horasNuevas !== horasAnteriores;
      if (sinCambiosFicha && !cambiaTarifa) mensaje = 'No había cambios que guardar';
      if (cambiaTarifa) {
        const r = await actualizarTarifaInstructor(editId, tarifaNueva, { horasSemanalesContrato: horasNuevas });
        if (r.ok) {
          setTarifas(prev => ({ ...prev, [editId]: tarifaNueva }));
          setHorasContrato(prev => ({ ...prev, [editId]: horasNuevas }));
        } else {
          mensaje = `Cambios guardados, pero la tarifa y las horas no se pudieron actualizar: ${r.error ?? ''}`;
        }
      }
      showToast(mensaje);
    }
    setModal(null);
  }

  async function handleFotoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const invalido = validarFotoPerfil(file);
    if (invalido) { setErrorFoto(invalido); return; }
    setErrorFoto('');
    setSubiendoFoto(true);
    const result = await subirFotoInstructor(form.tempId, file);
    setSubiendoFoto(false);
    if ('error' in result) { setErrorFoto(result.error); return; }
    setForm(f => ({ ...f, fotoUrl: result.url }));
    if (editId) { const res = await updateInstructor(editId, { fotoUrl: result.url }); if (!res.ok) setErrorFoto(res.error); }
  }

  async function handleEliminarFoto() {
    setSubiendoFoto(true);
    const result = await eliminarFotoInstructor(form.tempId);
    setSubiendoFoto(false);
    if ('error' in result) { setErrorFoto(result.error); return; }
    setForm(f => ({ ...f, fotoUrl: null }));
    if (editId) { const res = await updateInstructor(editId, { fotoUrl: null }); if (!res.ok) setErrorFoto(res.error); }
  }

  const activos = tarjetas.filter(m => m.activo).length;
  const sinRelacion = relaciones && puedeGestionarEquipo(miRol)
    ? instructores.filter(i => i.activo && i.rol === 'INSTRUCTOR' && !relaciones[i.id]).map(i => ({ id: i.id, nombre: i.nombre }))
    : [];
  const clasesEstaSemana = tarjetas.reduce((a, m) => a + m.semana.reduce((x, y) => x + y, 0), 0);
  const conAcceso = tarjetas.filter(m => m.conAcceso).length;
  const costeDelEquipo = tarjetas.reduce((a, m) => a + (m.esYo ? 0 : (m.costeMes ?? 0)), 0);

  // ── Panel nuevo: la cabecera ──────────────────────────────────────────────
  // La acción principal con el degradado del logo y «Rendimiento» con borde; el
  // resto de pantallas del equipo, en el ⋯ (en el móvil, todas: no caben cinco
  // botones en una fila). Los mismos permisos que la cabecera de siempre.
  const pantallasEquipo: (AccionMenu & { href: string })[] = puedeGestionarEquipo(miRol) ? [
    { href: '/equipo/rendimiento', texto: 'Rendimiento del equipo', icono: TrendingUp, nota: 'Retención y conversión de cada una, últimos 90 días', onClick: () => router.push('/equipo/rendimiento') },
    { href: '/equipo/tiempo-trabajado', texto: 'Tiempo trabajado', icono: Clock, nota: 'Las jornadas que fichan y las clases que dan', onClick: () => router.push('/equipo/tiempo-trabajado') },
    { href: '/equipo/liquidaciones', texto: 'Liquidaciones', icono: Euro, nota: 'Lo que le corresponde a cada una este mes', onClick: () => router.push('/equipo/liquidaciones') },
    // Tentare Network está congelado (lib/frozen-features.ts): vuelve solo al descongelarlo.
    ...(!esRutaCongelada('/network/buscar')
      ? [{ href: '/network/buscar', texto: 'Buscar en Tentare Network', icono: Network, onClick: () => router.push('/network/buscar') }]
      : []),
  ] : [];
  const [rendimiento, ...otrasPantallas] = pantallasEquipo;
  const accionesNuevas = (
    <>
      {pantallasEquipo.length > 0 && (
        <span className="sm:hidden">
          <MenuAcciones acciones={pantallasEquipo} claseBoton={BOTON_MENU} etiqueta="Más del equipo" />
        </span>
      )}
      {rendimiento && (
        <Link href={rendimiento.href} className={cn(BOTON_BORDE, 'hidden sm:inline-flex')}>
          <TrendingUp size={15} aria-hidden /> Rendimiento
        </Link>
      )}
      {otrasPantallas.length > 0 && (
        <span className="hidden sm:inline-flex">
          <MenuAcciones acciones={otrasPantallas} claseBoton={BOTON_MENU} etiqueta="Más del equipo" />
        </span>
      )}
      <span data-tour="equipo-nuevo" className="inline-flex">
        <BotonVivo Icono={Plus} onClick={openNuevo} label="Nuevo miembro" />
      </span>
    </>
  );

  const semanaDelEquipo = !cargandoTarjetas && tarjetas.length > 0 && (
    <SemanaDelEquipo
      tarjetas={tarjetas}
      ausencias={ausencias}
      onAbrirAusencias={gestiona ? (id) => { const i = instructores.find(x => x.id === id); if (i) setVerAusencias(i); } : undefined}
    />
  );
  const miembroAbierto = verMiembro ? tarjetas.find(m => m.id === verMiembro) ?? null : null;
  // Lo que abre otra ventana cierra antes el menú y la hoja de la persona: una encima de otra no se distinguirían.
  const cerrar = () => { setMenuCardId(null); setVerMiembro(null); };
  const propsDe = (m: MiembroCompleto) => ({
    m,
    rolViewer: miRol,
    gestiona,
    nueva: panelNuevo,
    daClases: instructorDe(m)?.daClases,
    relacion: puedeGestionarEquipo(miRol) && m.rol === 'INSTRUCTOR' ? (relaciones?.[m.id] ?? null) : null,
    pedido: !!pedido[m.id],
    diaSel: diaSel && diaSel.id === m.id ? diaSel.i : null,
    onDiaSel: (i: number) => setDiaSel(prev => (prev && prev.id === m.id && prev.i === i ? null : { id: m.id, i })),
    menuAbierto: menuCardId === m.id,
    onMenu: () => setMenuCardId(prev => (prev === m.id ? null : m.id)),
    onEditar: () => { cerrar(); openEditar(m); },
    onEliminar: () => { cerrar(); const i = instructorDe(m); if (i) setConfirmDel(i); },
    onEliminarDefinitivo: () => { cerrar(); setEliminarDef({ id: m.id, nombre: m.nombre }); },
    onValoraciones: () => { cerrar(); setVerValor(instructorDe(m)); },
    onHoras: () => { cerrar(); setVerHoras(instructorDe(m)); },
    onAusencias: () => { cerrar(); setVerAusencias(instructorDe(m)); },
    onEnlaceBaja: () => { cerrar(); abrirEnlace(m, 'reportar_baja'); },
    onReasignar: () => { cerrar(); setReasignarDe(instructorDe(m)); },
    ausente: ausenciaHoy(ausencias, m.id),
    invitando: invitando === m.id,
    onInvitar: () => { cerrar(); const i = instructorDe(m); if (i) enviarInvitacion(i); },
    avisoWhatsApp: avisoWhatsApp(m),
  });

  return (
    <div data-tour="equipo-vista" className="space-y-5">
      <PageHeader
        title="Equipo"
        description="Instructores y personal del estudio"
        actions={tab === 'equipo' && gestiona && (panelNuevo ? accionesNuevas : (
          <div className="flex items-center gap-2">
            {puedeGestionarEquipo(miRol) && (
              <>
                {/* Tentare Network está congelado en el panel (lib/frozen-features.ts):
                    el botón vuelve solo al quitarlo de RUTAS_CONGELADAS. */}
                {!esRutaCongelada('/network/buscar') && (
                  <Link href="/network/buscar" className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-border text-sm font-bold text-foreground hover:bg-muted transition-colors">
                    <Network size={16} /> Buscar en Tentare Network
                  </Link>
                )}
                <Link href="/equipo/rendimiento" className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-border text-sm font-bold text-foreground hover:bg-muted transition-colors">
                  <TrendingUp size={16} /> Rendimiento del equipo
                </Link>
                <Link href="/equipo/tiempo-trabajado" className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-border text-sm font-bold text-foreground hover:bg-muted transition-colors">
                  <Clock size={16} /> Tiempo trabajado
                </Link>
                <Link href="/equipo/liquidaciones" className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-border text-sm font-bold text-foreground hover:bg-muted transition-colors">
                  <Euro size={16} /> Liquidaciones
                </Link>
              </>
            )}
            <button onClick={openNuevo} data-tour="equipo-nuevo" className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-brand text-brand-foreground text-sm font-bold hover:brightness-95 transition-colors">
              <Plus size={16} /> Nuevo miembro
            </button>
          </div>
        ))}
      />

      {panelNuevo ? (
        <PestanasVivas
          etiqueta="Vista"
          valor={tab}
          onCambio={setTab}
          pestanas={[{ id: 'equipo', label: 'Equipo' }, { id: 'actividad', label: 'Actividad' }]}
        />
      ) : (
      <div className="flex gap-1 bg-card border border-border rounded-xl p-1 w-fit">
        {(['equipo', 'actividad'] as const).map(t => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
              tab === t ? 'bg-brand text-brand-foreground' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {t === 'equipo' ? 'Equipo' : 'Actividad'}
          </button>
        ))}
      </div>
      )}

      {tab === 'actividad' ? (
        <ActividadTab actividadReciente={actividadReciente} panelNuevo={panelNuevo} cargado={dataLoaded} />
      ) : (
      <>
      <AvisoControlHorario pendientes={sinRelacion} />
      {/* Solo la propietaria ve el libro de cambios de dinero: a ella se le recuerda que su equipo tiene que saberlo. */}
      {miRol === 'PROPIETARIO' && <AvisoRegistroDeCambios variante="pantalla" />}
      {/* ⚠️ Con la carga caída, `tarjetas` es [] y estas tres tarjetas dirían
          «0 miembros · 0 clases · 0 €» justo encima de un cartel que dice que
          no hemos podido cargar el equipo. Cero no es «no lo sé», y aquí no lo
          sabemos: la fila entera se calla. */}
      {panelNuevo ? (
        // Panel nuevo: cuatro cifras como las de la home y, debajo, la semana del
        // equipo. Con el equipo vacío no van: el vacío de abajo ya lo dice todo.
        !falloTarjetas && (cargandoTarjetas || tarjetas.length > 0) && (
          <>
            <CifrasEquipo
              tarjetas={tarjetas}
              cargando={cargandoTarjetas}
              esPropietaria={miRol === 'PROPIETARIO'}
              irACalendario={puedeVer(miRol, '/calendario')}
              irARendimiento={puedeGestionarEquipo(miRol)}
              irALiquidaciones={puedeGestionarEquipo(miRol)}
            />
            {!formaMovil && semanaDelEquipo}
          </>
        )
      ) : !falloTarjetas && (
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {[
          { label: 'Miembros', value: tarjetas.length, sub: `${activos} activos`, color: 'var(--brand)', bg: 'color-mix(in srgb, var(--brand) 10%, var(--card))', Icon: Users },
          { label: 'Clases esta semana', value: clasesEstaSemana, sub: 'programadas', color: 'var(--success)', bg: 'color-mix(in srgb, var(--success) 12%, var(--card))', Icon: Calendar },
          miRol === 'PROPIETARIO'
            ? { label: 'Coste del mes', value: costeDelEquipo.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }), sub: 'nóminas del equipo', color: 'var(--warning)', bg: 'color-mix(in srgb, var(--warning) 12%, var(--card))', Icon: Euro }
            : { label: 'Con acceso', value: conAcceso, sub: `de ${tarjetas.length} miembros`, color: 'var(--warning)', bg: 'color-mix(in srgb, var(--warning) 12%, var(--card))', Icon: ShieldCheck },
        ].map(({ label, value, sub, color, bg, Icon }) => (
          <div key={label} className="bg-card border border-border rounded-2xl p-4 flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{label}</span>
              <div className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ backgroundColor: bg }}>
                <Icon size={15} color={color} />
              </div>
            </div>
            <div>
              <p className="text-[26px] font-extrabold text-foreground leading-none tabular-nums">{value}</p>
              <p className="text-[11px] text-muted-foreground mt-1">{sub}</p>
            </div>
          </div>
        ))}
      </div>
      )}

      {/* Barra de filtros, fija al hacer scroll */}
      {tarjetas.length > 0 && formaMovil && (
        <>
          <label data-equipo-buscar className="relative block">
            <span className="sr-only">Buscar por nombre</span>
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar por nombre" className="w-full text-foreground placeholder:text-muted-foreground" />
          </label>
          <div className="pm-fila-filtros">
            <div className="overflow-x-auto">
              <div data-vivo="pildoras" role="group" aria-label="Estado">
                {(['activas', 'todas', 'inactivas'] as FiltroEstadoEquipo[]).map(v => (
                  <button key={v} type="button" aria-pressed={estadoF === v} onClick={() => setEstadoF(v)}>{ESTADO_LABEL[v]}</button>
                ))}
              </div>
            </div>
            <button type="button" className="pm-redondo" aria-haspopup="dialog" aria-label="Filtrar y ordenar" data-puestos={filtroRol !== 'todos' || undefined} onClick={() => setVerFiltros(true)}><SlidersHorizontal size={18} aria-hidden /></button>
          </div>
          <HojaMovil abierta={verFiltros} titulo="Filtrar y ordenar" alCerrar={() => setVerFiltros(false)} pie={<button type="button" className="pm-boton" onClick={() => setVerFiltros(false)}>{ordenados.length === 1 ? 'Ver a 1 persona' : `Ver a ${ordenados.length} personas`}</button>}>
            <div className="pm-ajustes">
              {gestiona && (
                <label>
                  <span>Rol</span>
                  <select value={filtroRol} onChange={e => setFiltroRol(e.target.value as FiltroRol)}>
                    {ROLES_FILTRO.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                  </select>
                </label>
              )}
              <label>
                <span>Ordenar</span>
                <select value={orden} onChange={e => setOrden(e.target.value as Orden)}>
                  {ordenesPermitidos.map(o => <option key={o} value={o}>{ORDEN_LABEL[o]}</option>)}
                </select>
              </label>
              {hayFiltro && <button type="button" onClick={() => { setBusca(''); setFiltroRol('todos'); }}><span>Quitar filtros</span></button>}
            </div>
          </HojaMovil>
        </>
      )}
      {tarjetas.length > 0 && !formaMovil && (
        <div data-equipo-filtros className="sticky top-0 z-30 -mx-1 px-1 py-2 flex items-center gap-2 flex-wrap bg-background/85 backdrop-blur-md">
          <div data-equipo-buscar className="relative flex-1 min-w-[200px]">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <input
              value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar por nombre…"
              className="w-full rounded-xl border border-border bg-card pl-9 pr-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15 transition"
            />
          </div>
          <div data-equipo-chips className="contents">
          <PillSelect label="Estado" value={estadoF} onChange={v => setEstadoF(v as FiltroEstadoEquipo)}
            options={(['activas', 'todas', 'inactivas'] as FiltroEstadoEquipo[]).map(v => [v, ESTADO_LABEL[v]])} />
          {gestiona && (
            <PillSelect label="Rol" value={filtroRol} onChange={v => setFiltroRol(v as FiltroRol)}
              options={ROLES_FILTRO} />
          )}
          <div data-equipo-orden className="ml-auto flex items-center gap-2">
            <PillSelect label="Ordenar" value={orden} onChange={v => setOrden(v as Orden)}
              options={ordenesPermitidos.map(o => [o, ORDEN_LABEL[o]])} />
            {hayFiltro && (
              <button onClick={() => { setBusca(''); setFiltroRol('todos'); }}
                className="h-[42px] px-4 rounded-xl bg-foreground text-background text-[12.5px] font-bold whitespace-nowrap">
                {ordenados.length} de {tarjetas.length} · quitar filtros
              </button>
            )}
          </div>
          </div>
        </div>
      )}

      {!cargandoTarjetas && tarjetas.length === 0 && <AyudaDelPaso paso="instructoras" />}
      {cargandoTarjetas ? (
        <p className="text-sm text-muted-foreground py-16 text-center">Cargando el equipo…</p>
      ) : falloTarjetas ? (
        <EmptyState
          icono={Users}
          escena="conexion"
          titulo="No hemos podido cargar tu equipo"
          descripcion="Es un problema nuestro, no que te falten instructores. Vuelve a intentarlo."
          cta={{ label: 'Reintentar', onClick: () => { setCargandoTarjetas(true); recargarTarjetas(); } }}
        />
      ) : tarjetas.length === 0 && panelNuevo ? (
        // Panel nuevo: el vacío que enseña para qué sirve esto y cómo empezar.
        <PantallaVacia
          imagen="equipo"
          tono="verde"
          Icono={Users}
          titulo="Añade a quien da clase contigo"
          texto="Verás a cada instructor con sus clases de la semana, cómo se llenan y qué día tiene libre."
          ejemplos={[
            { accion: 'Pídele su disponibilidad', cuando: 'con un enlace que abre en el móvil, sin crear cuenta.' },
            { accion: 'Si un día no puede dar su clase,', cuando: 'avisa ella y se busca sustituta.' },
            { accion: 'Mira quién tiene el día libre', cuando: 'cuando falte alguien.' },
          ]}
          accion={gestiona ? { label: 'Añadir a mi primer instructor', Icono: Plus, onClick: openNuevo } : undefined}
          secundaria={puedeGestionarEquipo(miRol) && puedeVer(miRol, '/migracion') ? { label: '¿Vienes de otro programa? Tráelas con tus clases', href: '/migracion' } : undefined}
        />
      ) : tarjetas.length === 0 ? (
        <EmptyState
          icono={Users}
          titulo="Aún no hay nadie en el equipo"
          descripcion={gestiona ? 'Añade a tus instructores para asignarles clases y citas' : undefined}
          cta={gestiona ? { label: 'Nuevo miembro', onClick: openNuevo, icono: Plus } : undefined}
        />
      ) : ordenados.length === 0 ? (
        <EmptyState
          titulo="Nadie con ese nombre"
          descripcion="Prueba con otro filtro."
          cta={{ label: 'Ver todo el equipo', onClick: () => { setBusca(''); setFiltroRol('todos'); } }}
        />
      ) : formaMovil ? (
        <section aria-label="Equipo" className="pm-lista">
          <ul>
            {ordenados.map(m => {
              const clases = m.semana.reduce((x, y) => x + y, 0);
              const fuera = ausenciaHoy(ausencias, m.id);
              return (
                <li key={m.id}>
                  <button type="button" onClick={() => setVerMiembro(m.id)} aria-label={`Abrir a ${m.nombre}`} className="flex w-full items-center gap-3 px-4 py-2.5 text-left active:bg-muted" data-testid="fila-equipo">
                    <ProfileAvatar avatarId={m.avatar} fotoUrl={m.fotoUrl} nombre={m.nombre} color={m.color} size="md" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold text-foreground">{m.nombre}</span>
                      <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">{ETIQUETA_ROL[m.rol].label}{m.rol === 'INSTRUCTOR' || clases > 0 ? ` · ${clases} clase${clases === 1 ? '' : 's'} esta semana` : ''}</span>
                    </span>
                    {(!m.activo || fuera || (gestiona && !m.conAcceso)) && (
                      <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[12px] font-medium', !m.activo ? 'bg-muted text-muted-foreground' : 'bg-warning/10 text-warning')}>
                        {!m.activo ? 'Inactiva' : fuera ? AUSENCIA_ETIQUETA[fuera.tipo] : 'Sin acceso'}
                      </span>
                    )}
                    <ChevronRight size={18} className="shrink-0 text-muted-foreground" aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 items-start">
          {ordenados.map(m => (
            <TarjetaMiembro
              key={m.id} {...propsDe(m)}
              refCb={el => { if (el) fichaRefs.current.set(m.id, el); else fichaRefs.current.delete(m.id); }}
              onAccion={tipo => ejecutarAccion(m, tipo)}
            />
          ))}
        </div>
      )}
      {formaMovil && !falloTarjetas && semanaDelEquipo}
      </>
      )}

      {formaMovil && (
        <HojaMovil abierta={!!miembroAbierto} titulo={miembroAbierto?.nombre ?? ''} alCerrar={() => setVerMiembro(null)}>
          {miembroAbierto && <TarjetaMiembro {...propsDe(miembroAbierto)} enHoja refCb={() => {}} onAccion={tipo => { cerrar(); void ejecutarAccion(miembroAbierto, tipo); }} />}
        </HojaMovil>
      )}

      {/* Crear/editar: hoja flotante con tarjetas y vista previa, como el resto de formularios. */}
      <MarcoFormulario
        open={modal !== null}
        onClose={() => setModal(null)}
        etiqueta={modal === 'nuevo' ? 'Nuevo miembro del equipo' : 'Editar miembro'}
        miga="Equipo"
        titulo={modal === 'nuevo' ? 'Nuevo miembro del equipo' : 'Editar miembro'}
        descripcion="Su foto, su rol y a qué puede entrar. Lo ven tus clientes y el resto del equipo."
        errorGuardar={errorGuardar}
        atajo="guardar"
        onAtajo={() => { if (form.nombre.trim() && tarifaValida && horasContratoValidas && !guardando) void guardar(); }}
        aside={
          <section data-slot="card" className="rounded-2xl bg-card p-4 sm:p-5" aria-label="Vista previa">
            <h3 className="mb-3 text-[13px] font-semibold leading-5 text-foreground">Así la verán</h3>
            <div className="flex items-center gap-3 rounded-xl bg-[var(--pn-superficie-2,var(--muted))] p-3">
              <ProfileAvatar avatarId={form.avatar} fotoUrl={form.fotoUrl} nombre={form.nombre || '?'} color={form.color} size="lg" />
              <div className="min-w-0">
                <p className="truncate text-[14px] font-semibold leading-5 text-foreground">{form.nombre.trim() || 'Nombre'}</p>
                <p className="truncate text-[12px] leading-4 text-muted-foreground">{ETIQUETA_ROL[form.rol].label}{form.activo ? '' : ' · Inactivo'}</p>
                {form.email.trim() && <p className="truncate text-[12px] leading-4 text-muted-foreground">{form.email.trim()}</p>}
              </div>
            </div>
            {form.bio.trim() && (
              <p className="mt-3 line-clamp-4 text-[12px] leading-4 text-muted-foreground">{form.bio.trim()}</p>
            )}
            <p className="mt-3 text-[12px] leading-4 text-muted-foreground">
              En la agenda, sus clases llevan <span className="inline-block h-2 w-2 rounded-full align-middle" style={{ backgroundColor: form.color }} aria-hidden="true" /> este color.
            </p>
          </section>
        }
        pie={
          <>
            <button type="button" onClick={() => setModal(null)} className={cn(botonSecundario, 'sm:flex-none')}>Cancelar</button>
            <button
              type="button"
              onClick={guardar}
              disabled={!form.nombre.trim() || !tarifaValida || !horasContratoValidas || guardando}
              className={cn(botonPrincipal, 'sm:flex-none')}
            >
              {guardando ? <Loader2 size={14} className="animate-spin" /> : null}
              {guardando ? 'Guardando…' : deBaja ? 'Reactivar su ficha' : 'Guardar'}
            </button>
          </>
        }
      >
        <Tarjeta>
          <div className="flex items-start gap-3">
            <div className="relative shrink-0">
              <ProfileAvatar avatarId={form.avatar} fotoUrl={form.fotoUrl} nombre={form.nombre || '?'} color={form.color} size="lg" />
              {subiendoFoto && (
                <div className="absolute inset-0 rounded-full bg-black/40 flex items-center justify-center">
                  <Loader2 size={16} className="text-white animate-spin" />
                </div>
              )}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-card border border-border flex items-center justify-center hover:bg-background transition-colors"
                aria-label="Subir foto"
              >
                <Camera size={11} className="text-foreground" />
              </button>
              <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFotoChange} className="hidden" />
            </div>
            <div className="min-w-0 flex-1">
              <Campo label="Nombre">
                <input id={`${uid}-1`} aria-label="Nombre" className={campoCls} value={form.nombre} placeholder="Ej. María Soler" onChange={e => setForm(f => ({ ...f, nombre: e.target.value }))} autoFocus />
              </Campo>
            </div>
          </div>
          {form.fotoUrl && (
            <button type="button" onClick={handleEliminarFoto} className="flex items-center gap-1 text-[12px] font-medium text-muted-foreground hover:text-foreground">
              <Trash2 size={11} />Quitar foto
            </button>
          )}
          <p className="text-[12px] leading-4 text-muted-foreground">Sube una foto de su cara, solo la cara, sin recortes raros: es la que verán los clientes y el resto del equipo.</p>
          {errorFoto && <p className="text-[12px] text-destructive">{errorFoto}</p>}
          <Campo label="Avatar" ayuda="Si no hay foto, se usa este dibujo.">
            <div role="group" aria-label="Avatar"><AvatarPicker value={form.avatar} onChange={id => setForm(f => ({ ...f, avatar: id }))} /></div>
          </Campo>
        </Tarjeta>

        <Tarjeta titulo="Contacto y presentación">
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo label="Email">
              <input id={`${uid}-2`} aria-label="Email" className={campoCls} value={form.email} placeholder="maria@tentare.es" onChange={e => setForm(f => ({ ...f, email: e.target.value }))} />
              {deBaja && (
                <p role="status" className="mt-1.5 flex items-start gap-1.5 text-[12px] leading-4 text-warning">
                  <AlertTriangle size={12} className="mt-0.5 shrink-0" />
                  {deBaja.nombre} ya tiene ficha con ese correo y está de baja. Si es la misma persona, reactívala: conserva su nombre, sus clases y su historial, y también su cuenta salvo que le hubieras quitado el acceso. Si es otra persona, usa otro correo.
                </p>
              )}
              {modal === 'editar' && editId && accesoSeReinicia(editId, form.email.trim() || null) && (
                <p role="note" className="mt-1.5 flex items-start gap-1.5 text-[12px] leading-4 text-warning">
                  <AlertTriangle size={12} className="mt-0.5 shrink-0" />
                  Al guardar, dejará de entrar con su correo anterior y tendrá que volver a entrar con este.
                </p>
              )}
            </Campo>
            <Campo label="Teléfono">
              <input id={`${uid}-3`} aria-label="Teléfono" className={campoCls} value={form.telefono} placeholder="+34 600 000 000" onChange={e => setForm(f => ({ ...f, telefono: e.target.value }))} />
            </Campo>
          </div>
          <Campo label="Sobre mí (opcional)" ayuda="Cuéntales a tus clientes quién eres: aparece en tu web pública.">
            <textarea
              id={`${uid}-bio`}
              aria-label="Sobre mí (opcional)"
              className={areaCls}
              rows={3}
              maxLength={400}
              value={form.bio}
              onChange={e => setForm(f => ({ ...f, bio: e.target.value }))}
            />
            <p className="mt-1 text-[12px] leading-4 text-muted-foreground">{form.bio.length}/400</p>
          </Campo>
        </Tarjeta>

        <Tarjeta titulo="Rol y acceso al panel" descripcion="Decide qué puede ver y hacer en el panel.">
          {fichaConUsuario ? (
            // Con usuario ya creado, el rol y el acceso se llevan en Configuración → Usuarios y permisos.
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[13px] font-semibold text-foreground">{ETIQUETA_ROL[form.rol].label}</p>
              <Link href={`/configuracion/usuarios/${editId}`} className="text-[13px] font-semibold text-foreground underline underline-offset-2">Gestionar acceso</Link>
            </div>
          ) : (<>
          <div role="group" aria-label="Rol y acceso al panel" className="space-y-2">
            {rolesQuePuedeAsignar(miRol).map(r => (
              <button
                key={r}
                type="button"
                onClick={() => setForm(f => ({ ...f, rol: r }))}
                aria-pressed={form.rol === r}
                className={cn(
                  'flex w-full items-start gap-2.5 rounded-xl px-3.5 py-2.5 text-left transition-colors',
                  form.rol === r
                    ? 'bg-[var(--pn-superficie-2,var(--muted))] shadow-[0_0_0_2px_var(--pn-boton,#101010)]'
                    : 'shadow-[var(--pn-sombra-control,0_0_0_1px_var(--input))] hover:bg-muted',
                )}
              >
                <ShieldCheck size={15} className={form.rol === r ? 'mt-0.5 shrink-0 text-foreground' : 'mt-0.5 shrink-0 text-muted-foreground'} />
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-foreground">{ETIQUETA_ROL[r].label}</p>
                  <p className="mt-0.5 text-[12px] leading-4 text-muted-foreground">{ROL_DESC[r]}</p>
                </div>
              </button>
            ))}
          </div>
          {form.email.trim() && (
            <p className="flex items-start gap-1.5 text-[12px] leading-4 text-muted-foreground">
              <KeyRound size={12} className="mt-0.5 shrink-0" />
              {/* La cuenta no se vincula sola con el correo (#471): la une el enlace de la invitación. Desde el
                  24-dic-2026 el instructor entra por ahí en Tentare Manager, con un código. */}
              {deBaja?.authUserId
                ? <>Ya tiene cuenta: al reactivarla no se le envía otra invitación.</>
                : form.rol === 'INSTRUCTOR'
                ? <>Para entrar en Tentare Manager, esta persona tiene que abrir la invitación que le llega a <strong className="text-foreground">{form.email.trim()}</strong>. Entra con un código al correo, sin contraseña.</>
                : <>Para acceder al panel, esta persona tiene que abrir la invitación que le llega a <strong className="text-foreground">{form.email.trim()}</strong>.</>}
            </p>
          )}
          {/* Quien trabaja con el dinero en el panel tiene derecho a saber que se anota: el aviso va aquí,
              antes de dar de alta, y a ella en el correo de invitación. Una instructora (la app) no aparece en el libro. */}
          {seAnotanSusCambios(form.rol) && <AvisoRegistroDeCambios variante="alta" />}
          </>)}
        </Tarjeta>

        <Tarjeta titulo="Color y estado">
          <Campo label="Color" ayuda="Distingue sus clases en la agenda.">
            <div role="group" aria-label="Color" className="flex flex-wrap gap-2">
              {COLORES.map(c => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Color ${c}`}
                  aria-pressed={form.color === c}
                  onClick={() => setForm(f => ({ ...f, color: c }))}
                  className={cn(
                    'flex h-7 w-7 items-center justify-center rounded-full transition-transform hover:scale-110 [@media(pointer:coarse)]:h-9 [@media(pointer:coarse)]:w-9',
                    form.color === c ? 'shadow-[0_0_0_2px_var(--card),0_0_0_4px_var(--pn-boton,#101010)]' : 'shadow-[0_0_0_1px_#00000024]',
                  )}
                  style={{ backgroundColor: c }}
                >
                  {form.color === c && <Check size={13} strokeWidth={3} className="text-white" aria-hidden="true" />}
                </button>
              ))}
            </div>
          </Campo>
          <label className="flex cursor-pointer items-center gap-3">
            <input type="checkbox" checked={form.activo} onChange={e => setForm(f => ({ ...f, activo: e.target.checked }))} className="h-4 w-4 rounded accent-[var(--pn-boton,#101010)]" />
            <span className="text-[13px] font-medium text-foreground">Miembro activo (puede recibir clases y citas)</span>
          </label>
        </Tarjeta>

        {modal === 'editar' && (
          <Tarjeta titulo="Tarifa y contrato" descripcion="Opcional. Solo lo ve el equipo de gestión.">
            <Campo label="Tarifa por hora (opcional)" error={tarifaValida ? null : 'Tiene que ser un número entre 0 y 999,99 €/h.'}>
              <div className="relative">
                <input
                  id={`${uid}-tarifa`} aria-label="Tarifa por hora (opcional)" type="number" min={0} max={999.99} step={0.01}
                  className={cn(campoCls, 'pr-12')} value={tarifaHoraInput} placeholder="Sin asignar"
                  onChange={e => setTarifaHoraInput(e.target.value)}
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[12px] text-muted-foreground">€/h</span>
              </div>
            </Campo>
            <Campo
              label="Horas semanales de contrato (opcional)"
              ayuda={horasContratoValidas ? 'Sirve para comparar en “Ver horas” lo que tiene asignado con lo que le pagas. En blanco, no se compara nada.' : undefined}
              error={horasContratoValidas ? null : 'Tiene que ser un número entre 0 y 168 horas por semana.'}
            >
              <div className="relative">
                <input
                  id={`${uid}-horas-contrato`} aria-label="Horas semanales de contrato (opcional)" type="number" min={0} max={168} step={0.5}
                  className={cn(campoCls, 'pr-14')} value={horasContratoInput} placeholder="Sin contrato"
                  onChange={e => setHorasContratoInput(e.target.value)}
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[12px] text-muted-foreground">h/sem</span>
              </div>
            </Campo>
          </Tarjeta>
        )}

        {modal === 'nuevo' && form.email.trim() !== '' && !deBaja?.authUserId && (
          <Tarjeta>
            <label className="flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                checked={invitarAhora}
                onChange={e => setInvitarAhora(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded accent-[var(--pn-boton,#101010)]"
              />
              <span className="text-[13px] text-foreground">
                Enviarle ahora el email de invitación
                <span className="mt-0.5 block text-[12px] leading-4 text-muted-foreground">
                  Le llega a {form.email.trim()} para que cree su acceso. Si lo dejas sin
                  marcar podrás enviárselo cuando quieras desde la lista de equipo.
                </span>
              </span>
            </label>
          </Tarjeta>
        )}
      </MarcoFormulario>

      {/* Enlace secundario ("avisar de una baja") — el de disponibilidad ahora
          se copia directo desde la acción principal de la tarjeta. */}
      <Dialog open={enlace !== null} onOpenChange={open => !open && setEnlace(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{enlace ? TEXTOS_ENLACE[enlace.scope].titulo : ''}</DialogTitle>
          </DialogHeader>
          {enlace && (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                Envíaselo a <strong className="text-foreground">{enlace.instructor.nombre}</strong>. {TEXTOS_ENLACE[enlace.scope].explicacion}
              </p>
              {enlace.loading ? (
                <p className="text-sm text-muted-foreground py-6 text-center">Generando enlace…</p>
              ) : enlace.error ? (
                <p className="text-sm text-destructive">{enlace.error}</p>
              ) : enlace.url ? (
                <>
                  <div className="flex items-center gap-2">
                    <input readOnly value={enlace.url} onFocus={e => e.currentTarget.select()} className={inputCls + ' font-mono text-[11px]'} />
                    <button onClick={() => copiarEnlace(enlace.url!)} className="shrink-0 flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-brand text-brand-foreground text-[13px] font-bold hover:brightness-95 transition">
                      {enlace.copiado ? <><Check size={14} /> Copiado</> : <><Copy size={14} /> Copiar</>}
                    </button>
                  </div>
                  <a
                    // Con el +34 del móvil español (`enlaceWhatsApp`): quitando lo que no es
                    // dígito, «612 34 56 78» era wa.me/612345678 —para WhatsApp, Australia— y
                    // el enlace con su token podía ir a un desconocido. Sin teléfono, que elija
                    // ella a quién mandarlo.
                    href={(() => {
                      const texto = `Hola ${enlace.instructor.nombre}, ${TEXTOS_ENLACE[enlace.scope].whatsapp} ${enlace.url}`;
                      return enlaceWhatsApp(enlace.instructor.telefono, texto) ?? `https://wa.me/?text=${encodeURIComponent(texto)}`;
                    })()}
                    target="_blank" rel="noopener noreferrer"
                    className="flex items-center justify-center gap-2 w-full px-4 py-2.5 rounded-xl border border-border text-[13px] font-medium text-foreground hover:bg-muted transition"
                  >
                    Enviar por WhatsApp
                  </a>
                  <p className="text-[11px] text-muted-foreground">
                    Que lo guarde en el móvil: le sirve para cualquier clase suya. Caduca en 30 días.
                  </p>
                </>
              ) : null}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <ValoracionesDialog instructor={verValor} tiposClase={tiposClase} onClose={() => setVerValor(null)} />
      <ReasignarDialog
        instructor={reasignarDe}
        instructores={instructores}
        sesiones={sesiones}
        tiposClase={tiposClase}
        salas={salas}
        reservas={reservas}
        onClose={() => setReasignarDe(null)}
        onToast={showToast}
      />
      <HorasDialog
        instructor={verHoras}
        sesiones={sesiones}
        tiposClase={tiposClase}
        horasSemanalesContrato={verHoras ? (horasContrato[verHoras.id] ?? null) : null}
        onClose={() => setVerHoras(null)}
      />
      <AusenciasDialog instructor={verAusencias} onClose={() => setVerAusencias(null)} />

      <Dialog open={confirmDel !== null} onOpenChange={open => !open && !eliminando && setConfirmDel(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Dar de baja</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            ¿Seguro que quieres dar de baja a <strong className="text-foreground">{confirmDel?.nombre}</strong>? Deja de formar parte del equipo y pierde el acceso; puedes reactivarla cuando quieras. Sus clases futuras no se cancelan ni se tocan las reservas: quedarán marcadas «Instructor/a no disponible» y en tu bandeja de Inicio decidirás si las pasas a otro instructor, las mantienes sin instructor o las cancelas.
          </p>
          {(() => {
            const dep = confirmDel ? dependencySnapshots.find(s => s.instructorId === confirmDel.id) : undefined;
            if (!dep || (dep.nivelRiesgo !== 'ALTO' && dep.nivelRiesgo !== 'MEDIO')) return null;
            const n = (confirmDel?.nombre ?? '').split(' ')[0];
            return (
              <div className="flex items-start gap-2.5 rounded-xl border border-warning/30 bg-warning/10 p-3 mt-1">
                <AlertTriangle size={16} className="text-warning shrink-0 mt-0.5" />
                <p className="text-[13px] leading-relaxed text-foreground/90">
                  <strong>{dep.alumnasCautivasCount} {dep.alumnasCautivasCount === 1 ? 'cliente asiste' : 'clientes asisten'} casi en exclusiva</strong> a las clases de {n} (el {dep.porcentajeFacturacion}% de tu facturación reciente). Al darla de baja, esa cartera queda expuesta a irse con ella: vale la pena repartir sus clases y reforzar el vínculo con el estudio antes de confirmar.
                </p>
              </div>
            );
          })()}
          <div className="flex justify-end gap-2 pt-4">
            <button onClick={() => setConfirmDel(null)} disabled={eliminando} className="px-4 py-2 rounded-xl border border-border text-[13px] font-medium text-foreground hover:bg-muted disabled:opacity-40">Cancelar</button>
            <button onClick={async () => {
              if (!confirmDel || eliminando) return;
              setEliminando(true);
              const res = await deleteInstructor(confirmDel.id);
              setEliminando(false);
              setConfirmDel(null);
              if (!res.ok) showToastError(res.error);
            }} disabled={eliminando} className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-500 text-white text-[13px] font-bold hover:bg-red-600 disabled:opacity-40">
              {eliminando ? <Loader2 size={14} className="animate-spin" /> : <X size={14} />} Dar de baja
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <EliminarPersonaDialog
        key={eliminarDef?.id ?? 'ninguna'}
        persona={eliminarDef}
        onClose={() => setEliminarDef(null)}
        onEliminada={r => {
          recargarTarjetas();
          // Con algo que contar (lo que falta, o un nombre que no se pudo buscar) el diálogo se queda abierto con el texto.
          if (r.aviso) return;
          setEliminarDef(null);
          showToast(r.nombre === NOMBRE_PERSONA_ELIMINADA ? 'Listo: ya no queda nada por borrar de esta persona' : `${r.nombre} se ha eliminado definitivamente`);
        }}
      />

      {toastMsg && <Toast message={toastMsg} variant={toastVariant} onDismiss={dismissToast} />}

      {/* Aviso con Deshacer (5 s) de la acción principal de una tarjeta */}
      {aviso && (
        <div className="fixed left-1/2 bottom-6 z-50 -translate-x-1/2 flex items-center gap-3 bg-foreground text-background rounded-full pl-5 pr-2 py-2.5 shadow-lg">
          <span className="text-[13px] font-medium whitespace-nowrap">{aviso.texto}</span>
          {aviso.deshacer && (
            <button
              onClick={() => { aviso.deshacer?.(); }}
              className="max-md:min-h-11 h-8 px-3.5 rounded-full bg-background/15 text-[12.5px] font-bold hover:bg-background/25 transition-colors"
            >
              Deshacer
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Piezas del rediseño de Equipo ────────────────────────────────────────────

const ROLES_FILTRO: [string, string][] = [['todos', 'Todos'], ['PROPIETARIO', 'Propietario'], ['MANAGER', 'Responsable de sede'], ['RECEPCION', 'Recepción'], ['INSTRUCTOR', 'Instructor']];

function PillSelect({ label, value, onChange, options }: {
  label: string; value: string; onChange: (v: string) => void; options: [string, string][];
}) {
  return (
    // Con el dedo, el desplegable ocupa todo el alto de la píldora (44): tocar la
    // píldora fuera de su texto (22 px) no lo abría.
    <label data-chip-filtro className="flex items-center gap-1.5 rounded-xl border border-border bg-card pl-3 pr-2 py-2 text-[13px] cursor-pointer hover:bg-muted/40 transition-colors tactil:py-0">
      <span className="text-muted-foreground font-medium whitespace-nowrap">{label}:</span>
      <select value={value} onChange={e => onChange(e.target.value)}
        className="bg-transparent font-semibold text-foreground focus:outline-none cursor-pointer tactil:min-h-11">
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );
}

const ACCION_ESTILO: Record<AccionTipo, { fondo: string; tinta: string; borde: string }> = {
  avisos: { fondo: 'bg-brand', tinta: 'text-brand-foreground', borde: 'border-transparent' },
  mensaje: { fondo: 'bg-brand', tinta: 'text-brand-foreground', borde: 'border-transparent' },
  pedir: { fondo: 'bg-brand', tinta: 'text-brand-foreground', borde: 'border-transparent' },
  horas: { fondo: 'bg-rose-600', tinta: 'text-white', borde: 'border-transparent' },
  hecho: { fondo: 'bg-success/10', tinta: 'text-success', borde: 'border-border' },
};
const ACCION_ICONO: Record<AccionTipo, typeof Bell> = {
  avisos: Bell, mensaje: MessageCircle, pedir: CalendarClock, horas: AlertTriangle, hecho: Check,
};

function TarjetaMiembro({
  m, enHoja = false, daClases, rolViewer, gestiona, nueva = false, refCb, pedido, diaSel, onDiaSel, menuAbierto, onMenu, onAccion,
  onEditar, onEliminar, onEliminarDefinitivo, onValoraciones, onHoras, onAusencias, onEnlaceBaja, onReasignar, ausente, invitando, onInvitar, relacion, avisoWhatsApp,
}: {
  m: MiembroCompleto; rolViewer: Rol; gestiona: boolean; refCb: (el: HTMLElement | null) => void;
  /** El listado de la tarjeta no lo trae: viene de la ficha del estudio. */
  daClases?: boolean;
  /** Panel nuevo: la tarjeta con el radio y la sombra de las de la home. */
  nueva?: boolean;
  /** Dentro de la hoja del teléfono: sin caja, siempre abierta y con las acciones a la vista en vez de en un menú. */
  enHoja?: boolean;
  /** Contratada/autónoma (control horario). Solo para quien gestiona el equipo; null = no se enseña. */
  relacion?: 'CONTRATADA' | 'AUTONOMA' | null;
  pedido: boolean; diaSel: number | null; onDiaSel: (i: number) => void;
  menuAbierto: boolean; onMenu: () => void; onAccion: (tipo: AccionTipo) => void;
  onEditar: () => void; onEliminar: () => void; onEliminarDefinitivo: () => void; onValoraciones: () => void; onHoras: () => void;
  onAusencias: () => void; onEnlaceBaja: () => void; onReasignar: () => void;
  ausente?: AusenciaInstructora | null; invitando?: boolean; onInvitar?: () => void;
  /** wa.me para avisarle de que entre (sin enlace de invitación), o null. */
  avisoWhatsApp?: string | null;
}) {
  const ahora = new Date();
  const situacion = situacionDe(m, ahora);
  const est = estadoTarjeta(m, rolViewer, ahora);
  const cif = cifrasTarjeta(m, rolViewer, ahora);
  const acc = accionTarjeta(m, rolViewer, { pedido });
  const estilo = SITUACION_ESTILO[situacion];
  const accEstilo = ACCION_ESTILO[acc.tipo];
  const AccIcono = ACCION_ICONO[acc.tipo];
  // Mostrar "…" solo si hay algo que gestionar sobre esta ficha: ni la vista
  // de compañeras (instructora sobre otra persona) ni "tu propia cuenta desde
  // fuera de la gestión" tienen acciones administrativas.
  const verMenu = gestiona;
  // En móvil la ficha va plegada (fila: avatar, nombre y flecha) y se despliega al tocarla; en escritorio, siempre abierta (el CSS no la pliega).
  const [abierta, setAbierta] = useState(false);
  const clasesSemana = m.semana.reduce((a, b) => a + b, 0);

  const opciones = (
    <>
      {cif.conValoracion && (
        <button onClick={onValoraciones} className="w-full flex items-center gap-2 px-3 py-2 text-[13px] text-foreground hover:bg-muted text-left">
          <Star size={14} className="text-[#F5B301]" fill="#F5B301" /> Ver valoraciones
        </button>
      )}
      {/* Quien da clases, sea cual sea su rol: un responsable también tiene horas, vacaciones y clases que pasar. */}
      {(m.rol === 'INSTRUCTOR' || imparteClases({ rol: m.rol, daClases })) && (
        <>
          <button onClick={onHoras} className="w-full flex items-center gap-2 px-3 py-2 text-[13px] text-foreground hover:bg-muted text-left">
            <Clock size={14} className="text-muted-foreground" /> Horas del mes
          </button>
          <button onClick={onAusencias} className="w-full flex items-center gap-2 px-3 py-2 text-[13px] text-foreground hover:bg-muted text-left">
            <Plane size={14} className="text-muted-foreground" /> Vacaciones y bajas
          </button>
        </>
      )}
      {m.rol === 'INSTRUCTOR' && (
        <button onClick={onEnlaceBaja} className="w-full flex items-center gap-2 px-3 py-2 text-[13px] text-foreground hover:bg-muted text-left">
          <CalendarOff size={14} className="text-muted-foreground" /> {TEXTOS_ENLACE.reportar_baja.menu}
        </button>
      )}
      {(m.rol === 'INSTRUCTOR' || imparteClases({ rol: m.rol, daClases })) && (
        <button onClick={onReasignar} className="w-full flex items-center gap-2 px-3 py-2 text-[13px] text-foreground hover:bg-muted text-left">
          <ArrowLeftRight size={14} className="text-muted-foreground" /> Pasar sus clases a otra
        </button>
      )}
      {/* Dar de baja (reversible) mientras está en el equipo; eliminar definitivamente (art. 17, no se
          deshace) solo a quien YA está de baja, y solo la propietaria. La cerradura real es la ruta. */}
      {m.activo ? (
        <button onClick={onEliminar} className="w-full flex items-center gap-2 px-3 py-2 text-[13px] text-destructive hover:bg-destructive/10 text-left">
          <Trash2 size={14} /> Dar de baja
        </button>
      ) : puedeEliminarDefinitivamente({ rolActor: rolViewer, esPropia: m.esYo, rolDeLaPersona: m.rol, activa: m.activo }).ok && (
        <button onClick={onEliminarDefinitivo} data-testid="eliminar-definitivamente" className="w-full flex items-center gap-2 px-3 py-2 text-[13px] text-destructive hover:bg-destructive/10 text-left">
          <Trash2 size={14} /> {m.nombre === NOMBRE_PERSONA_ELIMINADA ? 'Completar la eliminación…' : 'Eliminar definitivamente…'}
        </button>
      )}
    </>
  );

  return (
    <article
      ref={refCb}
      data-miembro={enHoja ? undefined : ''}
      data-miembro-hoja={enHoja ? '' : undefined}
      data-abierta={abierta ? '' : undefined}
      className={enHoja ? 'flex flex-col gap-4' : nueva
        ? 'bg-card border border-border rounded-t-card shadow-t-card p-5 flex flex-col gap-4 transition-shadow hover:shadow-t-floating motion-reduce:transition-none'
        : 'bg-card border border-border rounded-2xl p-5 flex flex-col gap-4 transition-shadow hover:shadow-lg motion-reduce:transition-none'}
    >
      <div data-miembro-cabecera onClick={e => { if (!(e.target as HTMLElement).closest('button, a, [data-menu-equipo]')) setAbierta(v => !v); }} className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <ProfileAvatar avatarId={m.avatar} fotoUrl={m.fotoUrl} nombre={m.nombre} color={m.color} size="md" />
          <div className="min-w-0">
            <p className="font-bold text-foreground text-[15px] leading-tight truncate flex items-center gap-1.5">
              <span className="truncate">{m.nombre}</span>
              {m.conAcceso && (
                <ShieldCheck size={14} className="shrink-0 text-brand-secondary" aria-label="Con acceso a la app" />
              )}
            </p>
            <div className="flex items-center gap-1.5 flex-wrap mt-1">
              <span className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full ${m.activo ? 'bg-success/10 text-success' : 'bg-muted text-muted-foreground'}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${m.activo ? 'bg-success' : 'bg-muted-foreground'}`} />
                {m.activo ? 'Activa' : 'Inactiva'}
              </span>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-muted text-foreground">{ETIQUETA_ROL[m.rol].label}</span>
              {relacion && (
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-muted text-muted-foreground" data-testid="relacion-tarjeta">
                  {relacion === 'AUTONOMA' ? 'Autónoma' : 'Contratada'}
                </span>
              )}
              {ausente && (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-warning/10 text-warning">
                  <Plane size={10} />{AUSENCIA_ETIQUETA[ausente.tipo]}
                </span>
              )}
            </div>
          </div>
        </div>
        <button type="button" data-miembro-flecha aria-expanded={abierta} aria-label={abierta ? `Plegar a ${m.nombre}` : `Desplegar a ${m.nombre}`} onClick={() => setAbierta(v => !v)} className="hidden size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground">
          <ChevronDown size={20} className={cn('transition-transform duration-200', abierta && 'rotate-180')} aria-hidden="true" />
        </button>
        {verMenu && !enHoja && (
          <div className="flex items-center gap-1 shrink-0 relative" data-menu-equipo>
            <button onClick={onEditar} title="Editar" className="w-8 h-8 tactil:size-11 flex items-center justify-center rounded-lg hover:bg-muted text-muted-foreground transition-colors">
              <Pencil size={14} />
            </button>
            <button onClick={onMenu} title="Más acciones" className="w-8 h-8 tactil:size-11 flex items-center justify-center rounded-lg hover:bg-muted text-muted-foreground transition-colors">
              <MoreVertical size={15} />
            </button>
            {menuAbierto && (
              <div data-menu-equipo className="absolute right-0 top-9 z-30 w-56 rounded-xl border border-border bg-card shadow-lg py-1 menu-pop-in">
                {opciones}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 1. Dónde está ahora */}
      <div data-miembro-estado className={`rounded-xl px-4 py-3 ${estilo.fondo}`}>
        <p className={`flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider ${estilo.tinta}`}>
          <span className={`w-1.5 h-1.5 rounded-full ${estilo.punto}`} />{est.etiqueta}
        </p>
        <p className="text-[14px] font-semibold text-foreground mt-1.5 leading-snug">{est.titulo}</p>
        <p className="text-[12.5px] text-muted-foreground mt-0.5">{est.pie}</p>
      </div>

      {/* 2. Su semana */}
      {cif.verBarras && (
        <div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">Esta semana</span>
            <span className="text-[12.5px] font-semibold text-foreground">{clasesSemana} clase{clasesSemana === 1 ? '' : 's'}</span>
          </div>
          <div className="grid grid-cols-7 gap-1.5 mt-3 items-end">
            {m.semana.map((n, i) => (
              <button key={i} type="button" onClick={() => onDiaSel(i)}
                className="zona-tactil flex flex-col items-center gap-1.5 bg-transparent border-none p-0 cursor-pointer">
                <span
                  className={`w-full rounded-[6px] transition-[height] ${n === 0 ? 'bg-muted' : nueva ? '' : diaSel === i ? 'bg-brand' : 'bg-foreground/70'}`}
                  // Panel nuevo: azul, y el día elegido en magenta, como las gráficas de la home.
                  style={{ height: `${n === 0 ? 8 : 8 + n * 10}px`, ...(nueva && n > 0 ? { backgroundColor: diaSel === i ? 'var(--t-magenta-500)' : 'var(--t-blue-500)' } : {}) }}
                />
                <span className={`text-[10px] ${diaSel === i ? 'font-bold text-foreground' : 'text-muted-foreground'}`}>{DIAS[i]}</span>
              </button>
            ))}
          </div>
          <p className="text-[12.5px] text-muted-foreground mt-3 leading-snug min-h-[2.6em]">
            {diaSel === null
              ? (clasesSemana > 0 ? pistaDe(m) : 'Sin clases programadas esta semana.')
              : `${DIAS_LARGOS[diaSel]}: ${m.horasDia[diaSel] ?? 'Libre'}`}
          </p>
        </div>
      )}

      {/* 3. Ocupación + segunda cifra */}
      {cif.verCifras && (
        <div className="grid grid-cols-2 gap-3.5 pt-3 border-t border-border">
          <div>
            <p className="text-[22px] font-extrabold text-foreground leading-none tabular-nums">{cif.ocupacionTexto}</p>
            <span className="block h-1 mt-2 rounded-full bg-foreground/[0.07]">
              <span
                className={cn('block h-1 rounded-full transition-[width] duration-700', !nueva && 'bg-brand-medio')}
                style={{ width: `${cif.ocupacionBarraPct}%`, ...(nueva ? { backgroundColor: colorDeOcupacion(cif.ocupacionBarraPct) } : {}) }}
              />
            </span>
            <p className="text-[12px] text-muted-foreground mt-2">{cif.ocupacionPie}</p>
          </div>
          <div className="pl-3.5 border-l border-border">
            <p className="text-[22px] font-extrabold text-foreground leading-none tabular-nums">{cif.segundaValor}</p>
            <p className="text-[12px] text-muted-foreground mt-2">{cif.segundaEtiqueta}</p>
            {rolViewer !== 'INSTRUCTOR' || m.esYo ? (
              <p className="flex items-center gap-1 text-[11px] text-muted-foreground/70 mt-1">
                {cif.conValoracion && <Star size={11} fill="#F5B301" stroke="#F5B301" />}{cif.valoracionTexto}
              </p>
            ) : null}
          </div>
        </div>
      )}

      {/* Frecuencia media (90 días): distingue de un vistazo "plantilla" de
          "colaboradora ocasional/freelance" sin necesitar un campo aparte que
          alguien tenga que marcar a mano. */}
      {cif.verCifras && cif.frecuenciaTexto && (
        <p className="text-[11px] text-muted-foreground/70 -mt-1">{cif.frecuenciaTexto} de media</p>
      )}

      {!m.conAcceso && m.email && gestiona && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <span className="text-[12px] text-warning font-medium flex items-center gap-1.5"><AlertTriangle size={12} />Todavía sin acceso</span>
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {avisoWhatsApp && (
              <a href={avisoWhatsApp} target="_blank" rel="noopener noreferrer" className="text-[12px] font-semibold text-brand-medio hover:underline underline-offset-2">
                Avisar por WhatsApp
              </a>
            )}
            {onInvitar && (
              <button onClick={onInvitar} disabled={invitando} className="text-[12px] font-semibold text-brand-medio hover:underline underline-offset-2 disabled:opacity-50">
                {invitando ? 'Enviando…' : 'Enviar invitación'}
              </button>
            )}
          </span>
        </div>
      )}

      {/* Acción con nombre propio */}
      <button
        onClick={() => onAccion(acc.tipo)}
        className={`mt-auto flex items-center justify-center gap-2 h-11 rounded-full border ${accEstilo.borde} ${accEstilo.fondo} ${accEstilo.tinta} text-[13.5px] font-semibold transition-[filter,transform] hover:brightness-105 active:scale-[.98]`}
      >
        <AccIcono size={14} />{acc.texto}
      </button>
      {/* P3 (auditoría "Veredicto de Marta"): "Pedirle disponibilidad" solo
          decía "Enlace copiado" al pulsar, sin indicar si la instructora
          había respondido alguna vez. */}
      {acc.tipo === 'pedir' && (
        <p className="text-[11px] text-muted-foreground/70 text-center -mt-1">
          {m.disponibilidadActualizadaEn
            ? `Respondió el ${formatFechaLarga(m.disponibilidadActualizadaEn)}`
            : 'Todavía no ha respondido'}
        </p>
      )}

      {(gestiona || m.esYo) && (m.email || m.telefono) && (
        <p className="flex items-center gap-2 text-[11.5px] text-muted-foreground/70 truncate">
          {m.email && <span className="flex items-center gap-1 truncate"><Mail size={11} className="shrink-0" />{m.email}</span>}
          {m.telefono && <span className="flex items-center gap-1 shrink-0"><Phone size={11} className="shrink-0" />{m.telefono}</span>}
        </p>
      )}
      {enHoja && verMenu && (
        <div className="pm-acciones" role="group" aria-label={`Acciones de ${m.nombre}`}>
          <button type="button" onClick={onEditar}><Pencil size={14} className="text-muted-foreground" /> Editar ficha</button>
          {opciones}
        </div>
      )}
    </article>
  );
}

function pistaDe(m: MiembroCompleto): string {
  const libre = m.semana.findIndex(n => n === 0);
  if (libre === -1) return 'Trabaja todos los días de la semana.';
  return `El ${DIAS_LARGOS[libre].toLowerCase()} lo tiene libre: es a quien preguntar si falta alguien.`;
}

// ─── Tab: Actividad (auditoría — quién hizo qué) ───────────────────────────────

const TIPO_AUDITORIA = new Set([
  'SOCIA_EDITADA', 'SOCIA_ELIMINADA', 'PLAN_CREADO', 'PLAN_EDITADO', 'PLAN_ELIMINADO',
  'PLAN_ASIGNADO', 'COBRO_MANUAL', 'EQUIPO_ALTA', 'EQUIPO_EDITADO', 'EQUIPO_BAJA',
  'AUTOMATIZACION_CAMBIO', 'NUEVA_SOCIA', 'SESION_REASIGNADA', 'GESTORIA_CAMBIADA',
]);

function ActividadTab({ actividadReciente, panelNuevo = false, cargado = true }: {
  actividadReciente: import('@/lib/types').ActividadReciente[];
  panelNuevo?: boolean;
  cargado?: boolean;
}) {
  const relevantes = actividadReciente
    .filter(a => TIPO_AUDITORIA.has(a.tipo))
    .sort((a, b) => b.creadoEn.localeCompare(a.creadoEn));

  // Con el panel nuevo, el vacío enseña qué se apunta aquí (Bonsai A4). Sin botón: se llena solo.
  if (panelNuevo && cargado && relevantes.length === 0) {
    return (
      <PantallaVacia
        imagen="equipo"
        tono="verde"
        Icono={History}
        titulo="Aquí verás quién ha hecho qué"
        texto="Cada cambio que hace tu equipo en el panel queda apuntado con quién lo hizo y cuándo."
        ejemplos={[
          { accion: 'Alta o baja de alguien del equipo', cuando: 'y quién la hizo' },
          { accion: 'Un cambio en un plan', cuando: 'o en la ficha de un cliente' },
          { accion: 'Una clase que pasa a otro instructor', cuando: 'con la hora del cambio' },
        ]}
      />
    );
  }

  return (
    <div className="bg-card border border-border rounded-2xl p-5">
      <div className="flex items-center gap-2 mb-4">
        <History size={16} className="text-muted-foreground" />
        <h2 className="text-sm font-bold text-foreground">Quién ha hecho qué</h2>
      </div>
      {relevantes.length === 0 ? (
        <p className="text-sm text-muted-foreground py-8 text-center">Todavía no hay movimientos registrados.</p>
      ) : (
        <div className="space-y-2">
          {relevantes.map(a => (
            <div key={a.id} className="flex items-start justify-between gap-3 py-2.5 border-b border-muted last:border-0">
              <p className="text-sm text-foreground">{a.texto}</p>
              <span className="text-xs text-muted-foreground whitespace-nowrap shrink-0">{formatFechaHora(a.creadoEn)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Pasar las clases de una instructora a otra ──────────────────────────────
// El caso: una baja larga, un cambio de cuadrante. Antes había que abrir clase
// por clase, y "editar esta y las siguientes" no sirve — exige serie y solo
// llega al final de ESA serie, mientras que una baja cruza series distintas,
// clases sueltas y varios días.
//
// ⚠️ No confundir con el motor de sustituciones: esto no busca a nadie ni
// pregunta. Es la propietaria diciendo a quién le pasa las clases.

function ReasignarDialog({ instructor, instructores, sesiones, tiposClase, salas, reservas, onClose, onToast }: {
  instructor: Instructor | null;
  instructores: Instructor[];
  sesiones: Sesion[];
  tiposClase: TipoClase[];
  salas: { id: string; nombre: string }[];
  reservas: { sesionId: string; estado: string }[];
  onClose: () => void;
  onToast: (m: string) => void;
}) {
  const { reasignarInstructora } = useStudio();
  const hoy = hoyEnEstudio();
  const en14 = masDias(hoy, 14);

  const [destinoId, setDestinoId] = useState('');
  const [desde, setDesde] = useState(hoy);
  const [hasta, setHasta] = useState(en14);
  const [omitir, setOmitir] = useState(true);
  const [avisar, setAvisar] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultado, setResultado] = useState<{ movidas: number; conflictos: number; avisadas: number } | null>(null);

  // Reinicia al cambiar de instructora, sin efecto (patrón ya usado arriba).
  const [anteriorId, setAnteriorId] = useState(instructor?.id);
  if (instructor?.id !== anteriorId) {
    setAnteriorId(instructor?.id);
    setDestinoId(''); setDesde(hoy); setHasta(en14);
    setOmitir(true); setAvisar(true); setError(null); setResultado(null);
  }

  // Mismo criterio de fecha que la RPC (hora local del estudio): si aquí se
  // contara en la del navegador, el número que se enseña no sería el que se va
  // a mover, y eso se descubre cuando ya está hecho.
  const candidatas = useMemo(() => {
    if (!instructor) return [];
    return sesiones.filter(s => {
      if (s.instructorId !== instructor.id || s.cancelada) return false;
      const dia = hoyEnEstudio(new Date(s.inicio));
      return dia >= desde && dia <= hasta;
    });
  }, [instructor, sesiones, desde, hasta]);

  const idsCandidatas = useMemo(() => new Set(candidatas.map(s => s.id)), [candidatas]);
  const apuntadas = reservas.filter(r => idsCandidatas.has(r.sesionId) && r.estado === 'CONFIRMADA').length;
  const destinos = queImparten(instructores).filter(i => i.id !== instructor?.id);
  const rangoValido = hasta >= desde;

  async function ejecutar() {
    if (!instructor || !destinoId || enviando || !rangoValido) return;
    setEnviando(true);
    setError(null);
    // Se captura ANTES: al terminar, el contexto se recarga y esas sesiones ya
    // figuran con la instructora nueva — el aviso necesita saber quién la daba.
    const antes = candidatas;
    const destino = instructores.find(i => i.id === destinoId);
    const res = await reasignarInstructora({
      origenId: instructor.id, destinoId, desde, hasta, omitirConflictos: omitir,
    });
    if (!res.ok) {
      setEnviando(false);
      setError(res.error === 'CONFLICTO_SIN_OMITIR'
        ? `${destino?.nombre ?? 'Ese instructor'} ya tiene otra clase a la misma hora que alguna de estas. Marca "saltar las que choquen" para mover el resto.`
        : res.error);
      return;
    }

    let avisadas = 0;
    if (avisar && res.reasignadas.length > 0) {
      const porId = new Map(antes.map(s => [s.id, s]));
      await mapLimit(res.reasignadas, 5, async (id) => {
        const s = porId.get(id);
        if (!s) return;
        const d = new Date(s.inicio);
        const enviado = await avisarCambioClaseServidor(id, {
          clase: tiposClase.find(t => t.id === s.tipoClaseId)?.nombre ?? 'Clase',
          cuando: cuandoEstudio(d),
          sala: salas.find(x => x.id === s.salaId)?.nombre ?? '',
          instructora: destino?.nombre ?? '',
          instructorActual: destino?.nombre ?? '',
          fecha: fechaLargaEstudio(d),
          hora: horaEstudio(d),
          instructorAnterior: instructor.nombre,
          cambioHora: false,
          cambioSala: false,
        });
        if (enviado) avisadas += enviado.enviados + enviado.enApp;
      });
    }

    setEnviando(false);
    setResultado({ movidas: res.reasignadas.length, conflictos: res.conflictos.length, avisadas });
    if (res.reasignadas.length > 0) onToast(`${res.reasignadas.length} clase(s) ahora las da ${destino?.nombre ?? 'el nuevo instructor'}`);
  }

  return (
    <Dialog open={instructor !== null} onOpenChange={o => !o && !enviando && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Pasar las clases de {instructor?.nombre}</DialogTitle></DialogHeader>

        {resultado ? (
          <div className="space-y-4">
            <p className="text-[13px] text-foreground">
              {resultado.movidas === 0
                ? 'No había ninguna clase suya en esas fechas.'
                : `${resultado.movidas} clase${resultado.movidas === 1 ? '' : 's'} cambiada${resultado.movidas === 1 ? '' : 's'} de instructor.`}
              {resultado.conflictos > 0 && ` ${resultado.conflictos} se quedaron sin mover porque ya tenía otra clase a esa hora.`}
              {resultado.avisadas > 0 && ` Se ha avisado a ${resultado.avisadas} cliente(s).`}
            </p>
            <button onClick={onClose} className="w-full py-2 rounded-xl text-[13px] font-bold text-primary-foreground bg-primary hover:brightness-95">
              Cerrar
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <div>
              <label htmlFor="reasig-destino" className={labelCls}>¿Quién las da a partir de ahora?</label>
              <select id="reasig-destino" className={inputCls} value={destinoId} disabled={enviando}
                onChange={e => setDestinoId(e.target.value)}>
                <option value="">Elige a alguien…</option>
                {destinos.map(i => <option key={i.id} value={i.id}>{nombreEnLista(i, destinos)}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="reasig-desde" className={labelCls}>Desde</label>
                <input id="reasig-desde" type="date" className={inputCls} value={desde} disabled={enviando}
                  onChange={e => setDesde(e.target.value)} />
              </div>
              <div>
                <label htmlFor="reasig-hasta" className={labelCls}>Hasta</label>
                <input id="reasig-hasta" type="date" className={inputCls} value={hasta} disabled={enviando}
                  onChange={e => setHasta(e.target.value)} />
              </div>
            </div>
            {!rangoValido && <p role="alert" className="text-[11.5px] text-destructive">La fecha de fin es anterior a la de inicio.</p>}

            <p className="text-[12.5px] text-muted-foreground">
              {candidatas.length === 0
                ? 'No tiene ninguna clase en esas fechas.'
                : `${candidatas.length} clase${candidatas.length === 1 ? '' : 's'} en ese periodo${apuntadas > 0 ? `, con ${apuntadas} cliente(s) apuntada(s)` : ', sin nadie apuntado'}.`}
            </p>

            <label className="flex items-start gap-2.5 cursor-pointer">
              <input type="checkbox" checked={omitir} disabled={enviando} onChange={e => setOmitir(e.target.checked)} className="w-4 h-4 mt-0.5 rounded accent-brand" />
              <span className="text-[12.5px] text-foreground">
                Saltar las que choquen
                <span className="block text-[11.5px] text-muted-foreground">Si a esa hora ya da otra clase, esa se queda como está en vez de fallar todo.</span>
              </span>
            </label>

            {apuntadas > 0 && (
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input type="checkbox" checked={avisar} disabled={enviando} onChange={e => setAvisar(e.target.checked)} className="w-4 h-4 mt-0.5 rounded accent-brand" />
                <span className="text-[12.5px] text-foreground">
                  Avisar a los clientes del cambio
                  <span className="block text-[11.5px] text-muted-foreground">Por email y aviso en su app, una vez por clase.</span>
                </span>
              </label>
            )}

            {error && <p role="alert" className="text-[12.5px] text-destructive">{error}</p>}

            <div className="flex gap-2 pt-1">
              <button onClick={onClose} disabled={enviando}
                className="flex-1 py-2 rounded-xl text-[13px] font-medium border border-border text-muted-foreground hover:bg-muted disabled:opacity-40">
                Cancelar
              </button>
              <button onClick={ejecutar} disabled={enviando || !destinoId || candidatas.length === 0 || !rangoValido}
                className="flex-1 py-2 rounded-xl text-[13px] font-bold text-primary-foreground bg-primary disabled:opacity-40 hover:brightness-95">
                {enviando ? 'Pasando…' : `Pasar ${candidatas.length} clase${candidatas.length === 1 ? '' : 's'}`}
              </button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ─── Horas del mes por instructora ───────────────────────────────────────────

function HorasDialog({ instructor, sesiones, tiposClase, horasSemanalesContrato, onClose }: {
  instructor: Instructor | null; sesiones: Sesion[]; tiposClase: TipoClase[];
  horasSemanalesContrato: number | null; onClose: () => void;
}) {
  const [mesAtras, setMesAtras] = useState(0);
  // Reinicia el mes al cambiar de instructora — ajuste de estado durante el
  // render (patrón recomendado), no un efecto: evita el cascading render de
  // "setState síncrono dentro de un efecto".
  const [instructorAnteriorId, setInstructorAnteriorId] = useState(instructor?.id);
  if (instructor?.id !== instructorAnteriorId) {
    setInstructorAnteriorId(instructor?.id);
    setMesAtras(0);
  }

  // `mes`/`mesFin` salían de un `new Date()` leído en cada render, así que eran
  // objetos nuevos cada vez y no podían ir en las dependencias del memo de
  // abajo: llevaba `mesAtras` en su lugar. Funcionaba, pero el memo declaraba
  // depender de algo distinto de lo que usa, y eso es lo que se rompe la
  // próxima vez que alguien toque este cálculo. Con el año y el mes en
  // primitivas, las dos fechas ya son estables y las deps pueden decir la verdad.
  const ref = new Date();
  const anioRef = ref.getFullYear();
  const mesRef = ref.getMonth();
  const mes = useMemo(() => new Date(anioRef, mesRef - mesAtras, 1), [anioRef, mesRef, mesAtras]);
  const mesFin = useMemo(() => new Date(anioRef, mesRef - mesAtras + 1, 1), [anioRef, mesRef, mesAtras]);

  const filas = useMemo(() => {
    if (!instructor) return [];
    const tipoById = new Map(tiposClase.map(t => [t.id, t]));
    return sesiones
      .filter(s => {
        if (s.instructorId !== instructor.id || s.cancelada) return false;
        const d = new Date(s.inicio);
        return d >= mes && d < mesFin;
      })
      .sort((a, b) => a.inicio.localeCompare(b.inicio))
      .map(s => {
        const ini = new Date(s.inicio);
        const horas = Math.max(0, (new Date(s.fin).getTime() - ini.getTime()) / 3600000);
        return { id: s.id, inicio: ini, clase: tipoById.get(s.tipoClaseId)?.nombre ?? 'Clase', horas };
      });
  }, [instructor, sesiones, tiposClase, mes, mesFin]);

  // Asignadas / realizadas / diferencia contra contrato. Sin memo, igual que el
  // `totalHoras` que había antes: es un recorrido de las clases de un mes, y
  // meterlo en un useMemo obligaría a declarar `new Date()` como dependencia,
  // que es justo lo que no puede serlo.
  const resumen = resumenHoras(
    filas.map(f => ({ inicio: f.inicio, horas: f.horas })),
    new Date(),
    horasSemanalesContrato,
  );
  const totalHoras = resumen.asignadas;
  const fmtMes = mes.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
  const fmtDif = (h: number) => `${h > 0 ? '+' : h < 0 ? '−' : ''}${textoHoras(Math.abs(h))}`;

  function exportar() {
    if (!instructor) return;
    const esc = (v: string | number) => { const s = String(v); return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const rows: (string | number)[][] = [['Fecha', 'Hora', 'Clase', 'Horas']];
    for (const f of filas) {
      rows.push([
        f.inicio.toLocaleDateString('es-ES'),
        f.inicio.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }),
        f.clase,
        horasCsv(f.horas),
      ]);
    }
    rows.push(['', '', 'TOTAL', horasCsv(totalHoras)]);
    const csv = rows.map(r => r.map(esc).join(';')).join('\r\n');
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `horas-${instructor.nombre.toLowerCase().replace(/\s+/g, '-')}-${mes.toISOString().slice(0, 7)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  return (
    <Dialog open={instructor !== null} onOpenChange={open => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Horas de {instructor?.nombre}</DialogTitle>
        </DialogHeader>

        <div className="flex items-center justify-between">
          <button onClick={() => setMesAtras(m => Math.min(m + 1, 11))} disabled={mesAtras >= 11} aria-label="Mes anterior"
            className="zona-tactil w-8 h-8 flex items-center justify-center rounded-lg hover:bg-muted text-muted-foreground disabled:opacity-30">
            <ChevronLeft size={16} />
          </button>
          <p className="text-[14px] font-bold text-foreground capitalize">{fmtMes}</p>
          <button onClick={() => setMesAtras(m => Math.max(m - 1, 0))} disabled={mesAtras === 0} aria-label="Mes siguiente"
            className="zona-tactil w-8 h-8 flex items-center justify-center rounded-lg hover:bg-muted text-muted-foreground disabled:opacity-30">
            <ChevronRight size={16} />
          </button>
        </div>

        <div className="flex items-center gap-6 py-3 px-4 rounded-xl bg-muted/50">
          <div>
            <p className="text-[20px] font-extrabold text-foreground leading-none tabular-nums">{textoHoras(resumen.asignadas)}</p>
            <p className="text-[11px] text-muted-foreground mt-1">asignadas este mes</p>
          </div>
          <div className="pl-6 border-l border-border">
            <p className="text-[20px] font-extrabold text-foreground leading-none tabular-nums">{textoHoras(resumen.realizadas)}</p>
            <p className="text-[11px] text-muted-foreground mt-1">ya realizadas</p>
          </div>
          <div className="pl-6 border-l border-border">
            <p className="text-[20px] font-extrabold text-foreground leading-none tabular-nums">{filas.length}</p>
            <p className="text-[11px] text-muted-foreground mt-1">clase{filas.length === 1 ? '' : 's'}</p>
          </div>
        </div>

        {/* Sin contrato definido no se enseña ninguna comparación: un 0 dejaría
            a todo el mundo "por encima de contrato" sin haberlo pactado. */}
        {resumen.contratoMes != null && resumen.diferencia != null && (
          <div className="flex items-center justify-between gap-3 py-2.5 px-4 rounded-xl border border-border">
            <div className="min-w-0">
              <p className="text-[12.5px] font-semibold text-foreground">
                Contrato: {textoHoras(horasSemanalesContrato ?? 0)}/semana
              </p>
              <p className="text-[11px] text-muted-foreground">
                ≈ {textoHoras(resumen.contratoMes)} al mes (52 semanas entre 12)
              </p>
            </div>
            <div className="text-right shrink-0">
              <p className={cn(
                'text-[16px] font-extrabold leading-none tabular-nums',
                Math.abs(resumen.diferencia) < 0.05 ? 'text-foreground'
                  : resumen.diferencia > 0 ? 'text-warning' : 'text-muted-foreground',
              )}>
                {fmtDif(resumen.diferencia)}
              </p>
              <p className="text-[11px] text-muted-foreground mt-1">
                {Math.abs(resumen.diferencia) < 0.05 ? 'en contrato'
                  : resumen.diferencia > 0 ? 'por encima' : 'por debajo'}
              </p>
            </div>
          </div>
        )}

        {filas.length === 0 ? (
          <p className="text-[13px] text-muted-foreground text-center py-6">Sin clases este mes.</p>
        ) : (
          <div className="max-h-72 overflow-y-auto divide-y divide-[#F1F1F4] -mx-1 px-1">
            {filas.map(f => (
              <div key={f.id} className="flex items-center justify-between py-2 gap-3">
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-foreground truncate">{f.clase}</p>
                  <p className="text-[11.5px] text-muted-foreground capitalize">
                    {f.inicio.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' })} · {f.inicio.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}
                  </p>
                </div>
                <span className="text-[13px] font-bold text-foreground tabular-nums shrink-0">{textoHoras(f.horas)}</span>
              </div>
            ))}
          </div>
        )}

        <div className="flex justify-end pt-1">
          <button onClick={exportar} disabled={filas.length === 0}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl border border-border text-[13px] font-semibold text-foreground hover:bg-muted disabled:opacity-40">
            <Download size={14} /> Exportar CSV
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Vacaciones y bajas de una instructora ───────────────────────────────────

const TIPO_AUSENCIA_LABEL: Record<AusenciaInstructora['tipo'], string> = {
  VACACIONES: 'Vacaciones', BAJA_MEDICA: 'Baja médica', OTRO: 'Otra ausencia',
};

function AusenciasDialog({ instructor, onClose }: { instructor: Instructor | null; onClose: () => void }) {
  const [items, setItems] = useState<AusenciaInstructora[]>([]);
  const [cargando, setCargando] = useState(false);
  const [tipo, setTipo] = useState<AusenciaInstructora['tipo']>('VACACIONES');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [motivo, setMotivo] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');

  const instructorId = instructor?.id;
  const cargar = useCallback(async (id: string) => {
    setCargando(true); setError(''); setAviso('');
    setTipo('VACACIONES'); setDesde(''); setHasta(''); setMotivo('');
    setItems(await listarAusencias(id));
    setCargando(false);
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (instructorId) void cargar(instructorId); }, [instructorId, cargar]);

  async function guardar() {
    if (!instructor || !desde || !hasta || guardando) return;
    if (hasta < desde) { setError('La fecha de fin es anterior a la de inicio.'); return; }
    setGuardando(true); setError(''); setAviso('');
    const r = await crearAusencia({ instructorId: instructor.id, tipo, desde, hasta, motivo });
    setGuardando(false);
    if ('error' in r) { setError(r.error); return; }
    setAviso(r.clasesAfectadas > 0
      ? `Guardada. Ojo: ${r.clasesAfectadas} ${r.clasesAfectadas === 1 ? 'clase suya cae' : 'clases suyas caen'} en esas fechas: hay que cubrirlas.`
      : 'Guardada. No tiene clases en esas fechas.');
    setDesde(''); setHasta(''); setMotivo('');
    setItems(await listarAusencias(instructor.id));
  }

  async function borrar(id: string) {
    if (!instructor) return;
    setItems(prev => prev.filter(a => a.id !== id));
    await borrarAusencia(id);
    setItems(await listarAusencias(instructor.id));
  }

  const fmt = (iso: string) =>
    new Date(`${iso}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });

  return (
    <Dialog open={instructor !== null} onOpenChange={open => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Vacaciones y bajas · {instructor?.nombre}</DialogTitle>
        </DialogHeader>

        <p className="text-[12.5px] text-muted-foreground -mt-1 mb-3">
          Mientras dure la ausencia no se le ofrecerán sustituciones ni saldrá como candidata.
        </p>

        <div className="rounded-2xl border border-border bg-muted/30 p-3.5 space-y-2.5">
          <div className="flex gap-1.5">
            {(Object.keys(TIPO_AUSENCIA_LABEL) as AusenciaInstructora['tipo'][]).map(t => (
              <button key={t} onClick={() => setTipo(t)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12px] font-bold transition-colors ${tipo === t ? 'bg-brand text-brand-foreground' : 'bg-card border border-border text-muted-foreground hover:text-foreground'}`}>
                {t === 'VACACIONES' ? <Plane size={12} /> : t === 'BAJA_MEDICA' ? <Stethoscope size={12} /> : <CalendarOff size={12} />}
                {TIPO_AUSENCIA_LABEL[t]}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className={labelCls}>Desde</span>
              <input type="date" value={desde} onChange={e => setDesde(e.target.value)} className={inputCls} />
            </label>
            <label className="block">
              <span className={labelCls}>Hasta</span>
              <input type="date" value={hasta} onChange={e => setHasta(e.target.value)} min={desde || undefined} className={inputCls} />
            </label>
          </div>
          <input value={motivo} onChange={e => setMotivo(e.target.value)}
            placeholder="Nota (opcional, solo la ves tú)" className={inputCls} />
          {error && <p className="text-[12.5px] text-destructive">{error}</p>}
          {aviso && (
            <p className="flex items-start gap-1.5 text-[12.5px] text-warning">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" />{aviso}
            </p>
          )}
          <button onClick={guardar} disabled={!desde || !hasta || guardando}
            className="w-full py-2.5 rounded-xl bg-brand text-brand-foreground text-[13px] font-bold disabled:opacity-40">
            {guardando ? 'Guardando…' : 'Registrar ausencia'}
          </button>
        </div>

        <div className="mt-3 max-h-[38vh] overflow-y-auto">
          {cargando ? (
            <p className="text-[13px] text-muted-foreground py-4 text-center">Cargando…</p>
          ) : items.length === 0 ? (
            <p className="text-[13px] text-muted-foreground py-4 text-center">Sin ausencias registradas.</p>
          ) : items.map(a => (
            <div key={a.id} className="flex items-center gap-3 py-2.5 border-b border-border/60 last:border-0">
              <span className="w-8 h-8 rounded-full bg-muted flex items-center justify-center shrink-0">
                {a.tipo === 'VACACIONES' ? <Plane size={14} className="text-muted-foreground" />
                  : a.tipo === 'BAJA_MEDICA' ? <Stethoscope size={14} className="text-muted-foreground" />
                  : <CalendarOff size={14} className="text-muted-foreground" />}
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-[13px] font-bold text-foreground">{TIPO_AUSENCIA_LABEL[a.tipo]}</p>
                <p className="text-[12px] text-muted-foreground">
                  {fmt(a.desde)} → {fmt(a.hasta)}{a.motivo ? ` · ${a.motivo}` : ''}
                </p>
              </div>
              <button onClick={() => borrar(a.id)} aria-label="Quitar ausencia"
                className="shrink-0 text-muted-foreground/60 hover:text-destructive">
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Valoraciones de una instructora (leer cada ⭐ + comentario) ───────────────

function Estrellas({ n, size = 14 }: { n: number; size?: number }) {
  return (
    <span className="inline-flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map(s => (
        <Star key={s} size={size} fill={s <= n ? '#F5B301' : 'none'} stroke={s <= n ? '#F5B301' : '#CBD5E1'} strokeWidth={1.6} />
      ))}
    </span>
  );
}

function ValoracionesDialog({ instructor, tiposClase, onClose }: {
  instructor: Instructor | null;
  tiposClase: import('@/lib/types').TipoClase[];
  onClose: () => void;
}) {
  const [items, setItems] = useState<ValoracionDetalle[]>([]);
  const [cargando, setCargando] = useState(false);

  useEffect(() => {
    if (!instructor) return;
    let vivo = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCargando(true); setItems([]);
    listarValoraciones(instructor.id).then(r => { if (vivo) { setItems(r); setCargando(false); } });
    return () => { vivo = false; };
  }, [instructor]);

  const total = items.length;
  const media = total ? items.reduce((a, v) => a + v.puntuacion, 0) / total : 0;
  const dist = [5, 4, 3, 2, 1].map(n => ({ n, c: items.filter(v => v.puntuacion === n).length }));
  const tipoNombre = (id: string | null) => tiposClase.find(t => t.id === id)?.nombre ?? 'Clase';
  const fechaCorta = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }) : '');

  return (
    <Dialog open={!!instructor} onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Valoraciones de {instructor?.nombre}</DialogTitle>
        </DialogHeader>
        {cargando ? (
          <p className="text-sm text-muted-foreground py-10 text-center">Cargando…</p>
        ) : total === 0 ? (
          <div className="py-10 text-center">
            <div className="w-12 h-12 rounded-2xl bg-[#FEF9C3] flex items-center justify-center mx-auto mb-3"><Star size={22} className="text-[#F5B301]" fill="#F5B301" /></div>
            <p className="text-[15px] font-bold text-foreground">Aún sin valoraciones</p>
            <p className="text-[13px] text-muted-foreground mt-1">Cuando los clientes valoren sus clases, aparecerán aquí.</p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center gap-5 rounded-2xl border border-border bg-muted/30 p-4">
              <div className="text-center shrink-0">
                <p className="text-[34px] font-extrabold text-foreground leading-none tabular-nums">{valoracionMedia(media)}</p>
                <div className="mt-1.5 flex justify-center"><Estrellas n={Math.round(media)} size={13} /></div>
                <p className="text-[11px] text-muted-foreground mt-1">{total} valoración{total === 1 ? '' : 'es'}</p>
              </div>
              <div className="flex-1 space-y-1">
                {dist.map(({ n, c }) => (
                  <div key={n} className="flex items-center gap-2">
                    <span className="text-[11px] text-muted-foreground w-2 tabular-nums">{n}</span>
                    <Star size={10} fill="#F5B301" stroke="#F5B301" className="shrink-0" />
                    <div className="flex-1 h-1.5 rounded-full bg-black/[0.06] overflow-hidden"><div className="h-full rounded-full bg-[#F5B301]" style={{ width: `${total ? Math.round(100 * c / total) : 0}%` }} /></div>
                    <span className="text-[11px] text-muted-foreground w-4 text-right tabular-nums">{c}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="space-y-2.5 max-h-[46vh] overflow-y-auto pr-1">
              {items.map(v => (
                <div key={v.id} className="rounded-xl border border-border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <Estrellas n={v.puntuacion} size={14} />
                    <span className="text-[11px] text-muted-foreground shrink-0">{fechaCorta(v.creado_en)}</span>
                  </div>
                  {v.comentario && <p className="text-[13px] text-foreground mt-2 leading-relaxed">“{v.comentario}”</p>}
                  <p className="text-[11px] text-muted-foreground mt-2">
                    {tipoNombre(v.tipo_clase_id)}{v.inicio ? ` · ${fechaCorta(v.inicio)}` : ''}{v.alumna ? ` · ${v.alumna}` : ''}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
