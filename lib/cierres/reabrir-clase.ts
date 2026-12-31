// Reabrir UNA clase que canceló un cierre (festivo, puente) cuando el cierre ya no está. Quitar el cierre no la
// reabre (quitar-cierre.ts): esto es el paso explícito, clase a clase.
//
// Abre `sesiones` y, en reservas canceladas de cierres antiguos, solo borra la marca «a tiempo». Siguen canceladas, lo devuelto (bono, recuperación) se
// queda devuelto, no se cobra ni se avisa a nadie. El motor de plazas fijas no crea reserva donde ya hay una
// cancelada que no sea 'plaza_fija_retirada'; a quien no la tenga sí puede apuntarle.
//
// ⚠️ Solo imports relativos con extensión (ver dias-de-cierre.ts).

export type EstadoReapertura =
  | 'se_puede' | 'abierta' | 'manual' | 'otro_motivo' | 'empezada' | 'sigue_cerrado' | 'reservas_vivas';

export interface ClaseParaReabrir {
  cancelada: boolean;
  motivo: string | null;
  inicioMs: number;
  /** Hay un cierre que cubre su día (en la fecha del estudio). */
  diaCerrado: boolean;
  /** Reservas que siguen activas en la clase cancelada (una cancelación cortada a medias). */
  reservasVivas: number;
}

export function estadoReapertura(c: ClaseParaReabrir, ahoraMs: number): EstadoReapertura {
  if (!c.cancelada) return 'abierta';
  if (c.motivo === null) return 'manual';
  if (c.motivo !== 'cierre_centro') return 'otro_motivo';
  if (c.inicioMs <= ahoraMs) return 'empezada';
  if (c.diaCerrado) return 'sigue_cerrado';
  if (c.reservasVivas > 0) return 'reservas_vivas';
  return 'se_puede';
}

export const TEXTO_REAPERTURA: Record<EstadoReapertura, string> = {
  se_puede: 'La canceló un festivo o cierre que ya no está puesto.',
  abierta: 'Esta clase ya está abierta.',
  manual: 'Esta clase se canceló a mano, no por un festivo. No se puede reabrir: créala de nuevo si la quieres.',
  otro_motivo: 'Esta clase se canceló por no llegar al mínimo, no por un festivo. No se puede reabrir.',
  empezada: 'Esta clase ya ha empezado y no se puede reabrir.',
  sigue_cerrado: 'Ese día sigue marcado como cerrado. Quita primero el festivo o cierre y vuelve a abrir la clase.',
  reservas_vivas: 'La cancelación de esta clase quedó a medias. Escríbenos para completarla antes de reabrirla.',
};

export const AVISO_REAPERTURA =
  'Se abre solo esta clase, sin reservas. Las que se cancelaron no vuelven, no se cobra nada y no se avisa a nadie: ' +
  'lo que se devolvió se queda devuelto y quien quiera ir tiene que reservar otra vez. Una plaza fija creada mientras estaba cancelada sí puede apuntarse sola.';
