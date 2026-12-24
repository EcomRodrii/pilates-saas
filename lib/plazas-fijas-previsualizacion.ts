// «Qué pasa con cada fecha» de una clase fija ANTES de confirmarla (cliente y recepción) y para ver después por qué falta alguna.
// Lógica pura, sin fechas del sistema ni acceso a datos: el servidor le pasa los hechos de cada fecha (`lib/db/plazas-fijas-previsualizacion.ts`)
// y esta función los ordena EXACTAMENTE como los evalúa el motor (`materializar_plazas_fijas_interno`): si uno cambia, cambia el otro.
//
// Separa lo que el producto separa:
//   · serie/horario  → las fechas candidatas (una por semana en la franja).
//   · plaza fija     → pertenencia al grupo: NO depende de que haya sitio cada día.
//   · reserva        → ocupar asiento en UNA fecha. Es lo único que este plan decide fecha a fecha.
//   · tarifa         → qué incluye (`CuotaDelPlan`).
//   · pago           → esta función NUNCA cobra ni promete un cobro: una fecha fuera de la cuota queda SIN plaza, no «pendiente de pago».
//
// ⚠️ Es INFORMATIVA: quien reserva de verdad es el servidor al confirmar, y su respuesta (reservas creadas) es la que manda.

/** Hechos de una fecha de la franja, ya leídos del servidor. `fecha` en hora del estudio (YYYY-MM-DD). */
export interface FechaCandidata {
  sesionId: string;
  fecha: string;
  /** La clase está cancelada por el estudio. */
  cancelada: boolean;
  /** Festivo o cierre del estudio ese día (`fecha_en_cierre`). */
  diaCerrado: boolean;
  /** La clase empieza dentro de la ventana de cancelación: el motor no reserva nada que empiece ahí. */
  dentroDePlazo: boolean;
  /** La plaza está en pausa (con fechas o por pausa de la cuota) ese día. */
  enPausa: boolean;
  /** Ya tiene una reserva viva en la fecha (confirmada, asistida, en espera o pendiente de aprobación). */
  reserva: 'CONFIRMADA' | 'PENDIENTE_APROBACION' | 'LISTA_ESPERA' | null;
  /** Canceló ESTA fecha a propósito: el motor no se la vuelve a reservar por detrás. */
  canceladaPorElla: boolean;
  /** Tiene otra clase o cita que se solapa. */
  conflictoHorario: boolean;
  /** Sitios libres de la fecha (aforo real menos reservas vivas, ya sin plazas apartadas). */
  plazasLibres: number;
  /** Cuota repartida: sesiones que quedan de su actividad en el periodo de esta fecha. Ausente = no paga una bolsa. */
  saldo?: { periodo: string; libres: number } | null;
}

/** La cuota que paga las fechas, tal y como la lee `cuotaParaPlazaFija`. `null` = no hay cuota que cubra la clase. */
export interface CuotaDelPlan {
  nombre: string;
  /** Máximo de clases al mes natural de la tarifa. `null` = sin máximo. */
  limiteMensual: number | null;
  /** Ajuste de la TARIFA (`plaza_fija_respeta_limite_mensual`): con él la clase fija se queda en el máximo del mes. Sin él, todas las semanas. */
  respetaLimiteMensual: boolean;
  /** La tarifa reparte las sesiones por actividad. */
  reparto?: boolean;
}

export type EstadoFecha = 'CONFIRMADA' | 'PENDIENTE' | 'SIN_PLAZA';

export type MotivoFecha =
  | 'YA_RESERVADA'
  | 'SE_RESERVA'
  | 'ESPERA_APROBACION'
  | 'EN_ESPERA'
  | 'CLASE_CANCELADA'
  | 'DIA_CERRADO'
  | 'DENTRO_DE_PLAZO'
  | 'EN_PAUSA'
  | 'CANCELADA_POR_ELLA'
  | 'CONFLICTO_HORARIO'
  | 'CLASE_LLENA'
  | 'FUERA_DE_CUOTA'
  | 'SIN_SALDO'
  | 'SIN_CUOTA';

export interface FechaPlan {
  sesionId: string;
  fecha: string;
  estado: EstadoFecha;
  motivo: MotivoFecha;
  /** Lo que se le dice, en una frase. */
  texto: string;
  /** La paga la cuota (cuenta contra su máximo). Una fecha sin plaza nunca está «incluida». */
  incluidaEnCuota: boolean;
}

export interface PlanClaseFija {
  fechas: FechaPlan[];
  resumen: { confirmadas: number; pendientes: number; sinPlaza: number };
  /** Qué cubre la cuota, en una frase; `null` si no hay nada que explicar. */
  avisoCuota: string | null;
}

export interface EntradaPlan {
  fechas: FechaCandidata[];
  cuota: CuotaDelPlan | null;
  /** Clases del mes natural (YYYY-MM) que ya cuentan contra el máximo: lo mismo que cuenta `calcular_excede_limite_mensual`. */
  usadasPorMes: Record<string, number>;
  /**
   * Qué pasa con una fecha que aún no está reservada:
   *   · 'INMEDIATA' → se reserva al confirmar (recepción, o aprobación automática que pasa sus reglas);
   *   · 'ESTUDIO'   → el estudio decide primero y hasta entonces no se reserva nada;
   *   · 'YA_ES_FIJA'→ la plaza ya existe (se ve el estado actual del grupo).
   */
  aprobacion: 'INMEDIATA' | 'ESTUDIO' | 'YA_ES_FIJA';
}

const mesDe = (fecha: string) => fecha.slice(0, 7);

const TEXTO: Record<MotivoFecha, string> = {
  YA_RESERVADA: 'Reservada',
  SE_RESERVA: 'Se reserva al confirmar',
  ESPERA_APROBACION: 'Se reservará cuando tu estudio confirme la clase fija',
  EN_ESPERA: 'En lista de espera',
  CLASE_CANCELADA: 'Clase cancelada por el estudio: no se reserva',
  DIA_CERRADO: 'Festivo o estudio cerrado: no hay clase',
  DENTRO_DE_PLAZO: 'Empieza dentro del plazo de cancelación: reserva esta clase tú',
  EN_PAUSA: 'En pausa: no se reserva',
  CANCELADA_POR_ELLA: 'La cancelaste: no se vuelve a reservar sola',
  CONFLICTO_HORARIO: 'Se solapa con otra clase tuya',
  CLASE_LLENA: 'Clase llena: no se ocupa plaza ni se gasta una clase de tu cuota',
  FUERA_DE_CUOTA: 'No incluida en tu cuota: no se reserva ni se cobra',
  SIN_SALDO: 'Pendiente de saldo: no quedan sesiones de esta actividad en ese periodo. No ocupa sitio ni gasta un bono',
  SIN_CUOTA: 'Sin cuota que cubra esta clase',
};

/**
 * Ordena cada fecha como el motor: primero lo que hace que NO exista la clase o que el motor no toque, luego el aforo y, por último,
 * el máximo mensual de la tarifa. Una fecha llena NO gasta del máximo del mes (el motor cuenta `orden_mes` solo entre las que tienen sitio).
 */
export function planificarClaseFija(e: EntradaPlan): PlanClaseFija {
  const nuevasPorMes: Record<string, number> = {};
  const respeta = !!e.cuota && e.cuota.respetaLimiteMensual && e.cuota.limiteMensual != null;
  const gastadas: Record<string, number> = {};
  const fechas = [...e.fechas].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.sesionId.localeCompare(b.sesionId)).map((f): FechaPlan => {
    const fin = (estado: EstadoFecha, motivo: MotivoFecha, incluidaEnCuota = false): FechaPlan => ({
      sesionId: f.sesionId, fecha: f.fecha, estado, motivo, texto: TEXTO[motivo], incluidaEnCuota,
    });
    if (f.cancelada) return fin('SIN_PLAZA', 'CLASE_CANCELADA');
    if (f.diaCerrado) return fin('SIN_PLAZA', 'DIA_CERRADO');
    if (f.reserva === 'CONFIRMADA') return fin('CONFIRMADA', 'YA_RESERVADA', !!e.cuota);
    if (f.reserva === 'PENDIENTE_APROBACION') return fin('PENDIENTE', 'ESPERA_APROBACION');
    if (f.reserva === 'LISTA_ESPERA') return fin('PENDIENTE', 'EN_ESPERA');
    if (!e.cuota) return fin('SIN_PLAZA', 'SIN_CUOTA');
    if (f.enPausa) return fin('SIN_PLAZA', 'EN_PAUSA');
    if (f.dentroDePlazo) return fin('SIN_PLAZA', 'DENTRO_DE_PLAZO');
    if (f.canceladaPorElla) return fin('SIN_PLAZA', 'CANCELADA_POR_ELLA');
    if (f.conflictoHorario) return fin('SIN_PLAZA', 'CONFLICTO_HORARIO');
    if (f.plazasLibres <= 0) return fin('SIN_PLAZA', 'CLASE_LLENA');
    if (respeta) {
      const mes = mesDe(f.fecha);
      const ocupadas = (e.usadasPorMes[mes] ?? 0) + (nuevasPorMes[mes] ?? 0);
      if (ocupadas + 1 > (e.cuota!.limiteMensual as number)) return fin('SIN_PLAZA', 'FUERA_DE_CUOTA');
      nuevasPorMes[mes] = (nuevasPorMes[mes] ?? 0) + 1;
    }
    if (f.saldo) {
      const usadas = gastadas[f.saldo.periodo] ?? 0;
      if (usadas >= f.saldo.libres) return fin('PENDIENTE', 'SIN_SALDO');
      gastadas[f.saldo.periodo] = usadas + 1;
    }
    return e.aprobacion === 'ESTUDIO' ? fin('PENDIENTE', 'ESPERA_APROBACION', true) : fin('CONFIRMADA', 'SE_RESERVA', true);
  });

  const cuenta = (s: EstadoFecha) => fechas.filter((f) => f.estado === s).length;
  return {
    fechas,
    resumen: { confirmadas: cuenta('CONFIRMADA'), pendientes: cuenta('PENDIENTE'), sinPlaza: cuenta('SIN_PLAZA') },
    avisoCuota: avisoDeCuota(e.cuota, fechas),
  };
}

/** Qué cubre la cuota. Nunca presenta una tarifa de «N al mes» como si cubriera todas las semanas. */
export function avisoDeCuota(cuota: CuotaDelPlan | null, fechas: FechaPlan[]): string | null {
  if (!cuota) return 'Necesitas una cuota que incluya esta clase para tener clase fija. Con una cuota repartida por actividad se reserva clase a clase.';
  if (cuota.reparto) {
    return `Tu cuota «${cuota.nombre}» reparte las sesiones por actividad: cada fecha gasta una de la suya. Sin sesiones, queda pendiente y no se gasta ningún bono.`;
  }
  if (cuota.limiteMensual == null) return `Tu cuota «${cuota.nombre}» no tiene máximo al mes: la clase fija se reserva todas las semanas.`;
  if (!cuota.respetaLimiteMensual) {
    return `Tu cuota «${cuota.nombre}» es de ${cuota.limiteMensual} al mes y, en tu estudio, la clase fija se reserva todas las semanas.`;
  }
  const fuera = fechas.filter((f) => f.motivo === 'FUERA_DE_CUOTA').length;
  const base = `Tu cuota «${cuota.nombre}» incluye ${cuota.limiteMensual} clases al mes: la clase fija se reserva hasta ese máximo.`;
  return fuera > 0
    ? `${base} ${fuera === 1 ? 'Una fecha queda fuera' : `${fuera} fechas quedan fuera`}: no se reservan ni se cobran. El resto del grupo sigue siendo tuyo el mes siguiente.`
    : base;
}

/** El título de una sección del resumen: «3 confirmadas · 1 sin plaza». Vacío si no hay fechas. */
export function resumenEnUnaLinea(r: PlanClaseFija['resumen']): string {
  const partes: string[] = [];
  if (r.confirmadas) partes.push(r.confirmadas === 1 ? '1 confirmada' : `${r.confirmadas} confirmadas`);
  if (r.pendientes) partes.push(r.pendientes === 1 ? '1 pendiente' : `${r.pendientes} pendientes`);
  if (r.sinPlaza) partes.push(r.sinPlaza === 1 ? '1 sin plaza' : `${r.sinPlaza} sin plaza`);
  return partes.join(' · ');
}

/**
 * LA fuente única de «qué clases son de esta franja»: misma sala, mismo día de la semana, misma hora local y, si la clase fija está
 * acotada a un tipo, el mismo tipo. La usan la app, recepción y la simulación de migración: ninguna cuenta por sala y hora a secas
 * (Yoga el martes a la misma hora y en la misma sala NO es de la franja del Reformer del viernes, ni gasta su cuota).
 */
export function sesionesDeLaFranja<T extends { salaId: string; tipoClaseId: string | null; fecha: string; hora: string }>(
  sesiones: T[], franja: { salaId: string; diaSemana: number; hora: string; tipoClaseId: string | null },
): T[] {
  return sesiones.filter((s) =>
    s.salaId === franja.salaId
    && new Date(`${s.fecha}T12:00:00Z`).getUTCDay() === franja.diaSemana
    && s.hora.slice(0, 5) === franja.hora.slice(0, 5)
    && (!franja.tipoClaseId || s.tipoClaseId === franja.tipoClaseId));
}

const DIAS_CORTOS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** «lun 7 dic» a partir de una fecha YYYY-MM-DD, sin depender del huso del navegador. */
export function fechaCorta(ymd: string): string {
  const [a, m, d] = ymd.split('-').map(Number);
  if (!a || !m || !d) return ymd;
  const dow = new Date(Date.UTC(a, m - 1, d, 12)).getUTCDay();
  return `${DIAS_CORTOS[dow]} ${d} ${MESES_CORTOS[m - 1]}`;
}
