'use client';

// ─────────────────────────────────────────────────────────────────────────────
// Lo que se puede hacer con la membresía de UNA persona, en un solo sitio: lo usan
// la ficha del cliente y «Membresías → Contratadas» (20-dic-2026). Mismo patrón que
// `useAccionesRecibo`: el hook guarda el estado de cada flujo y devuelve sus
// manejadores y `dialogos`, que se pintan una vez donde se use.
//
// Aquí no se decide ninguna regla de cobro. Los flujos vienen tal cual de la ficha
// (antes vivían en `ficha-clienta.tsx`) y llaman a las mismas funciones del contexto,
// que van por el servidor:
//   · asignar / cambiar → `assignPlan` (`/api/suscripciones/asignar`): matrícula,
//     cortesía, cupo de la tarifa y aforo los comprueba el servidor y la base;
//   · baja → `programarBajaSuscripcion` (a fin de periodo, con preaviso) o
//     `cancelarSuscripcion` (ahora), con lo que pasa con sus recibos dicho antes;
//   · pausar → `DialogoPausa` (`pausas_membresia`), reanudar → `reanudarSuscripcion`;
//   · reactivar → `consultarReactivacion` (el servidor dice el caso y el importe) y, tras
//     confirmar con el importe a la vista, `reactivarSuscripcion` con ese mismo importe;
//   · fecha de renovación → `cambiarFechaRenovacion`.
// ─────────────────────────────────────────────────────────────────────────────

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { XCircle } from 'lucide-react';
import { asignableEnPanel, avisoSinAsignables } from '@/lib/planes/asignable';
import { useStudio } from '@/lib/studio-context';
import { useRol, puedeMoverDinero, puedeGestionarClientas, puedeDarCortesia } from '@/lib/permisos';
import type { PlanTarifa, Suscripcion } from '@/lib/types';
import { nombrePeriodo } from '@/lib/bono-logic';
import { prorrateoDeAlta } from '@/lib/billing/prorrateo';
import { simularCambioDeCuota } from '@/lib/api-client';
import type { Simulacion } from '@/lib/membresias/simulacion';
import { atajosDeRenovacion, puedeCambiarFechaRenovacion } from '@/lib/cobros/fecha-renovacion-reglas';
import { asignarVentaAClienta, esError, ventasPorAsignarDePlan, type VentaPorAsignar } from '@/lib/pos/cliente';
import { DialogoPlazaFija } from '@/components/plazas-fijas/dialogo-plaza-fija';
import { textoClasesFijasGuardadas } from '@/lib/plazas-fijas-guardadas';
import { textoPlazaFijaSinCuota } from '@/lib/plazas-fijas-sin-cuota';
import { ERROR_GENERICO } from '@/lib/errores';
import { puedeProgramarBaja } from '@/lib/billing/baja-al-vencer';
import { consultarBajaPreaviso, consultarReservasTrasBaja, type ReservaPosterior } from '@/lib/cuotas/baja-preaviso-cliente';
import { cabeceraBajaAlFinal, frasesBajaPreaviso, resumenBajaConfirmada, type BajaPreaviso } from '@/lib/cuotas/baja-preaviso-textos';
import { textoCobrosAlCancelar, type ReciboPendienteDeLaCuota } from '@/lib/billing/texto-cancelar-cuota';
import { dbRecibosPendientesDeCuota, dbSocioTieneAlgunPlan } from '@/lib/supabase-data';
import { promocionMatriculaVigente } from '@/lib/billing/primer-plan';
import { validarMotivoCortesia } from '@/lib/billing/cortesia';
import { suscripcionesQueDaDeBajaElAlta } from '@/lib/billing/alta-bajas';
import { fechaCortaEstudio, formatEuro, horaEstudio, hoyEnEstudio, masDias } from '@/lib/utils';
import { plazaFijaViva } from '@/lib/student/plaza-fija';
import { DialogoPausa, usePausas, type Pausas } from '@/components/clientas/ficha/pausa-membresia';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import type { MostrarToast } from '@/components/ui/toast';

export interface AvisosMembresia {
  ok: MostrarToast;
  error: (mensaje: string) => void;
}

/** Lo que se le puede ofrecer a quien mira esta membresía: los botones se pintan con esto. */
export interface PuedeMembresia {
  /** Asignar un plan (no tiene) o cambiarlo (tiene). */
  asignar: boolean;
  cambiar: boolean;
  pausar: boolean;
  /** Por qué no se puede pausar aunque el botón se vea (política del estudio), o la ayuda del tope. */
  pausarAyuda: string | undefined;
  pausarApagado: boolean;
  reanudar: boolean;
  reactivar: boolean;
  darDeBaja: boolean;
  /** La baja programada se puede quitar (no en una cortesía: la base lo impide). */
  deshacerBaja: boolean;
  cambiarFecha: boolean;
}

export interface GestionMembresia {
  /** La suscripción gestionada y su tarifa (la de la ficha, o la fila elegida en Contratadas). */
  suscripcion: Suscripcion | undefined;
  plan: PlanTarifa | null;
  puede: PuedeMembresia;
  abrirAsignar: () => void;
  abrirBaja: () => void;
  abrirPausa: () => void;
  abrirFechaRenovacion: () => void;
  reanudar: () => Promise<void>;
  reactivar: () => Promise<void>;
  quitarBajaProgramada: () => Promise<void>;
  /** Un cambio de plan o una baja en vuelo (para apagar botones). */
  ocupado: boolean;
  reactivando: boolean;
  /** Pausas de membresía de esta persona (las pinta `EstadoPausa`). */
  pausas: Pausas;
  dialogos: ReactNode;
}

// Mismo formato que la ficha (`fecha` de ficha-clienta): día, mes corto y año.
const FORMATO_FECHA = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
function fecha(iso: string) {
  return FORMATO_FECHA.format(new Date(iso));
}
function fechaLarga(iso: string) {
  return new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', timeZone: 'UTC' });
}

export function useGestionMembresia({ socioId, suscripcion, avisos, onDiferenciaPendiente, abrirAsignarAlInicio = false, pausasCompartidas }: {
  socioId: string;
  suscripcion: Suscripcion | undefined;
  avisos: AvisosMembresia;
  /** «Asignar membresía» de Contratadas: el diálogo de elegir plan sale abierto al montar. */
  abrirAsignarAlInicio?: boolean;
  /** Las pausas son de la persona, no de cada plan: quien pinta varios a la vez las lee una sola vez y las reparte. */
  pausasCompartidas?: Pausas;
  /** Tras cambiar cobrando la diferencia: la ficha abre Pagos, donde queda el recibo. */
  onDiferenciaPendiente?: () => void;
}): GestionMembresia {
  const rol = useRol();
  const {
    studio, socios, planesTarifa, suscripciones, plazasFijas,
    assignPlan, reanudarSuscripcion, consultarReactivacion, reactivarSuscripcion, cancelarSuscripcion, programarBajaSuscripcion,
    cambiarFechaRenovacion, refrescarTrasVentaPOS, refrescarTrasPausa,
  } = useStudio();
  const puedeCobrar = puedeMoverDinero(rol);
  const puedeCortesia = puedeDarCortesia(rol, studio?.recepcionDaCortesias === true);
  const pausasPropias = usePausas(socioId, !pausasCompartidas && puedeGestionarClientas(rol));
  const pausas = pausasCompartidas ?? pausasPropias;
  const socio = socios.find(s => s.id === socioId);
  const nombre = socio?.nombre ?? 'Esta persona';
  const plan = suscripcion ? planesTarifa.find(p => p.id === suscripcion.planId) ?? null : null;
  const tienePlazaFija = plazasFijas.some(p => p.socioId === socioId && plazaFijaViva(p, hoyEnEstudio()));
  // La misma condición que cerrar_plazas_fijas_tras_baja: repartida con clase fija y sin otra cuota mensual.
  const claseFijaTerminaConLaCuota = !!plan?.repartoSesiones && !!plan.plazaFijaConReparto && !suscripciones.some(s =>
    s.socioId === socioId && s.id !== suscripcion?.id && (s.estado === 'ACTIVA' || s.estado === 'PAUSADA')
    && planesTarifa.find(p => p.id === s.planId)?.tipo === 'MENSUAL');
  // Su cuota en vigor, si tiene: un bono o una clase suelta se SUMAN a ella; otra cuota la
  // sustituye (decisión del 20-dic-2026). Cada opción lo dice antes de elegir, con la MISMA
  // regla que usa el alta y exige la base (`suscripcionesQueDaDeBajaElAlta`).
  const cuotaActiva = suscripciones.find(s => s.socioId === socioId && s.estado === 'ACTIVA'
    && planesTarifa.find(p => p.id === s.planId)?.tipo === 'MENSUAL');
  const planCuotaActiva = cuotaActiva ? planesTarifa.find(p => p.id === cuotaActiva.planId) ?? null : null;
  // Una cuota en pausa no se sustituye: al terminar la pausa volvería y quedarían dos
  // cuotas renovando (#3198 lo rechaza en la base con CUOTA_PAUSADA). Se avisa antes.
  const cuotaPausada = suscripciones.find(s => s.socioId === socioId && s.estado === 'PAUSADA'
    && planesTarifa.find(p => p.id === s.planId)?.tipo === 'MENSUAL');
  /** Por qué no se puede elegir `p` desde aquí, o null. Misma regla que el alta (`suscripcionesQueDaDeBajaElAlta`). */
  function bloqueoDe(p: PlanTarifa): string | null {
    if (p.tipo !== 'MENSUAL') return null;
    if (cuotaPausada) return 'Tiene su cuota en pausa: termina la pausa o dala de baja antes de asignarle otra cuota';
    const sustituye = suscripcionesQueDaDeBajaElAlta({ socioId, tipoPlanNuevo: p.tipo, suscripciones, planes: planesTarifa });
    if (sustituye.some(s => s.stripeSubscriptionId)) {
      return p.id === planCuotaActiva?.id
        ? 'Es su cuota actual y la cobra Stripe: se gestiona en Stripe'
        : 'Su cuota la cobra Stripe: cancélala antes en Stripe para cambiarla por otra cuota';
    }
    return null;
  }

  const [showChangePlan, setShowChangePlan] = useState(abrirAsignarAlInicio);
  const [editandoPausa, setEditandoPausa] = useState(false);
  const [cambiandoPlan, setCambiandoPlan] = useState(false);
  // Cerrojo síncrono: dos clics en el mismo tick pasan el `useState` (se lee antes de repintar).
  const cambiandoPlanRef = useRef(false);
  // Un solo cerrojo SÍNCRONO para las demás acciones (baja, reactivar, reanudar, fecha,
  // venta del TPV): el estado de React llega tarde para un doble clic en el mismo instante.
  const cerrojo = useRef(false);
  const [reanudando, setReanudando] = useState(false);
  function enExclusiva<A extends unknown[]>(fn: (...a: A) => Promise<void>) {
    return async (...a: A) => {
      if (cerrojo.current) return;
      cerrojo.current = true;
      try { await fn(...a); } finally { cerrojo.current = false; }
    };
  }
  // «Cambiar la fecha de renovación» de la cuota: la fecha escrita y lo que contestó el servidor.
  const [fechaRenovacion, setFechaRenovacion] = useState<{ valor: string; error: string | null; enCurso: boolean } | null>(null);
  // Cambio de cuota a cuota: cómo se trata el periodo ya pagado (cobrar la diferencia, mantener la renovación o ciclo nuevo).
  // Lo que pasaría con cada forma de cambiar, SIMULADO por el servidor (contrato §4) con las mismas reglas que lo
  // ejecutan. El panel no calcula importes ni decide si se puede: enseña lo simulado y lo confirma tal cual.
  const [cambioDiferencia, setCambioDiferencia] = useState<{
    planId: string; nombrePlan: string; precioNuevo: number; conDiferencia: Simulacion | null; alRenovar: Simulacion | null;
  } | null>(null);
  // «Asignar plan» de cortesía: sin recibo ni matrícula, con el motivo en su historial.
  const [cortesia, setCortesia] = useState<{ activa: boolean; motivo: string }>({ activa: false, motivo: '' });
  // Primer plan de pago con matrícula: se enseña el importe ANTES de confirmar, y quien tiene permiso puede eximirla.
  const [confirmMatricula, setConfirmMatricula] = useState<{ plan: PlanTarifa; promo: boolean; eximir: boolean; motivo: string; error: string | null } | null>(null);
  // El plan que se iba a dar de alta y las ventas del TPV que ya lo cobraron sin cliente. `null` = nada que avisar.
  const [ventaPorAsignar, setVentaPorAsignar] = useState<{ planId: string; nombrePlan: string; ventas: VentaPorAsignar[]; cobrarDiferencia?: { importe: number }; sinMatricula?: { motivo: string } } | null>(null);
  const [asignandoVenta, setAsignandoVenta] = useState(false);
  // Tras asignar una cuota: el nombre del plan mientras se pregunta si le da clase fija, y el diálogo si dice que sí.
  const [ofrecerPlazaFija, setOfrecerPlazaFija] = useState<string | null>(null);
  // El nombre se guarda aparte: al cerrar, `ofrecerPlazaFija` pasa a null antes de que acabe
  // la animación y la ventana decía ««» ya está asignado» un instante (visto en producción).
  const [planOfrecido, setPlanOfrecido] = useState('');
  const [dialogoPlazaFija, setDialogoPlazaFija] = useState(false);
  const [reactivando, setReactivando] = useState(false);
  // Lo que costaría reactivar, según el servidor: se enseña ANTES de confirmar y se manda
  // de vuelta tal cual (el servidor rechaza si ha cambiado entre medias).
  const [reactivacion, setReactivacion] = useState<{ susId: string; importe: number; caso: string; frase: string } | null>(null);
  // Qué pregunta la baja se decide AL ABRIRLA: si se recalculara al pintar, al cancelar
  // cambiaría de texto y de botones mientras se cierra (visto en producción).
  const [confirmarCancelarSus, setConfirmarCancelarSus] = useState<'elegir' | 'confirmar' | null>(null);
  // Los recibos pendientes de esa cuota, leídos al abrir la ventana (ver `abrirBaja`).
  const [pendientesCuota, setPendientesCuota] = useState<ReciboPendienteDeLaCuota[]>([]);
  const [vistaPreaviso, setVistaPreaviso] = useState<BajaPreaviso | null>(null);
  const [falloPreaviso, setFalloPreaviso] = useState<string | null>(null);
  // Lo que tiene reservado después del último día (I-025). `lista: null` = no se ha podido leer.
  const [tras, setTras] = useState<{ clave: string; lista: ReservaPosterior[] | null } | null>(null);

  // Qué reservas se cancelan lo simula el servidor dentro del diálogo, con la misma lectura que la pausa.
  function abrirPausa() {
    setEditandoPausa(true);
  }

  // La clase fija va con la cuota (con bono se reserva clase a clase): el momento de darla
  // es justo al asignar la cuota. Solo se pregunta; con un bono, o si ya tiene, nada.
  function ofrecerPlazaFijaSiCuota(planId: string, nombrePlan: string) {
    const esCuota = planesTarifa.find(p => p.id === planId)?.tipo === 'MENSUAL';
    if (esCuota && !tienePlazaFija) {
      setPlanOfrecido(nombrePlan);
      setOfrecerPlazaFija(nombrePlan);
    }
  }

  // Cuota → cuota: se simulan en el servidor las dos formas de cambiar sin empezar un ciclo nuevo (cobrando la
  // diferencia, si el estudio lo tiene encendido, y manteniendo la renovación). Solo se miran los tipos para no
  // preguntar en balde; si se puede y cuánto lo dice la simulación. `null` = no se ha podido simular (ya avisado).
  async function simularCambiosA(p: PlanTarifa): Promise<{ conDiferencia: Simulacion | null; alRenovar: Simulacion | null } | null> {
    const actual = cuotaActiva;
    if (!puedeCobrar || !actual || planCuotaActiva?.tipo !== 'MENSUAL' || p.tipo !== 'MENSUAL' || p.id === planCuotaActiva.id) {
      return { conDiferencia: null, alRenovar: null };
    }
    const base = { socioId, suscripcionActualId: actual.id, planNuevoId: p.id };
    const [dif, renovar] = await Promise.all([
      studio?.cobroProporcionalAltaActivo === true ? simularCambioDeCuota({ ...base, cuando: 'ahora' }) : null,
      simularCambioDeCuota({ ...base, cuando: 'al_renovar' }),
    ]);
    const fallo = [dif, renovar].find(r => r && !r.ok);
    if (fallo && !fallo.ok) { avisos.error(fallo.error); return null; }
    const util = (r: typeof renovar | null) => (r?.ok && r.simulacion.posible === true ? r.simulacion : null);
    return { conDiferencia: util(dif), alRenovar: util(renovar) };
  }

  async function elegirPlan(p: PlanTarifa) {
    if (cortesia.activa) {
      void cambiarPlan(p.id, p.nombre, { sinCobro: { motivo: cortesia.motivo.trim() } });
      return;
    }
    // ¿Es su primer plan de pago y lleva matrícula? Se pregunta al servidor (las
    // cortesías, la de prueba y las sueltas no cuentan) y se enseña antes de cobrar.
    // Si no se puede saber, no se cobra (lo mismo que decide `assignPlan`).
    const tieneAlgunPlan = (p.matricula ?? 0) > 0 && studio?.id ? await dbSocioTieneAlgunPlan(socioId, studio.id) : null;
    if (tieneAlgunPlan === false) {
      setShowChangePlan(false);
      setConfirmMatricula({ plan: p, promo: promocionMatriculaVigente(p, hoyEnEstudio()), eximir: false, motivo: '', error: null });
      return;
    }
    if (cambiandoPlanRef.current) return;
    cambiandoPlanRef.current = true;
    setCambiandoPlan(true);
    let sims: Awaited<ReturnType<typeof simularCambiosA>>;
    try {
      sims = await simularCambiosA(p);
    } finally {
      cambiandoPlanRef.current = false;
      setCambiandoPlan(false);
    }
    if (!sims) return;
    if (sims.conDiferencia || sims.alRenovar) { setCambioDiferencia({ planId: p.id, nombrePlan: p.nombre, precioNuevo: p.precio, ...sims }); return; }
    void cambiarPlan(p.id, p.nombre);
  }

  // Confirmar el primer plan con matrícula: cobrándola, o eximida (antes, en el servidor: permiso, motivo y auditoría).
  async function confirmarMatricula() {
    const c = confirmMatricula;
    if (!c) return;
    if (!c.eximir) { await cambiarPlan(c.plan.id, c.plan.nombre); return; }
    const v = validarMotivoCortesia(c.motivo);
    if (!v.ok) { setConfirmMatricula({ ...c, error: v.error }); return; }
    // La exención se anota en el servidor DESPUÉS de guardar el alta (assignPlan): si el
    // alta falla no queda ninguna exención, y si no se anota se cobra la matrícula.
    await cambiarPlan(c.plan.id, c.plan.nombre, { sinMatricula: { motivo: v.motivo } });
  }

  // Solo ASIGNA. Quitar el plan no pasa por aquí: `assignPlan(id, null)` protege a propósito
  // los bonos con saldo, así que como «cancelar» mentía. El aviso dice lo que ha pasado de verdad.
  async function cambiarPlan(planId: string, nombrePlan: string, opciones: {
    aunqueEsteCobradoEnTPV?: boolean; cobrarDiferencia?: { importe: number }; alRenovar?: { fechaRenovacionEsperada: string; precioNuevoEsperado?: number };
    sinCobro?: { motivo: string }; sinMatricula?: { motivo: string };
  } = {}) {
    if (cambiandoPlan || cambiandoPlanRef.current) return;
    cambiandoPlanRef.current = true;
    setCambiandoPlan(true);
    setCambioDiferencia(null);
    try {
      // ⚠️ Antes de cobrar el plan: ¿está ya cobrado en el TPV sin cliente? El 10-sep se
      // vendió una cuota así y, un minuto después, se dio de alta el mismo plan aquí: dos
      // recibos por un solo pago. Si la consulta falla se sigue: el aviso ayuda, no bloquea.
      // Sin cobro hoy (cortesía o mantener la renovación) no hay venta que duplicar.
      if (!opciones.aunqueEsteCobradoEnTPV && !opciones.alRenovar && !opciones.sinCobro) {
        const r = await ventasPorAsignarDePlan(planId);
        // `Array.isArray`: una respuesta con otra forma no puede tumbar el alta.
        if (!esError(r) && Array.isArray(r.ventas) && r.ventas.length > 0) {
          setShowChangePlan(false);
          setVentaPorAsignar({ planId, nombrePlan, ventas: r.ventas, cobrarDiferencia: opciones.cobrarDiferencia, sinMatricula: opciones.sinMatricula });
          return;
        }
      }
      // Cobrando la diferencia: lo hace el servidor (todo o nada, importe recalculado) y
      // deja el recibo PENDIENTE en Pagos, donde se cobra con los métodos de siempre.
      if (opciones.cobrarDiferencia && cuotaActiva) {
        const r = await assignPlan(socioId, planId, {
          cobrarDiferencia: { suscripcionActualId: cuotaActiva.id, importeConfirmado: opciones.cobrarDiferencia.importe },
        });
        setShowChangePlan(false);
        setVentaPorAsignar(null);
        onDiferenciaPendiente?.();
        avisos.ok(`Plan "${nombrePlan}" asignado · diferencia de ${formatEuro(r.importeCuota)} pendiente: cóbrala en Pagos`);
        return;
      }
      // Cuota → cuota manteniendo la fecha de renovación: lo hace el servidor, sin recibo.
      if (opciones.alRenovar && cuotaActiva) {
        await assignPlan(socioId, planId, { alRenovar: { suscripcionActualId: cuotaActiva.id, ...opciones.alRenovar } });
        setShowChangePlan(false);
        avisos.ok(`Plan "${nombrePlan}" asignado. No se cobra nada hoy: el precio nuevo se cobra al renovar.`);
        ofrecerPlazaFijaSiCuota(planId, nombrePlan);
        return;
      }
      const asignado = await assignPlan(socioId, planId, opciones.sinCobro ? { sinCobro: opciones.sinCobro } : opciones.sinMatricula ? { sinMatricula: opciones.sinMatricula } : {});
      setShowChangePlan(false);
      setVentaPorAsignar(null);
      setCortesia({ activa: false, motivo: '' });
      setConfirmMatricula(null);
      avisos.ok(opciones.sinCobro
        ? `Plan "${nombrePlan}" asignado sin cobro (cortesía)`
        : asignado.matriculaEximida ? `Plan "${nombrePlan}" asignado sin matrícula (eximida)`
        : asignado.avisoCuota ? `Plan "${nombrePlan}" asignado. ${asignado.avisoCuota}` : `Plan "${nombrePlan}" asignado`);
      ofrecerPlazaFijaSiCuota(planId, nombrePlan);
    } catch (e) {
      avisos.error(e instanceof Error ? e.message : ERROR_GENERICO);
    } finally {
      cambiandoPlanRef.current = false;
      setCambiandoPlan(false);
    }
  }

  // Asigna una venta del TPV cobrada sin cliente: el servidor entrega el plan
  // (`entregarVentaPOS`) sin volver a cobrarlo.
  const asignarVentaDelTPV = enExclusiva(async (venta: VentaPorAsignar) => {
    if (asignandoVenta || !puedeCobrar) return;
    setAsignandoVenta(true);
    try {
      const r = await asignarVentaAClienta(venta.id, socioId);
      if (esError(r)) { avisos.error(r.error); return; }
      const entregado = ventaPorAsignar;
      setVentaPorAsignar(null);
      avisos.ok(`Venta nº ${venta.numero} asignada: plan entregado sin cobrarlo otra vez`);
      await refrescarTrasVentaPOS();
      if (entregado) ofrecerPlazaFijaSiCuota(entregado.planId, entregado.nombrePlan);
    } finally {
      setAsignandoVenta(false);
    }
  });

  // ⚠️ «Cancelar» llamaba a `assignPlan(id, null)` («quítale el plan»), que con un bono con
  // sesiones sin gastar no hacía NADA y aun así decía «Plan retirado». Ver `cancelarSuscripcion`.
  function abrirBaja() {
    if (!suscripcion) return;
    // Tarifa con preaviso: se calcula antes de confirmar (plazo, fecha efectiva, último cobro).
    setVistaPreaviso(null);
    setFalloPreaviso(null);
    if (plan?.bajaPreavisoDias) void consultarBajaPreaviso(suscripcion.id, 'previsualizar').then(r => { if (r.ok) setVistaPreaviso(r.baja); else setFalloPreaviso(r.error); });
    // Sus recibos pendientes, leídos al abrir: la ventana dice qué pasará con ellos según
    // la política del estudio (`textoCobrosAlCancelar`).
    setPendientesCuota([]);
    void dbRecibosPendientesDeCuota(suscripcion.id).then(setPendientesCuota);
    setConfirmarCancelarSus(
      puedeProgramarBaja(suscripcion, plan, hoyEnEstudio()) && !suscripcion.bajaAlVencer ? 'elegir' : 'confirmar',
    );
  }

  const hastaBaja = confirmarCancelarSus === 'elegir' && suscripcion
    ? (plan?.bajaPreavisoDias ? vistaPreaviso && (vistaPreaviso.aplica ? vistaPreaviso.fechaEfectiva : suscripcion.fechaFin) : suscripcion.fechaFin)?.slice(0, 10) ?? null
    : null;
  const claveTras = hastaBaja && suscripcion ? `${suscripcion.id}:${hastaBaja}` : null;
  useEffect(() => {
    if (!claveTras) return;
    const [id, hasta] = [claveTras.slice(0, claveTras.lastIndexOf(':')), claveTras.slice(claveTras.lastIndexOf(':') + 1)];
    let vigente = true;
    void consultarReservasTrasBaja(id, hasta).then(lista => { if (vigente) setTras({ clave: claveTras, lista }); });
    return () => { vigente = false; };
  }, [claveTras]);
  // Sin saber qué hay reservado después, no se programa la baja.
  const trasLeido = claveTras && tras?.clave === claveTras ? tras.lista : undefined;

  const cancelarAhora = enExclusiva(async () => {
    if (!suscripcion || cambiandoPlan) return;
    setCambiandoPlan(true);
    try {
      const res = await cancelarSuscripcion(suscripcion.id);
      if (res.ok) avisos.ok('Suscripción cancelada'); else avisos.error(res.error);
      if (res.ok) setConfirmarCancelarSus(null);
    } finally {
      setCambiandoPlan(false);
    }
  });

  // Baja a fin de periodo (evaluación del 13-sep): sigue activa hasta la fecha de
  // renovación y no se le vuelve a cobrar. `programar = false` la quita.
  const programarBaja = enExclusiva(async (programar: boolean) => {
    if (!suscripcion || cambiandoPlan) return;
    setCambiandoPlan(true);
    try {
      // Con preaviso se confirma la fecha que se enseñó: si la base ya calcula otra, no se fija nada.
      const res = await programarBajaSuscripcion(suscripcion.id, programar, vistaPreaviso?.aplica ? vistaPreaviso.fechaEfectiva ?? undefined : undefined);
      if (!res.ok) { avisos.error(res.error); return; }
      if (programar && vistaPreaviso?.aplica) { avisos.ok(resumenBajaConfirmada(vistaPreaviso)); setConfirmarCancelarSus(null); return; }
      avisos.ok(programar
        ? `Se dará de baja el ${suscripcion.fechaFin ? fecha(suscripcion.fechaFin) : 'final del periodo'}`
        : 'Baja programada quitada: seguirá renovando');
      setConfirmarCancelarSus(null);
    } finally {
      setCambiandoPlan(false);
    }
  });

  const guardarFechaRenovacion = enExclusiva(async () => {
    if (!suscripcion || !fechaRenovacion || fechaRenovacion.enCurso) return;
    setFechaRenovacion({ ...fechaRenovacion, enCurso: true, error: null });
    const res = await cambiarFechaRenovacion(suscripcion.id, fechaRenovacion.valor);
    if (!res.ok) { setFechaRenovacion(f => (f ? { ...f, enCurso: false, error: res.error } : f)); return; }
    setFechaRenovacion(null);
    avisos.ok(`La cuota se renueva el ${fecha(masDias(fechaRenovacion.valor, 1))}.`);
  });

  // Reactiva ESTA misma suscripción (mismo id, con su histórico): distinto de «Asignar
  // plan», que crea una fila nueva desde cero. Lo que cueste lo decide el servidor: primero
  // se consulta y se enseña; solo al confirmar se reactiva con ese importe.
  const reactivar = enExclusiva(async () => {
    if (!suscripcion || reactivando) return;
    setReactivando(true);
    try {
      const r = await consultarReactivacion(suscripcion.id);
      if (r.ok) setReactivacion({ susId: suscripcion.id, importe: r.importe, caso: r.caso, frase: r.frase });
      else avisos.error(r.error);
    } finally {
      setReactivando(false);
    }
  });
  const confirmarReactivacion = enExclusiva(async () => {
    if (!reactivacion) return;
    setReactivando(true);
    try {
      const res = await reactivarSuscripcion(reactivacion.susId, { importe: reactivacion.importe, caso: reactivacion.caso });
      setReactivacion(null);
      if (res.ok) avisos.ok('Suscripción reactivada'); else avisos.error(res.error);
    } finally {
      setReactivando(false);
    }
  });

  const reanudar = enExclusiva(async () => {
    if (!suscripcion) return;
    setReanudando(true);
    try {
      const res = await reanudarSuscripcion(suscripcion.id);
      if (!res.ok) avisos.error(res.error);
      else avisos.ok('Plan reanudado');
    } finally {
      setReanudando(false);
    }
  });

  const estado = suscripcion?.estado;
  const congelacionApagada = studio?.congelacionPermitida === false;
  const puede: PuedeMembresia = {
    asignar: puedeCobrar,
    // Antes era `verFinanzas` (ver sin cobrar). Cambiar es cobrar: sin permiso de dinero el
    // servidor lo rechaza, así que el botón tampoco se enseña.
    cambiar: puedeCobrar && !!suscripcion,
    pausar: puedeCobrar && estado === 'ACTIVA' && !!pausas.datos && !pausas.abierta,
    pausarApagado: congelacionApagada,
    pausarAyuda: congelacionApagada
      ? 'Tu estudio tiene apagada la congelación de cuotas y bonos (Configuración → Cobros y facturas).'
      : studio?.congelacionMaxDias ? `Cada congelación alarga su plan como máximo ${studio.congelacionMaxDias} días.` : undefined,
    // Solo un plan congelado suelto: el de una pausa de membresía se reanuda terminando la pausa.
    reanudar: puedeCobrar && estado === 'PAUSADA' && pausas.abierta?.estado !== 'ACTIVA',
    reactivar: puedeCobrar && estado === 'CANCELADA',
    darDeBaja: puedeCobrar && !!suscripcion && estado !== 'CANCELADA' && estado !== 'EXPIRADA',
    deshacerBaja: puedeCobrar && !!suscripcion?.bajaAlVencer && estado === 'ACTIVA' && !suscripcion.esCortesia,
    cambiarFecha: puedeCobrar && !!plan && estado === 'ACTIVA' && !suscripcion?.bajaAlVencer && !!suscripcion?.fechaFin
      && puedeCambiarFechaRenovacion({ estado: suscripcion.estado, fechaFin: suscripcion.fechaFin, stripeSubscriptionId: suscripcion.stripeSubscriptionId ?? null }, plan.tipo).ok,
  };

  const planesALaVenta = planesTarifa.filter((p) => asignableEnPanel(p, studio));

  // Las dos formas simuladas de cambiar sin empezar un ciclo nuevo (ver `simularCambiosA`).
  const simDif = cambioDiferencia?.conDiferencia ?? null;
  const simRenovar = cambioDiferencia?.alRenovar ?? null;
  const textoProximoCargo = (sim: Simulacion, verbo: string) => (sim.proximo_cargo?.fecha && sim.proximo_cargo.importe !== null
    ? `: el ${fechaLarga(sim.proximo_cargo.fecha)} ${verbo} (${formatEuro(sim.proximo_cargo.importe)}).`
    : '.');

  // La cabecera de «Cancelar la suscripción», con la misma fecha y el mismo cobro que las frases del preaviso (I-039).
  const alFinal = cabeceraBajaAlFinal({
    conPreaviso: !!plan?.bajaPreavisoDias, vista: vistaPreaviso, fechaFin: suscripcion?.fechaFin ?? null, fecha,
    cobros: textoCobrosAlCancelar(studio?.recibosAlCancelarCuota ?? 'MANTENER_CON_REINTENTOS', pendientesCuota, 'al-final'),
  });

  const dialogos = (
    <>
      {/* Reactivar: el caso y el importe los ha dicho el servidor; se confirman a la vista. */}
      <ConfirmDialog
        open={reactivacion !== null}
        onOpenChange={o => { if (!o && !reactivando) setReactivacion(null); }}
        titulo="¿Reactivar la suscripción?"
        descripcion={reactivacion
          ? `${reactivacion.frase} ${reactivacion.importe > 0 ? `Importe: ${formatEuro(reactivacion.importe)}.` : 'Importe: 0 €, sin recibo nuevo.'}`
          : undefined}
        textoConfirmar={reactivando ? 'Reactivando…' : reactivacion && reactivacion.importe > 0 ? `Reactivar · ${formatEuro(reactivacion.importe)}` : 'Reactivar'}
        onConfirm={() => void confirmarReactivacion()}
      />
      {/* Tras asignar una cuota: ¿viene siempre a la misma clase? */}
      <Dialog open={ofrecerPlazaFija !== null} onOpenChange={open => { if (!open) setOfrecerPlazaFija(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-foreground">¿Le das una clase fija?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground mt-1">
            «{planOfrecido}» ya está asignado. Si {nombre} viene cada semana a las mismas clases, elígelas
            (una o varias): se le reservan solas, sin apuntarla a mano.
          </p>
          <div className="flex flex-col gap-2 pt-2">
            <button
              onClick={() => { setOfrecerPlazaFija(null); setDialogoPlazaFija(true); }}
              className="w-full rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-brand-foreground"
            >
              Elegir sus clases
            </button>
            <button
              onClick={() => setOfrecerPlazaFija(null)}
              className="w-full rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground hover:text-foreground"
            >
              Ahora no
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {dialogoPlazaFija && (
        <DialogoPlazaFija
          socioId={socioId}
          onClose={() => setDialogoPlazaFija(false)}
          onGuardada={(guardadas, movida) => {
            setDialogoPlazaFija(false);
            avisos.ok(textoClasesFijasGuardadas(guardadas, movida));
          }}
        />
      )}

      {editandoPausa && (
        <DialogoPausa
          socioId={socioId}
          nombre={nombre}
          pausas={pausas}
          maxDias={studio?.congelacionMaxDias ?? null}
          onCerrar={() => setEditandoPausa(false)}
          onCambio={() => refrescarTrasPausa(socioId)}
          onAviso={avisos.ok}
        />
      )}

      {/* Asignar o cambiar el plan */}
      <Dialog open={showChangePlan && puedeCobrar} onOpenChange={open => { if (!open) { setShowChangePlan(false); setCortesia({ activa: false, motivo: '' }); } }}>
        <DialogContent className="max-w-sm" data-testid="dialogo-asignar-plan">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-foreground">{plan && suscripcion?.estado !== 'CANCELADA' && suscripcion?.estado !== 'EXPIRADA' ? 'Cambiar plan' : 'Asignar plan'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 mt-3">
            {/* «Sin plan» lleva a la misma confirmación —y al mismo camino real— que
                «Dar de baja»: sin nada que cancelar, este botón no tiene sentido. */}
            {suscripcion && suscripcion.estado !== 'CANCELADA' && suscripcion.estado !== 'EXPIRADA' && (
              <button
                onClick={() => { setShowChangePlan(false); abrirBaja(); }}
                disabled={cambiandoPlan}
                className="w-full flex items-center justify-between px-4 py-3 rounded-xl border text-sm font-semibold text-left transition-colors hover:bg-muted disabled:opacity-40"
                style={{ borderColor: 'var(--border)', color: 'var(--muted-foreground)' }}
              >
                <span>Sin plan</span>
              </button>
            )}
            {/* Sin tarifas que asignar se dice por qué está vacío y dónde se arregla
                (el asistente deja las tarifas en borrador, inactivas y a 0 €). */}
            {planesALaVenta.length === 0 && (
              <div className="rounded-xl border border-dashed border-border px-4 py-3 text-sm">
                <p className="font-semibold text-foreground">{avisoSinAsignables(planesTarifa, studio).titulo}</p>
                <p className="mt-1 text-xs text-muted-foreground">{avisoSinAsignables(planesTarifa, studio).detalle}</p>
                <Link href="/productos?tab=planes" className="mt-2 inline-block text-xs font-semibold text-brand-medio hover:underline">
                  Ir al catálogo de Membresías
                </Link>
              </div>
            )}
            {/* De cortesía: se le da sin cobrarlo (ni recibo ni matrícula). Dirección siempre; recepción si el estudio se lo
                concede (Configuración → Mi equipo). El servidor lo comprueba y deja el motivo en la auditoría. */}
            {puedeCortesia && planesALaVenta.length > 0 && (
              <div className="rounded-xl border border-border px-4 py-3">
                <label className="flex items-start gap-2 text-sm font-semibold text-foreground">
                  <input
                    type="checkbox" className="mt-0.5" data-testid="asignar-cortesia" checked={cortesia.activa} disabled={cambiandoPlan}
                    onChange={e => setCortesia(c => ({ ...c, activa: e.target.checked }))}
                  />
                  <span>
                    Dárselo sin cobrar (cortesía)
                    <span className="block text-xs font-normal text-muted-foreground">
                      No se anota ningún cobro. Si es una cuota, regala un periodo y no se renueva sola. No cuenta como su primer plan: la matrícula se cobra con el primero de pago.
                    </span>
                  </span>
                </label>
                {cortesia.activa && (
                  <label className="mt-2 block text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Motivo
                    <input
                      type="text" maxLength={200} data-testid="motivo-cortesia" value={cortesia.motivo} disabled={cambiandoPlan}
                      placeholder="Ej.: compensación por una clase cancelada"
                      onChange={e => setCortesia(c => ({ ...c, motivo: e.target.value }))}
                      className="mt-1.5 w-full rounded-lg border border-border bg-background px-3 py-2 text-base font-medium normal-case tracking-normal text-foreground"
                    />
                  </label>
                )}
              </div>
            )}
            {planesALaVenta.map(p => (
              <button
                key={p.id}
                onClick={() => void elegirPlan(p)}
                disabled={cambiandoPlan || (cortesia.activa && cortesia.motivo.trim().length < 3) || bloqueoDe(p) !== null}
                // Bloqueada se lee entera (dice por qué); el resto, atenuado mientras no se puede.
                className={`w-full flex items-center justify-between px-4 py-3 rounded-xl border text-sm font-semibold text-left transition-colors ${bloqueoDe(p) ? 'cursor-not-allowed' : 'hover:bg-brand/10 disabled:opacity-40'}`}
                style={{
                  borderColor: suscripcion?.planId === p.id ? 'color-mix(in srgb, var(--info) 12%, var(--card))' : 'var(--border)',
                  backgroundColor: suscripcion?.planId === p.id ? 'color-mix(in srgb, var(--brand) 10%, var(--card))' : 'var(--card)',
                }}
              >
                <div>
                  <p className="font-bold text-foreground">{p.nombre}{!p.activo && <span className="ml-1.5 text-xs font-medium text-muted-foreground">· no está a la venta</span>}</p>
                  <p className="text-xs font-medium text-muted-foreground">
                    {p.precio} € {p.tipo === 'MENSUAL' ? `/ ${nombrePeriodo(p)}` : p.sesiones ? `· ${p.sesiones} sesiones` : ''}
                  </p>
                  {/* Se cobra al asignar el plan si es el primero que contrata aquí: se dice ANTES de pulsar. */}
                  {(p.matricula ?? 0) > 0 && (
                    <p className="text-xs font-medium text-muted-foreground">
                      + {p.matricula} € de matrícula si es su primer plan
                    </p>
                  )}
                  {planCuotaActiva && p.id !== planCuotaActiva.id && (
                    <p className="text-xs font-medium text-muted-foreground" data-testid="efecto-en-cuota">
                      {!suscripcionesQueDaDeBajaElAlta({ socioId, tipoPlanNuevo: p.tipo, suscripciones, planes: planesTarifa }).some(s => s.id === cuotaActiva?.id)
                        ? `Se suma a su cuota «${planCuotaActiva.nombre}»: no la cambia ni cambia su próximo cobro`
                        : `${bloqueoDe(p) ? 'Sustituiría' : 'Sustituye'} a su cuota «${planCuotaActiva.nombre}»`}
                    </p>
                  )}
                  {planCuotaActiva && p.id === planCuotaActiva.id && !bloqueoDe(p) && (
                    <p className="text-xs font-medium text-muted-foreground" data-testid="efecto-en-cuota">Es su cuota actual: asignarla otra vez empieza y cobra un periodo nuevo</p>
                  )}
                  {bloqueoDe(p) && (
                    <p className="text-xs font-semibold" style={{ color: 'var(--warning)' }} data-testid="bloqueo-plan">{bloqueoDe(p)}</p>
                  )}
                  {/* Cobro proporcional al alta: paga hoy SOLO los días que quedan del mes. Solo un
                      alta de cuota: si sustituye a una cuota activa es un cambio. */}
                  {(() => {
                    if (studio?.cobroProporcionalAltaActivo !== true) return null;
                    if (suscripcion?.estado === 'ACTIVA' && plan?.tipo === 'MENSUAL') return null;
                    const pr = prorrateoDeAlta(p, hoyEnEstudio(), studio?.cobroProporcionalDiasMinimos);
                    if (!pr || pr.mesCompleto) return null;
                    return <p className="text-xs font-medium text-muted-foreground">{pr.frase}</p>;
                  })()}
                </div>
                {suscripcion?.planId === p.id && (
                  <span className="text-xs font-bold px-2 py-0.5 rounded-full" style={{ backgroundColor: 'color-mix(in srgb, var(--brand) 12%, var(--card))', color: 'var(--brand)' }}>Actual</span>
                )}
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* Primer plan de pago con matrícula: el importe se ve ANTES de confirmar. Eximirla es expreso, con permiso
          (`puedeDarCortesia`), motivo y auditoría en el servidor; después se asigna sin ese recibo. */}
      <Dialog open={confirmMatricula !== null && puedeCobrar} onOpenChange={open => { if (!open && !cambiandoPlan) setConfirmMatricula(null); }}>
        <DialogContent className="max-w-sm" data-testid="dialogo-matricula">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-foreground">Es su primer plan: lleva matrícula</DialogTitle>
          </DialogHeader>
          {confirmMatricula && (
            <div className="mt-2 space-y-3">
              <p className="text-sm text-muted-foreground">
                Al asignar <strong className="font-semibold text-foreground">{confirmMatricula.plan.nombre}</strong> se le cobra
                {' '}<strong className="font-semibold text-foreground">{formatEuro(confirmMatricula.plan.matricula ?? 0)} de matrícula</strong>, una sola vez,
                además del plan.
              </p>
              {confirmMatricula.promo && (
                <p className="text-xs text-muted-foreground">
                  Este plan tiene la matrícula gratis de promoción: si aún queda plaza al confirmar, no se le cobra.
                </p>
              )}
              {puedeCortesia && (
                <div className="rounded-xl border border-border px-4 py-3">
                  <label className="flex items-start gap-2 text-sm font-semibold text-foreground">
                    <input
                      type="checkbox" className="mt-0.5" data-testid="eximir-matricula" checked={confirmMatricula.eximir} disabled={cambiandoPlan}
                      onChange={e => setConfirmMatricula(c => (c ? { ...c, eximir: e.target.checked, error: null } : c))}
                    />
                    <span>
                      Eximir la matrícula
                      <span className="block text-xs font-normal text-muted-foreground">Queda apuntado quién la perdonó y por qué.</span>
                    </span>
                  </label>
                  {confirmMatricula.eximir && (
                    <label className="mt-2 block text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Motivo
                      <input
                        type="text" maxLength={200} data-testid="motivo-exencion" value={confirmMatricula.motivo} disabled={cambiandoPlan}
                        placeholder="Ej.: vuelve tras una lesión"
                        onChange={e => setConfirmMatricula(c => (c ? { ...c, motivo: e.target.value, error: null } : c))}
                        className="mt-1.5 w-full rounded-lg border border-border bg-background px-3 py-2 text-base font-medium normal-case tracking-normal text-foreground"
                      />
                    </label>
                  )}
                </div>
              )}
              {confirmMatricula.error && <p role="alert" className="text-xs font-medium text-destructive">{confirmMatricula.error}</p>}
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button" disabled={cambiandoPlan} onClick={() => setConfirmMatricula(null)}
                  className="rounded-xl border border-border px-4 py-2 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-40"
                >
                  Volver
                </button>
                <button
                  type="button" data-testid="confirmar-matricula"
                  className="rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-brand-foreground disabled:opacity-40"
                  disabled={cambiandoPlan || (confirmMatricula.eximir && confirmMatricula.motivo.trim().length < 3)}
                  onClick={() => void confirmarMatricula()}
                >
                  {confirmMatricula.eximir ? 'Asignar sin matrícula' : `Asignar con matrícula de ${formatEuro(confirmMatricula.plan.matricula ?? 0)}`}
                </button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Cambiar la fecha de renovación (lib/cobros/fecha-renovacion-reglas.ts). `fecha_fin` es el último día cubierto: la
          renovación es el día siguiente, y eso se dice con las dos fechas a la vista. */}
      <Dialog open={fechaRenovacion !== null && puedeCobrar} onOpenChange={open => { if (!open && !fechaRenovacion?.enCurso) setFechaRenovacion(null); }}>
        <DialogContent className="max-w-sm" data-testid="dialogo-fecha-renovacion">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-foreground">Cambiar la fecha de renovación</DialogTitle>
          </DialogHeader>
          {fechaRenovacion && suscripcion && (
            <form className="mt-2 space-y-3" noValidate onSubmit={e => { e.preventDefault(); void guardarFechaRenovacion(); }}>
              <p className="text-sm text-muted-foreground">
                Hoy su cuota está cubierta hasta el {suscripcion.fechaFin ? fecha(suscripcion.fechaFin) : '—'} y se renueva al día siguiente.
                Elige el <strong className="font-semibold text-foreground">último día cubierto</strong>: para que se renueve el día 1, elige el último día del mes anterior.
              </p>
              <div className="flex flex-wrap gap-2">
                {atajosDeRenovacion(hoyEnEstudio()).map(a => (
                  <button
                    key={a.fecha} type="button" disabled={fechaRenovacion.enCurso}
                    onClick={() => setFechaRenovacion(f => (f ? { ...f, valor: a.fecha, error: null } : f))}
                    className="rounded-full border border-border px-3 py-1 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
                  >
                    {a.etiqueta} · {fecha(a.fecha)}
                  </button>
                ))}
              </div>
              <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Último día cubierto
                <input
                  type="date" data-testid="fecha-renovacion-nueva" min={hoyEnEstudio()} value={fechaRenovacion.valor} disabled={fechaRenovacion.enCurso}
                  onChange={e => setFechaRenovacion(f => (f ? { ...f, valor: e.target.value, error: null } : f))}
                  className="mt-1.5 w-full rounded-lg border border-border bg-background px-3 py-2 text-base font-semibold normal-case tracking-normal text-foreground"
                />
              </label>
              {fechaRenovacion.valor && (
                <p className="text-sm text-foreground">Se le generará el cobro el <strong className="font-semibold">{fecha(masDias(fechaRenovacion.valor, 1))}</strong>.</p>
              )}
              {fechaRenovacion.error && <p role="alert" data-testid="error-fecha-renovacion" className="text-[13px] text-destructive">{fechaRenovacion.error}</p>}
              <div className="flex gap-3">
                <button type="button" onClick={() => setFechaRenovacion(null)} disabled={fechaRenovacion.enCurso} className="flex-1 rounded-xl border border-border py-2.5 text-sm font-bold text-muted-foreground hover:bg-background disabled:opacity-50">Cancelar</button>
                <button type="submit" data-testid="guardar-fecha-renovacion" disabled={fechaRenovacion.enCurso || !fechaRenovacion.valor} className="flex-1 rounded-xl bg-brand py-2.5 text-sm font-bold text-brand-foreground hover:brightness-95 disabled:opacity-50">
                  {fechaRenovacion.enCurso ? 'Guardando…' : 'Guardar fecha'}
                </button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Cambio de cuota a mitad de ciclo: cobrar la diferencia proporcional, mantener la renovación o ciclo nuevo.
          El importe es solo la vista previa: el servidor lo recalcula y, si ha cambiado, pide confirmar el nuevo. */}
      <Dialog open={cambioDiferencia !== null && puedeCobrar} onOpenChange={open => { if (!open && !cambiandoPlan) setCambioDiferencia(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-foreground">Cambiar a «{cambioDiferencia?.nombrePlan}»</DialogTitle>
          </DialogHeader>
          {cambioDiferencia && planCuotaActiva && (
            <div className="space-y-3 mt-2">
              <p className="text-sm text-muted-foreground">
                Ahora tiene «{planCuotaActiva.nombre}» ({formatEuro(planCuotaActiva.precio)}) y su ciclo acaba el {cuotaActiva?.fechaFin ? fechaLarga(cuotaActiva.fechaFin) : '—'}.
                El plan nuevo cuesta {formatEuro(cambioDiferencia.precioNuevo)}.
              </p>
              {simDif && (
                <button
                  data-testid="cambiar-con-diferencia"
                  onClick={() => void cambiarPlan(cambioDiferencia.planId, cambioDiferencia.nombrePlan, { cobrarDiferencia: { importe: simDif.confirmar.importeConfirmado as number } })}
                  disabled={cambiandoPlan}
                  className="w-full rounded-xl bg-brand px-4 py-3 text-left text-sm font-semibold text-brand-foreground disabled:opacity-40"
                >
                  Cambiar y cobrar {formatEuro(simDif.importe_ahora?.total ?? 0)} de diferencia
                  <span className="mt-1 block text-xs font-normal opacity-90">
                    {typeof simDif.importe_ahora?.desglose[0]?.datos?.texto === 'string' ? `${simDif.importe_ahora.desglose[0].datos.texto} = ${formatEuro(simDif.importe_ahora.total)}. ` : ''}
                    Mantiene la misma fecha de renovación{textoProximoCargo(simDif, 'se cobra el plan nuevo entero')}
                  </span>
                </button>
              )}
              {simRenovar && (
                <button
                  data-testid="cambiar-al-renovar"
                  onClick={() => void cambiarPlan(cambioDiferencia.planId, cambioDiferencia.nombrePlan, { alRenovar: {
                    fechaRenovacionEsperada: simRenovar.confirmar.fechaRenovacionEsperada as string,
                    ...(typeof simRenovar.confirmar.precioNuevoEsperado === 'number' ? { precioNuevoEsperado: simRenovar.confirmar.precioNuevoEsperado } : {}),
                  } })}
                  disabled={cambiandoPlan}
                  className={!simDif
                    ? 'w-full rounded-xl bg-brand px-4 py-3 text-left text-sm font-semibold text-brand-foreground disabled:opacity-40'
                    : 'w-full rounded-xl border border-border px-4 py-3 text-left text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-40'}
                >
                  Cambiar y cobrar el precio nuevo al renovar
                  <span className={!simDif ? 'mt-1 block text-xs font-normal opacity-90' : 'mt-1 block text-xs font-normal text-muted-foreground'}>
                    Hoy no se cobra ni se devuelve nada: su periodo pagado sigue hasta el {simRenovar.ancla ? fechaLarga(simRenovar.ancla) : '—'} con el plan nuevo{textoProximoCargo(simRenovar, 'se cobra')}
                  </span>
                </button>
              )}
              <button
                onClick={() => void cambiarPlan(cambioDiferencia.planId, cambioDiferencia.nombrePlan)}
                disabled={cambiandoPlan}
                className="w-full rounded-xl border border-border px-4 py-3 text-left text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-40"
              >
                Empezar un ciclo nuevo hoy
                <span className="mt-1 block text-xs font-normal text-muted-foreground">
                  Se da de baja su cuota actual, empieza una nueva hoy y se anota el precio entero del plan nuevo ({formatEuro(cambioDiferencia.precioNuevo)}).
                </span>
              </button>
              <p className="text-xs text-muted-foreground">
                {simDif ? 'La diferencia queda pendiente en Pagos y se cobra desde ahí (tarjeta guardada, efectivo…). ' : ''}
                Ninguna opción devuelve dinero: si hace falta, se hace desde Pagos. Sus reservas ya hechas no se revisan contra el plan nuevo.
              </p>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Aviso anti-duplicado: el plan que se va a dar de alta ya está cobrado en el TPV sin cliente. Ver `cambiarPlan`. */}
      <Dialog
        open={ventaPorAsignar !== null && puedeCobrar}
        onOpenChange={open => { if (!open && !asignandoVenta && !cambiandoPlan) setVentaPorAsignar(null); }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-foreground">Este plan ya está cobrado en el TPV</DialogTitle>
          </DialogHeader>
          {ventaPorAsignar && (
            <div className="space-y-3 mt-2">
              <p className="text-sm text-muted-foreground">
                «{ventaPorAsignar.nombrePlan}» se cobró en el mostrador sin cliente y está por asignar.
                Si es de {nombre}, asígnale esa venta: se le entrega el plan sin cobrarlo otra vez.
              </p>
              <ul className="space-y-2">
                {ventaPorAsignar.ventas.map(v => (
                  <li key={v.id} className="rounded-xl border border-border px-3 py-2.5">
                    <p className="text-sm font-semibold text-foreground">Venta nº {v.numero} · {formatEuro(v.total)}</p>
                    <p className="text-xs text-muted-foreground">
                      {new Date(v.realizadaEn).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' })}
                    </p>
                    {puedeCobrar && (
                      <button
                        onClick={() => void asignarVentaDelTPV(v)}
                        disabled={asignandoVenta || cambiandoPlan}
                        className="mt-2 w-full rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-brand-foreground disabled:opacity-40"
                      >
                        {asignandoVenta ? 'Asignando…' : `Asignar la venta nº ${v.numero} a ${nombre}`}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              {!puedeCobrar && (
                <p className="text-xs text-muted-foreground">Asignarla puede hacerlo quien lleve la caja, desde Caja → Ventas.</p>
              )}
              <div className="flex flex-col gap-2 pt-1">
                <button
                  onClick={() => void cambiarPlan(ventaPorAsignar.planId, ventaPorAsignar.nombrePlan, { aunqueEsteCobradoEnTPV: true, cobrarDiferencia: ventaPorAsignar.cobrarDiferencia, sinMatricula: ventaPorAsignar.sinMatricula })}
                  disabled={cambiandoPlan || asignandoVenta}
                  className="w-full rounded-lg border border-border px-3 py-2 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-40"
                >
                  Dar de alta igualmente (se cobra otra vez)
                </button>
                <button
                  onClick={() => setVentaPorAsignar(null)}
                  disabled={cambiandoPlan || asignandoVenta}
                  className="w-full rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground hover:text-foreground disabled:opacity-40"
                >
                  Volver
                </button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Dar de baja. Un bono con sesiones sin gastar TIRA algo ya pagado: se dice cuántas
          quedan antes de pulsar. Con una cuota mensual no hay saldo que perder. */}
      <Dialog open={!!confirmarCancelarSus && !!suscripcion} onOpenChange={open => !open && setConfirmarCancelarSus(null)}>
        <DialogContent className="max-w-sm" data-testid="dialogo-baja-membresia">
          <div className="flex flex-col items-center text-center gap-4 py-2">
            <div className="w-14 h-14 rounded-xl flex items-center justify-center bg-destructive/10">
              <XCircle size={24} className="text-destructive" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-foreground mb-1">Cancelar la suscripción</h3>
              {suscripcion && confirmarCancelarSus === 'elegir' ? (
                // Una cuota con fecha de renovación: lo normal es dejarla terminar el periodo pagado (evaluación del 13-sep).
                <p className="text-sm text-muted-foreground">
                  Lo habitual es darla de baja <strong className="text-foreground">al final del periodo</strong>: {nombre} sigue
                  reservando hasta {alFinal.hasta ? `el ${alFinal.hasta}` : alFinal.calculada ? 'el final del periodo' : 'que la baja sea efectiva'}.{' '}
                  {alFinal.cobros}{alFinal.cobros ? ' ' : ''}
                  Si la cancelas ahora, deja de poder reservar desde hoy
                  {pendientesCuota.length > 0
                    ? `: ${textoCobrosAlCancelar(studio?.recibosAlCancelarCuota ?? 'MANTENER_CON_REINTENTOS', pendientesCuota, 'ahora').replace('No se generarán cobros nuevos de esta cuota. ', '')}`
                    : '.'}
                  {tienePlazaFija && (
                    <> {textoPlazaFijaSinCuota(studio?.plazaFijaSinCuota ?? 'MANTENER', 'elegir', alFinal.hasta, claseFijaTerminaConLaCuota)}</>
                  )}
                </p>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {plan?.nombre ? `«${plan.nombre}» dejará` : 'La suscripción dejará'} de estar activa: {nombre} no podrá reservar con ella.{' '}
                  {textoCobrosAlCancelar(studio?.recibosAlCancelarCuota ?? 'MANTENER_CON_REINTENTOS', pendientesCuota, 'ahora')}
                  {(suscripcion?.sesionesRestantes ?? 0) > 0 && (
                    <> Le quedan <strong className="text-destructive">{suscripcion!.sesionesRestantes} {suscripcion!.sesionesRestantes === 1 ? 'sesión' : 'sesiones'} sin usar</strong> que ya ha pagado, y las pierde.</>
                  )}
                  {tienePlazaFija && (
                    <> {claseFijaTerminaConLaCuota && suscripcion?.bajaAlVencer && suscripcion.fechaFin
                      // Con la baja ya programada, cancelar no la guarda: termina en la fecha de la baja.
                      ? textoPlazaFijaSinCuota(studio?.plazaFijaSinCuota ?? 'MANTENER', 'al-final', fecha(suscripcion.fechaFin), true)
                      : textoPlazaFijaSinCuota(studio?.plazaFijaSinCuota ?? 'MANTENER', 'ahora')}</>
                  )}
                  {' '}Puedes volver a activarla después con «Reactivar».
                </p>
              )}
              {suscripcion && confirmarCancelarSus === 'elegir' && !alFinal.calculada ? (
                <p className="mt-3 text-left text-sm text-muted-foreground" role="status">
                  {falloPreaviso ? `${falloPreaviso.replace(/\.+$/, '')}. Cierra y vuelve a intentarlo.` : 'Calculando la fecha de la baja y los cobros…'}
                </p>
              ) : null}
              {suscripcion && confirmarCancelarSus === 'elegir' && vistaPreaviso?.aplica ? (
                <ul className="mt-3 space-y-1 text-left text-sm text-foreground" aria-label="Baja con preaviso">
                  {frasesBajaPreaviso(vistaPreaviso).map(t => <li key={t}>{t}</li>)}
                </ul>
              ) : null}
              {claveTras && trasLeido === undefined && <p className="mt-3 text-left text-sm text-muted-foreground" role="status">Mirando sus reservas posteriores…</p>}
              {claveTras && trasLeido === null && <p className="mt-3 text-left text-sm text-destructive" role="status">No se han podido leer sus reservas. Cierra y vuelve a intentarlo.</p>}
              {claveTras && trasLeido?.length === 0 && <p className="mt-3 text-left text-sm text-muted-foreground">No tiene reservas después de esa fecha.</p>}
              {claveTras && !!trasLeido?.length && (
                <div className="mt-3 text-left text-sm text-foreground">
                  <p>Reservas después de esa fecha: <strong>{trasLeido.length}</strong>. Las sueltas que no cubra otra cuota o un bono se cancelan sin penalización{trasLeido.some(r => r.claseFija) ? '; las de clase fija, como se indica arriba' : ''}.</p>
                  <ul className="mt-1 max-h-32 overflow-y-auto text-muted-foreground" aria-label="Reservas posteriores">
                    {trasLeido.map((r, i) => <li key={i}>{fechaCortaEstudio(r.inicio)} · {horaEstudio(r.inicio)}{r.claseFija ? ' · clase fija' : ''}</li>)}
                  </ul>
                </div>
              )}
            </div>
            {suscripcion && confirmarCancelarSus === 'elegir' ? (
              <div className="flex flex-col gap-2 w-full">
                <button onClick={() => void programarBaja(true)} disabled={cambiandoPlan || !alFinal.calculada || !trasLeido} className="w-full py-2.5 rounded-xl text-sm font-bold text-primary-foreground bg-primary hover:brightness-95 disabled:opacity-50 transition-colors">
                  {cambiandoPlan ? 'Guardando…' : !alFinal.calculada ? 'Dar de baja al final del periodo' : `Dar de baja el ${alFinal.hasta ?? 'final del periodo'}`}
                </button>
                <button onClick={() => void cancelarAhora()} disabled={cambiandoPlan} className="w-full py-2.5 rounded-xl text-sm font-bold text-destructive border border-destructive/30 hover:bg-destructive/10 disabled:opacity-50 transition-colors">
                  Cancelar ahora
                </button>
                <button onClick={() => setConfirmarCancelarSus(null)} className="w-full py-2 rounded-xl text-sm font-bold text-muted-foreground hover:bg-muted">
                  Volver
                </button>
              </div>
            ) : (
              <div className="flex gap-3 w-full">
                <button onClick={() => setConfirmarCancelarSus(null)} className="flex-1 py-2.5 rounded-xl text-sm font-bold border border-border text-muted-foreground hover:bg-muted">
                  Volver
                </button>
                <button onClick={() => void cancelarAhora()} disabled={cambiandoPlan} className="flex-1 py-2.5 rounded-xl text-sm font-bold text-destructive-foreground bg-destructive hover:brightness-95 disabled:opacity-50 transition-colors">
                  {cambiandoPlan ? 'Cancelando…' : 'Cancelar suscripción'}
                </button>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );

  return {
    suscripcion,
    plan,
    puede,
    abrirAsignar: () => setShowChangePlan(true),
    abrirBaja,
    abrirPausa,
    abrirFechaRenovacion: () => {
      if (suscripcion?.fechaFin) setFechaRenovacion({ valor: suscripcion.fechaFin.slice(0, 10), error: null, enCurso: false });
    },
    reanudar,
    reactivar,
    quitarBajaProgramada: () => programarBaja(false),
    ocupado: cambiandoPlan || reactivando || asignandoVenta || reanudando,
    reactivando,
    pausas,
    dialogos,
  };
}
