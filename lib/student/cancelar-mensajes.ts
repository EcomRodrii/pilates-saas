// Qué se le dice a la alumna al terminar de cancelar una clase, según lo que
// contestó el SERVIDOR (no lo que calculó el aviso previo: la ventana real puede
// diferir, con la del tipo de clase por encima de la del estudio).
//
// Lo comparten «Mis clases» y la tarjeta de su clase fija. Antes vivía escrito a
// mano en «Mis clases» y a una clase fija le decía «la sesión no se devuelve»:
// una clase fija no descuenta ninguna sesión, así que no hay nada que devolver, y
// quien la cancelaba creía haber perdido algo. Lógica pura y con tests.

import { cubreTipo, esCuota } from './bono-cubre.ts';
import type { Bono } from './tipos';

/** Con qué se pagó la reserva que se cancela. `sin-sesion`: no consta que gastara una, así que se habla en neutro. */
export type PagoDeReserva = 'bono' | 'cuota-con-tope' | 'sin-sesion';

type PaseMin = Pick<Bono, 'id' | 'estado' | 'tipoPlan' | 'tiposClaseIds' | 'creditosTotales' | 'limiteSemanal' | 'limiteMensual' | 'reparto' | 'limitePorTipo'>;

// Un tope por actividad solo cuenta si es el de ESTA clase: el de otra actividad no dice nada de ella.
const conTope = (p: PaseMin, tipoClaseId?: string | null) =>
  !!(p.limiteSemanal || p.limiteMensual || p.reparto?.length || (tipoClaseId && p.limitePorTipo?.[tipoClaseId]));

export function pagoDeReserva(bonoId: string | null | undefined, pases: readonly PaseMin[], tipoClaseId?: string | null, conRecuperacion?: boolean): PagoDeReserva {
  // La pagó una recuperación: ni bono ni cupo. Si vuelve o no al cancelar tarde es otro ajuste, y no se afirma nada.
  if (!bonoId && conRecuperacion) return 'sin-sesion';
  // Solo se habla de un bono si la reserva lo apunta (`reservas.bono_suscripcion_id`) y ese pase es de sesiones: sin
  // constancia no se deduce de los planes que tenga o haya tenido.
  if (bonoId) {
    const suyo = pases.find((p) => p.id === bonoId);
    if (!suyo) return 'sin-sesion';
    if (!esCuota(suyo)) return 'bono';
    return conTope(suyo, tipoClaseId) ? 'cuota-con-tope' : 'sin-sesion';
  }
  // Una cuota no deja apunte: cuentan las vivas que cubren el tipo de ESTA clase.
  const cuotas = pases.filter((p) => p.estado === 'activo' && esCuota(p) && cubreTipo(p, tipoClaseId));
  return cuotas.length > 0 && cuotas.every((p) => conTope(p, tipoClaseId)) ? 'cuota-con-tope' : 'sin-sesion';
}

/**
 * ¿Cancelarla tarde le gasta una clase del cupo? La misma regla que `cancelacion_gasta_clase_de_cuota`: una cuota que
 * cubra la clase con ese ajuste en su tarifa, y nunca si la reserva la pagó un bono (la que pagó una recuperación no
 * llega aquí: `pagoDeReserva` la da como `sin-sesion`). `null` = no se puede saber: hay una cuota repartida y las que
 * cubren la clase no coinciden, y el servidor mira solo la que quedó apuntada en la reserva (no viaja).
 */
export function gastaClaseSiEsTarde(
  bonoId: string | null | undefined,
  pases: readonly (PaseMin & Pick<Bono, 'gastaClaseSiCancelaTarde'>)[],
  tipoClaseId?: string | null,
): boolean | null {
  if (bonoId) return false;
  const cubren = pases.filter((p) => p.estado === 'activo' && esCuota(p) && cubreTipo(p, tipoClaseId));
  const gasta = cubren.some((p) => p.gastaClaseSiCancelaTarde === true);
  if (gasta && cubren.some((p) => p.reparto?.length) && cubren.some((p) => p.gastaClaseSiCancelaTarde !== true)) return null;
  return gasta;
}

/**
 * ¿Puede el servidor devolver la sesión a ese bono? Lo de `devolver_sesion_bono_por_reserva`: no suma si ya tiene tantas
 * como trae su plan (un bono renovado acumula sobre el mismo), y a uno caducado o cancelado la sesión no le sirve.
 */
export function admiteDevolucion(
  bonoId: string | null | undefined,
  pases: readonly Pick<Bono, 'id' | 'estado' | 'tipoPlan' | 'creditosTotales' | 'creditosUsados' | 'sesionesDelPlan'>[],
): boolean {
  const bono = pases.find((p) => p.id === bonoId);
  if (!bono || bono.tipoPlan == null || (bono.estado !== 'activo' && bono.estado !== 'agotado')) return false;
  const quedan = bono.creditosTotales - bono.creditosUsados;
  return Number.isFinite(quedan) && (bono.sesionesDelPlan == null || quedan < bono.sesionesDelPlan);
}

/** Lo que el estudio y la tarifa tienen decidido para quien cancela fuera de plazo. */
export interface ReglaTarde {
  devuelveBono: boolean;
  /** `null` = no se puede saber: no se afirma nada del cupo. */
  gastaClase: boolean | null;
  /** `admiteDevolucion`: sin ella no se promete que la sesión vuelva. */
  devolucionPosible: boolean;
}

/** El aviso y el botón del diálogo, antes de cancelar. `horas` es la ventana ya resuelta (la del tipo o la del estudio). */
export function avisoAntesDeCancelar(pago: PagoDeReserva, aTiempo: boolean, horas: number, tarde: ReglaTarde): { texto: string; boton: string } {
  // Lo que no se sabe no se afirma: ni que vuelve la sesión ni si cuenta en el cupo.
  const sinAfirmar = (pago === 'bono' && !tarde.devolucionPosible && (aTiempo || tarde.devuelveBono))
    || (pago === 'cuota-con-tope' && !aTiempo && tarde.gastaClase === null);
  if (sinAfirmar) {
    return aTiempo
      ? { texto: 'Estás dentro del plazo de cancelación.', boton: 'Sí, cancelar' }
      : { texto: `Quedan menos de ${horas} h: estás fuera del plazo.`, boton: 'Sí, cancelar igualmente' };
  }
  if (aTiempo) {
    if (pago === 'bono') return { texto: 'Estás dentro del plazo: recuperas la sesión de tu bono.', boton: 'Sí, cancelar y recuperar sesión' };
    const texto = pago === 'cuota-con-tope'
      ? 'Estás dentro del plazo: esta clase no cuenta en el cupo de tu cuota.'
      : 'Estás dentro del plazo de cancelación.';
    return { texto, boton: 'Sí, cancelar' };
  }
  if (pago === 'bono' && tarde.devuelveBono) {
    return { texto: `Quedan menos de ${horas} h, pero la sesión se devuelve a tu bono.`, boton: 'Sí, cancelar y recuperar sesión' };
  }
  const consecuencia = pago === 'bono' ? 'la sesión de tu bono no se devuelve'
    : pago === 'cuota-con-tope' ? `esta clase ${tarde.gastaClase ? 'cuenta igualmente' : 'no cuenta'} en el cupo de tu cuota`
    : 'estás fuera del plazo';
  return { texto: `Quedan menos de ${horas} h: ${consecuencia}.`, boton: 'Sí, cancelar igualmente' };
}

export interface RespuestaCancelar {
  eraConfirmada: boolean;
  recuperacionCreada?: boolean;
  recuperacionCaducaEl?: string | null;
  recuperacionAlCerrarSemana?: boolean;
  recuperacionSoloEstaSemana?: boolean;
  bonoDevuelto?: boolean;
}

/** `fechaCorta`: «vie 11 sep». Entra por parámetro para que esto no importe nada. */
export function mensajeTrasCancelar(
  res: RespuestaCancelar,
  opciones: { esClaseFija: boolean; fechaCorta: (iso: string) => string; pago?: PagoDeReserva; porAprobar?: boolean },
): string {
  // Pendiente del visto bueno del estudio: tampoco era una plaza, pero no estaba en ninguna lista de espera.
  if (!res.eraConfirmada && opciones.porAprobar) return 'Reserva cancelada ✓';
  if (!res.eraConfirmada) return 'Has salido de la lista de espera';
  const hasta = res.recuperacionCaducaEl ? ` hasta el ${opciones.fechaCorta(res.recuperacionCaducaEl)}` : '';
  const prefijo = opciones.esClaseFija ? 'Cancelada solo esta semana' : 'Cancelada';
  if (res.recuperacionCreada) return `${prefijo} · tienes una clase para recuperar${hasta} ✓`;
  if (res.recuperacionSoloEstaSemana) {
    return `${prefijo} · puedes reservar otra clase de esta semana, hasta el domingo ✓`;
  }
  if (res.recuperacionAlCerrarSemana) {
    return `${prefijo} · si no usas ese hueco esta semana, al acabarla tendrás una clase para recuperar ✓`;
  }
  // Una clase fija nunca descontó una sesión: no hay nada que devolver ni que
  // perder, y lo que importa saber es que su clase fija sigue.
  if (opciones.esClaseFija) return `${prefijo} · tu clase fija sigue activa ✓`;
  if (res.bonoDevuelto) return 'Cancelada · sesión devuelta a tu bono ✓';
  return opciones.pago && opciones.pago !== 'bono' ? 'Cancelada ✓' : 'Cancelada: la sesión no se devuelve';
}
