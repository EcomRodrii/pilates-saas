/**
 * Qué pasó con la sesión de una reserva cancelada, SOLO con lo que consta en sus datos. No decide nada ni toca saldos:
 * lee lo que ya decidieron la cancelación y los triggers. Sin datos suficientes, `null` (mejor callar que inventar).
 */
export interface ReservaCancelada {
  estado: string;
  cancelada_tardia: boolean | null;
  cancelada_motivo: string | null;
  /** Cancelada tarde con una cuota que así lo dice: sigue contando. */
  gasta_clase_cuota: boolean | null;
  /** La cuota que pagaba la plaza, en las repartidas por actividad. */
  cuota_suscripcion_id: string | null;
  /** El bono del que se descontó la sesión. */
  bono_suscripcion_id: string | null;
  /** `true` = el cobro de esta reserva quedó registrado; con otro valor, que no haya bono no prueba nada. */
  bono_consumo_rastreado: boolean | null;
  bono_devuelto_en: string | null;
  bono_devolucion_debida_en: string | null;
}

/** Lo que hay que leer de `reservas` para decirlo. Lo usan el panel y la prueba contra la base real. */
export const COLUMNAS_DESENLACE = 'id, estado, cancelada_tardia, cancelada_motivo, gasta_clase_cuota, cuota_suscripcion_id, bono_suscripcion_id, bono_consumo_rastreado, bono_devuelto_en, bono_devolucion_debida_en, sesiones(cancelada)';

export function desenlaceDeCancelacion(r: ReservaCancelada, p: {
  /** La clase está cancelada: deja de contar en cualquier cuota. */
  claseCancelada: boolean;
  /** Sigue habiendo una recuperación gastada en esta reserva. Al devolverla, el vínculo se borra. */
  recuperacionSinDevolver: boolean;
  /** `false` = estaba en lista de espera o pendiente. `null` = no consta. */
  teniaPlaza: boolean | null;
}): string | null {
  if (r.estado !== 'CANCELADA') return null;
  if (p.teniaPlaza === false) return 'No tenía plaza: no gastó ninguna sesión';

  // El motivo es de la CANCELACIÓN, no de cómo está hoy la clase. Con la clase anulada y sin marca del cierre no se sabe
  // si la soltó ella antes o la anuló el centro después: ni motivo ni plazo (la marca de «tarde» la pone cualquiera).
  const motivo = r.cancelada_motivo === 'cierre_centro' ? 'cierre del centro'
    : r.cancelada_motivo === 'plaza_fija_retirada' ? 'plaza fija retirada'
      : p.claseCancelada ? null
        : r.cancelada_tardia === true ? 'fuera de plazo'
          : r.cancelada_tardia === false ? 'a tiempo' : null;
  const con = (texto: string) => (motivo ? `${texto} · ${motivo}` : texto);

  if (p.recuperacionSinDevolver) return con('Recuperación no devuelta');
  if (r.bono_devuelto_en) return con('Sesión devuelta al bono');
  if (r.bono_suscripcion_id) {
    if (r.bono_devolucion_debida_en) return con('Devolución al bono pendiente');
    if (r.bono_consumo_rastreado === true) return con('Sesión no devuelta al bono');
  } else if (r.gasta_clase_cuota) {
    // Con la clase anulada deja de contar, aunque al cancelar la gastara.
    return p.claseCancelada ? 'No cuenta en su cuota: la clase está cancelada' : con('Sesión no devuelta: cuenta en su cuota');
  } else if (r.cuota_suscripcion_id) {
    return con('Sesión devuelta a su cuota');
  }
  // No consta qué pasó con la sesión (cuota sin reparto, recuperación ya devuelta, cobro sin registro): solo el motivo.
  return motivo ? `Cancelada · ${motivo}` : null;
}
