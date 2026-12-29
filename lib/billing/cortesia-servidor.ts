// ASIGNAR UN PLAN desde el panel, del lado del SERVIDOR y TODO O NADA
// (`asignar_plan_completo`, migr 20261220180000): la suscripción, el recibo de la
// cuota, la matrícula, la baja del plan anterior y la auditoría del alta, en una
// sola transacción. Antes eran escrituras sueltas desde el navegador y un fallo a
// medias dejaba dinero sin rastro.
//
// Tres modos:
//  · NORMAL: alta de pago; la matrícula la decide la base (primer plan de pago).
//  · CORTESIA (decisión del fundador, 19-dic-2026): sin cobro; dirección siempre,
//    recepción solo con `recepcion_da_cortesias`; motivo obligatorio; no cuenta
//    como primer plan (la matrícula llega con el primer plan de pago).
//  · EXIMIR: alta de pago con la matrícula perdonada expresamente; mismo permiso y
//    motivo; solo si de verdad tocaba matrícula.
//
// Las dependencias se inyectan: las rutas pasan las de Supabase y los tests unos
// dobles, para comprobar CADA ROL ejecutando esta lógica de verdad.
//
// Sin alias `@/` en imports de valor: se prueba con `node --test`.

import { puedeDarCortesia, puedeMoverDinero } from '../permisos-reglas.ts';
import { cicloInicialDe } from '../bono-logic.ts';
import { cicloYCobroDeAlta, normalizarDiasMinimos, PREFIJO_RECIBO_PRORRATEO } from './prorrateo.ts';
import { validarMotivoCortesia } from './cortesia.ts';
import { AVISO_SOLO_ONLINE } from './inicio-servicio.ts';
import type { EntradaServidor } from '../auditoria/entrada-servidor.ts';
import type { Rol, TipoPlan } from '../types';

export interface SesionCortesia { userId: string; studioId: string; rol: string }

export interface PlanCortesia {
  id: string;
  nombre: string;
  tipo: TipoPlan;
  activo: boolean;
  /** Sin estar a la venta, el equipo puede asignarla desde el panel. */
  ventaInterna?: boolean;
  archivado?: boolean;
  precio: number;
  sesiones: number | null;
  validezDias: number | null;
  periodicidadMeses: number | null;
  matricula: number | null;
}

export interface FilaSuscripcionNueva {
  id: string;
  studio_id: string;
  socio_id: string;
  plan_id: string;
  estado: 'ACTIVA';
  fecha_inicio: string;
  fecha_fin: string | null;
  sesiones_restantes: number | null;
  es_cortesia: boolean;
  baja_al_vencer: boolean;
}
/** La fila de una cortesía (`es_cortesia: true`). */
export type FilaCortesia = FilaSuscripcionNueva;

export interface FilaReciboCuota {
  id: string;
  studio_id: string;
  socio_id: string;
  suscripcion_id: string;
  concepto: string;
  importe: number;
  estado: 'PENDIENTE';
  fecha_vencimiento: string;
  fecha_cobro: null;
  fecha_devolucion: null;
  intentos_reintento: 0;
}

export type ModoMatricula = 'COBRAR_SI_TOCA' | 'EXIMIR' | 'NO';

export interface PeticionTx {
  studioId: string;
  socioId: string;
  suscripcion: FilaSuscripcionNueva;
  reciboCuota: FilaReciboCuota | null;
  matricula: ModoMatricula;
  matriculaReciboId: string;
  cancelar: string[];
  auditoria: EntradaServidor;
}

export type ResultadoTx =
  | { ok: true; importeMatricula: number; reciboMatriculaId: string | null }
  | { ok: false; codigo: 'DUPLICADO' | 'CUPO_ALTAS_LLENO' | 'NADA_QUE_EXIMIR' | 'SALDO_EN_PLAN_ANTERIOR' | 'PLAN_ANTERIOR_CAMBIADO' | 'CUOTA_SIN_EMPEZAR' | 'PERIODO_CAMBIADO' | 'CUOTA_EN_CAJA' | 'CUOTA_EN_CURSO' | 'CUOTA_STRIPE' | 'CUOTA_PAUSADA' | 'PLAN_NO_VALIDO' | 'SOCIA_NO_ENCONTRADA' | 'ERROR'; mensaje: string };

export interface SuscripcionLeida {
  socio_id: string; plan_id: string; es_cortesia: boolean;
  estado: string; fecha_inicio: string; fecha_fin: string | null; sesiones_restantes: number | null; baja_al_vencer: boolean;
}
export interface ReciboLeido { id: string; suscripcion_id: string | null; concepto: string; importe: number; fecha_vencimiento: string }

export interface DepsCortesia {
  /** `null` si no se ha podido leer (→ 500, nunca «no concedido» por error). */
  ajusteRecepcion(studioId: string): Promise<boolean | null>;
  /** ¿Cobra el estudio la parte proporcional del primer mes, y con qué mínimo de días? `null` si no se ha podido leer. */
  cobroProporcional(studioId: string): Promise<{ activo: boolean; diasMinimos: unknown } | null>;
  /**
   * Lo que cambia el cobro de un alta con prorrateo, leído de la base y no de la
   * pantalla: si lo que se da de baja incluye una cuota mensual (entonces es un
   * cambio y no se prorratea) y el periodo que ya cubre una cuota anterior suya
   * (`periodoDeCuotaAnterior`). `null` si no se ha podido leer.
   */
  contextoProrrateo(studioId: string, socioId: string, planId: string, cancelar: string[], hoy: string): Promise<{
    sustituyeCuotaActiva: boolean;
    periodoAnterior: { fechaFin: string; estado: 'pagado' | 'pendiente' } | null;
  } | null>;
  existeSocia(studioId: string, socioId: string): Promise<boolean | null>;
  leerPlan(studioId: string, planId: string): Promise<PlanCortesia | null | 'ERROR'>;
  /** Todo el alta en UNA transacción (`asignar_plan_completo`). */
  asignarPlanTx(p: PeticionTx): Promise<ResultadoTx>;
  /** Para el reintento: la fila con ese id, si es suya. */
  leerSuscripcion(studioId: string, id: string): Promise<SuscripcionLeida | null>;
  /** Para el reintento: la acción con la que se auditó ese alta (`null` si no consta o no se pudo leer). */
  leerAccionAlta(studioId: string, suscripcionId: string): Promise<string | null>;
  /** Para el reintento: los recibos con esos ids. `null` si la lectura falla. */
  leerRecibos(studioId: string, ids: string[]): Promise<ReciboLeido[] | null>;
  ahoraISO(): string;
  /** El día del estudio para ese instante (siempre el mismo instante que `ahoraISO`). */
  hoy(ahoraISO?: string): string;
}

export interface Respuesta { status: number; body: Record<string, unknown> }

const ID_SUSCRIPCION = /^sus-[A-Za-z0-9_-]{6,60}$/;
// Las que se dan de baja son TODAS sus activas (lo exige la base): ids importados o
// encadenados por cambios de cuota pueden no seguir el formato de las nuevas.
const ID_EXISTENTE = /^[A-Za-z0-9_.:-]{1,200}$/;
const ID_RECIBO = /^rec-[A-Za-z0-9_-]{4,120}$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const texto = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const MAX_BAJAS = 50;

const MENSAJES_TX: Record<string, [number, string]> = {
  CUPO_ALTAS_LLENO: [409, 'Ese plan está completo de momento. En la tarifa verás por qué; elige otro o libera una plaza.'],
  NADA_QUE_EXIMIR: [409, 'A este cliente no le toca pagar matrícula con este plan: asígnalo sin eximirla.'],
  SALDO_EN_PLAN_ANTERIOR: [409, 'Uno de sus planes tiene sesiones pagadas sin gastar y no se puede dar de baja. Recarga la ficha.'],
  PLAN_ANTERIOR_CAMBIADO: [409, 'Sus planes han cambiado mientras tanto. Recarga la ficha e inténtalo otra vez.'],
  PLAN_NO_VALIDO: [409, 'Ese plan ya no está disponible.'],
  CUOTA_EN_CURSO: [409, 'Está comprando una cuota mensual en la web ahora mismo: espera a que termine (o caduque) antes de asignarle otra, para no cobrarle dos.'],
  CUOTA_SIN_EMPEZAR: [409, 'La cuota que ha comprado aún no ha empezado: hasta su fecha de inicio solo se puede cancelar, no cambiar por otra.'],
  CUOTA_EN_CAJA: [409, 'Tiene una cuota mensual vendida en la Caja que aún no se ha entregado: termina o anula esa venta antes de asignarle otra cuota.'],
  PERIODO_CAMBIADO: [409, 'El periodo que ya tenía pagado ha cambiado mientras tanto. Recarga e inténtalo otra vez.'],
  CUOTA_PAUSADA: [409, 'Tiene una cuota mensual pausada: reanúdala o dala de baja antes de asignarle otra cuota.'],
  CUOTA_STRIPE: [409, 'Su cuota mensual se cobra con Stripe: para sustituirla por otra cuota, cancélala antes en Stripe. Un bono o una clase suelta sí se le pueden asignar sin tocarla.'],
  SOCIA_NO_ENCONTRADA: [404, 'Ese cliente no existe en tu estudio'],
};

/** ¿Puede esta sesión dar cortesías / eximir matrícula? Lee el ajuste del estudio en el servidor. */
export async function autorizarCortesia(deps: Pick<DepsCortesia, 'ajusteRecepcion'>, sesion: SesionCortesia): Promise<Respuesta | null> {
  const rol = sesion.rol as Rol;
  // Sin permiso posible por el rol: ni se lee el ajuste.
  if (!puedeDarCortesia(rol, true)) {
    return { status: 403, body: { error: 'Tu rol no puede dar cortesías ni eximir la matrícula', codigo: 'SIN_PERMISO' } };
  }
  if (rol === 'PROPIETARIO') return null;
  const ajuste = await deps.ajusteRecepcion(sesion.studioId);
  if (ajuste === null) return { status: 500, body: { error: 'No se ha podido comprobar tu permiso. Inténtalo otra vez.' } };
  if (!puedeDarCortesia(rol, ajuste)) {
    return { status: 403, body: { error: 'Tu estudio no ha dado a recepción permiso para dar cortesías', codigo: 'SIN_PERMISO' } };
  }
  return null;
}

const centimos = (n: number) => Math.round(n * 100) / 100;
const reciboRespuesta = (r: ReciboLeido) => ({
  id: r.id, suscripcionId: r.suscripcion_id, concepto: r.concepto, importe: Number(r.importe), fechaVencimiento: r.fecha_vencimiento,
});

/**
 * Asigna un plan: valida quién y qué, arma las filas y lo guarda TODO en una
 * transacción. Si algo no cuadra, no se escribe nada.
 */
export async function asignarPlan(deps: DepsCortesia, sesion: SesionCortesia, cuerpo: unknown): Promise<Respuesta> {
  const rol = sesion.rol as Rol;
  if (!puedeMoverDinero(rol)) {
    return { status: 403, body: { error: 'Tu rol no puede asignar planes', codigo: 'SIN_PERMISO' } };
  }
  const c = (cuerpo ?? {}) as Record<string, unknown>;
  const modo = c.modo === 'CORTESIA' || c.modo === 'EXIMIR' ? c.modo : c.modo === 'NORMAL' || c.modo === undefined ? 'NORMAL' : null;
  if (!modo) return { status: 400, body: { error: 'Petición no válida' } };
  if (modo !== 'NORMAL') {
    const negado = await autorizarCortesia(deps, sesion);
    if (negado) return negado;
  }

  const socioId = texto(c.socioId);
  const planId = texto(c.planId);
  const s = (c.suscripcion ?? {}) as Record<string, unknown>;
  const suscripcionId = texto(s.id);
  const matriculaReciboId = texto(c.matriculaReciboId);
  const cancelar = Array.isArray(c.cancelar) ? c.cancelar.map(texto) : null;
  if (!socioId || !planId || !ID_SUSCRIPCION.test(suscripcionId) || !ID_RECIBO.test(matriculaReciboId)
      || !cancelar || cancelar.length > MAX_BAJAS || cancelar.some(id => !ID_EXISTENTE.test(id))
      || new Set(cancelar).size !== cancelar.length || cancelar.includes(suscripcionId)) {
    return { status: 400, body: { error: 'Petición no válida' } };
  }
  let motivo = '';
  if (modo !== 'NORMAL') {
    const v = validarMotivoCortesia(c.motivo);
    if (!v.ok) return { status: 400, body: { error: v.error, codigo: 'MOTIVO_NO_VALIDO' } };
    motivo = v.motivo;
  }

  const studioId = sesion.studioId;
  // Un solo instante para todo el alta: si no, cruzar la medianoche entre lecturas daría un 409 falso.
  const ahora = deps.ahoraISO();
  const hoy = deps.hoy(ahora);
  const [socia, plan] = await Promise.all([deps.existeSocia(studioId, socioId), deps.leerPlan(studioId, planId)]);
  if (socia === null || plan === 'ERROR') return { status: 500, body: { error: 'No se ha podido comprobar el plan. Inténtalo otra vez.' } };
  if (!socia) return { status: 404, body: { error: 'Ese cliente no existe en tu estudio', codigo: 'SOCIA_NO_ENCONTRADA' } };
  if (!plan) return { status: 404, body: { error: 'Ese plan no existe en tu estudio', codigo: 'PLAN_NO_ENCONTRADO' } };
  if (!plan.activo && !(plan.ventaInterna && !plan.archivado)) return { status: 409, body: { error: 'Ese plan está desactivado', codigo: 'PLAN_INACTIVO' } };

  // El ciclo. En una cortesía lo calcula el servidor (y una cuota regalada no se
  // renueva sola: cobraría a quien no ha contratado nada). En un alta de pago lo
  // calcula la pantalla con las reglas del estudio (prorrateo); aquí se exige su forma.
  let fila: FilaSuscripcionNueva;
  let reciboCuota: FilaReciboCuota | null = null;
  // Lo que la base vuelve a comprobar dentro de la transacción (`periodo_cuota_anterior`).
  let comprobacionPeriodo: Record<string, unknown> = {};
  if (modo === 'CORTESIA') {
    const ciclo = cicloInicialDe(
      { tipo: plan.tipo, sesiones: plan.sesiones ?? null, validezDias: plan.validezDias ?? null, periodicidadMeses: plan.periodicidadMeses ?? undefined },
      ahora,
    );
    fila = {
      id: suscripcionId, studio_id: studioId, socio_id: socioId, plan_id: plan.id, estado: 'ACTIVA',
      fecha_inicio: hoy, fecha_fin: ciclo.fechaFin, sesiones_restantes: ciclo.sesionesRestantes,
      es_cortesia: true, baja_al_vencer: plan.tipo === 'MENSUAL',
    };
  } else {
    // El ciclo y el cobro de un alta de pago los calcula AQUÍ el servidor, con las
    // mismas funciones que la pantalla (`cicloYCobroDeAlta`) y los datos de la base:
    // el ajuste del estudio, si es un cambio de cuota y el periodo que ya tenía
    // pagado. Lo que pide la pantalla tiene que coincidir EXACTAMENTE (fechas,
    // sesiones, importe y si hay recibo); si no, no se guarda nada y se recarga. Así
    // nadie da de alta un plan de pago gratis o más barato saltándose la pantalla.
    const ajuste = await deps.cobroProporcional(studioId);
    if (ajuste === null) return { status: 500, body: { error: 'No se ha podido comprobar el plan. Inténtalo otra vez.' } };
    let sustituyeCuotaActiva = false;
    let periodoAnterior: { fechaFin: string; estado: 'pagado' | 'pendiente' } | null = null;
    if (ajuste.activo) {
      const ctx = await deps.contextoProrrateo(studioId, socioId, plan.id, cancelar, hoy);
      if (ctx === null) return { status: 500, body: { error: 'No se ha podido comprobar el plan. Inténtalo otra vez.' } };
      sustituyeCuotaActiva = ctx.sustituyeCuotaActiva;
      periodoAnterior = sustituyeCuotaActiva ? null : ctx.periodoAnterior;
    }
    comprobacionPeriodo = {
      prorrateo_aplicable: ajuste.activo && !sustituyeCuotaActiva,
      periodo_heredado: periodoAnterior ? { fecha_fin: periodoAnterior.fechaFin, estado: periodoAnterior.estado } : null,
    };
    const esperado = cicloYCobroDeAlta(
      { tipo: plan.tipo, sesiones: plan.sesiones ?? null, validezDias: plan.validezDias ?? null, precio: Number(plan.precio), periodicidadMeses: plan.periodicidadMeses ?? undefined },
      ahora, hoy, ajuste.activo && !sustituyeCuotaActiva, normalizarDiasMinimos(ajuste.diasMinimos), periodoAnterior,
    );
    const fechaFin = s.fechaFin === null || s.fechaFin === undefined ? null : texto(s.fechaFin);
    const sesiones = s.sesionesRestantes === null || s.sesionesRestantes === undefined ? null : s.sesionesRestantes;
    if (texto(s.fechaInicio) !== hoy || (fechaFin !== null && (!FECHA.test(fechaFin) || fechaFin < hoy))
        || (sesiones !== null && !(Number.isInteger(sesiones) && (sesiones as number) >= 0))) {
      return { status: 400, body: { error: 'Las fechas o sesiones del alta no son válidas. Recarga e inténtalo otra vez.' } };
    }
    if (sesiones !== esperado.sesionesRestantes || fechaFin !== esperado.fechaFin) {
      return { status: 409, body: { error: 'Las fechas o sesiones del alta han cambiado. Recarga e inténtalo otra vez.', codigo: 'ALTA_CAMBIADA' } };
    }
    fila = {
      id: suscripcionId, studio_id: studioId, socio_id: socioId, plan_id: plan.id, estado: 'ACTIVA',
      fecha_inicio: hoy, fecha_fin: fechaFin, sesiones_restantes: sesiones as number | null,
      es_cortesia: false, baja_al_vencer: false,
    };
    const r = c.reciboCuota as Record<string, unknown> | null | undefined;
    // Con importe, un recibo de ese importe; sin importe (plan gratis, por debajo del
    // mínimo de días o periodo ya cobrado), ninguno. Un alta más barata o sin recibo
    // es una cortesía, que tiene su permiso y su motivo.
    const importeEsperado = centimos(esperado.importe);
    if ((importeEsperado > 0) !== Boolean(r)
        || (r && (typeof r.importe !== 'number' || centimos(r.importe) !== importeEsperado))) {
      return { status: 409, body: { error: 'El importe del alta ha cambiado. Recarga e inténtalo otra vez.', codigo: 'ALTA_CAMBIADA' } };
    }
    if (r) {
      const importe = centimos(r.importe as number);
      const concepto = texto(r.concepto);
      const id = texto(r.id);
      // El recibo PARCIAL, y solo él, lleva el prefijo del prorrateo (lo reconoce el
      // aviso de «sube tu cuota» para no tomarlo por el precio de la cuota).
      if (!ID_RECIBO.test(id) || id === matriculaReciboId
          || id.startsWith(PREFIJO_RECIBO_PRORRATEO) !== (esperado.prefijoRecibo === PREFIJO_RECIBO_PRORRATEO)
          || !concepto || concepto.length > 200 || texto(r.fechaVencimiento) !== hoy) {
        return { status: 400, body: { error: 'El recibo de la cuota no es válido. Recarga e inténtalo otra vez.' } };
      }
      reciboCuota = {
        id: texto(r.id), studio_id: studioId, socio_id: socioId, suscripcion_id: suscripcionId, concepto, importe,
        estado: 'PENDIENTE', fecha_vencimiento: hoy, fecha_cobro: null, fecha_devolucion: null, intentos_reintento: 0,
      };
    }
  }

  const accion = modo === 'CORTESIA' ? 'CORTESIA_ASIGNADA' : modo === 'EXIMIR' ? 'MATRICULA_EXIMIDA' : 'PLAN_ASIGNADO';
  const auditoria: EntradaServidor = {
    sesion, tabla: 'suscripciones', filaId: suscripcionId, operacion: 'INSERT', socioId,
    ...(modo === 'EXIMIR' ? { antes: { matricula_a_cobrar: plan.matricula } } : {}),
    despues: { plan_id: plan.id, estado: 'ACTIVA', fecha_fin: fila.fecha_fin, es_cortesia: fila.es_cortesia },
    contexto: {
      accion, suscripcion_id: suscripcionId, plan_id: plan.id, plan: plan.nombre, ...comprobacionPeriodo,
      ...(modo === 'CORTESIA' ? { motivo_cortesia: motivo } : {}),
      ...(modo === 'EXIMIR' ? { importe: plan.matricula, motivo_exencion: motivo } : {}),
    },
  };

  const tx = await deps.asignarPlanTx({
    studioId, socioId, suscripcion: fila, reciboCuota,
    matricula: modo === 'CORTESIA' ? 'NO' : modo === 'EXIMIR' ? 'EXIMIR' : 'COBRAR_SI_TOCA',
    matriculaReciboId, cancelar, auditoria,
  });

  if (tx.ok) {
    return {
      status: 200,
      body: {
        ok: true, yaHecho: false, suscripcion: fila,
        reciboCuota: reciboCuota ? reciboRespuesta(reciboCuota) : null,
        reciboMatricula: tx.reciboMatriculaId
          ? { id: tx.reciboMatriculaId, suscripcionId: null, concepto: `Matrícula — ${plan.nombre}`, importe: tx.importeMatricula, fechaVencimiento: hoy }
          : null,
        matriculaEximida: modo === 'EXIMIR', canceladas: cancelar,
      },
    };
  }
  if (tx.codigo === 'DUPLICADO') {
    // Todo se guardó junto: si la suscripción está, lo demás también. Se devuelve lo hecho.
    const [ya, accionGuardada] = await Promise.all([deps.leerSuscripcion(studioId, suscripcionId), deps.leerAccionAlta(studioId, suscripcionId)]);
    if (ya && ya.socio_id === socioId && ya.plan_id === plan.id && ya.es_cortesia === fila.es_cortesia && accionGuardada === accion) {
      // Lo que quedó guardado (el primer intento pudo calcularse otro día), no lo pedido ahora.
      const guardada = {
        ...fila, estado: ya.estado, fecha_inicio: ya.fecha_inicio, fecha_fin: ya.fecha_fin,
        sesiones_restantes: ya.sesiones_restantes, baja_al_vencer: ya.baja_al_vencer,
      };
      const recibos = await deps.leerRecibos(studioId, [reciboCuota?.id, matriculaReciboId].filter((x): x is string => Boolean(x)));
      if (!recibos) return { status: 500, body: { error: 'El plan está asignado, pero no se han podido leer sus recibos. Recarga la ficha.' } };
      const cuota = recibos.find(r => r.id === reciboCuota?.id);
      const matricula = recibos.find(r => r.id === matriculaReciboId);
      return {
        status: 200,
        body: {
          ok: true, yaHecho: true, suscripcion: guardada,
          reciboCuota: cuota ? reciboRespuesta(cuota) : null,
          reciboMatricula: matricula ? reciboRespuesta(matricula) : null,
          matriculaEximida: modo === 'EXIMIR', canceladas: cancelar,
        },
      };
    }
    return { status: 409, body: { error: 'Ese identificador ya está en uso. Recarga e inténtalo otra vez.' } };
  }
  // Venta anticipada: la base no deja crear la cuota desde el panel (daría acceso antes de su inicio).
  if (tx.mensaje.includes('INICIO_FUTURO')) return { status: 409, body: { error: AVISO_SOLO_ONLINE, codigo: 'INICIO_FUTURO' } };
  const conocido = MENSAJES_TX[tx.codigo];
  if (conocido) return { status: conocido[0], body: { error: conocido[1], codigo: tx.codigo } };
  return { status: 500, body: { error: 'No se ha podido asignar el plan: no se ha guardado nada. Inténtalo otra vez.' } };
}
