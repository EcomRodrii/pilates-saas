// El ÚNICO aviso de arriba de Inicio (maqueta intacta: sin nada que hacer, no sale). Puro y sin `@/`.
// Orden aprobado por el fundador (14-dic-2026): plaza liberada · pago · invitación · bono que caduca.

/** Días antes de caducar en los que un bono con clases se avisa. */
export const DIAS_AVISO_BONO = 7;

export type AvisoInicio =
  | { tipo: 'plaza'; claseId: string }
  | { tipo: 'pago' }
  | { tipo: 'invitacion'; claseId: string; nombre: string }
  | { tipo: 'bono'; dias: number; quedan: number };

export function elegirAviso({ hoy, ahoraMs, reservas, clasesFuturas, hayQuePagar, invitaciones = [], bono }: {
  hoy: string;
  ahoraMs: number;
  reservas: readonly { claseId: string; estado: string; ofertaExpiraEn?: string | null }[];
  /** Ids de las clases que aún no han empezado. */
  clasesFuturas: ReadonlySet<string>;
  hayQuePagar: boolean;
  invitaciones?: readonly { sesionId: string; nombre: string; mia: boolean; estado: string }[];
  /** El bono que se gasta primero, solo si no tiene cuota. */
  bono: { expiraEn: string | null; quedan: number } | null;
}): AvisoInicio | null {
  const plaza = reservas.find((r) => r.estado === 'en-espera' && !!r.ofertaExpiraEn && Date.parse(r.ofertaExpiraEn) > ahoraMs);
  if (plaza) return { tipo: 'plaza', claseId: plaza.claseId };
  if (hayQuePagar) return { tipo: 'pago' };
  const inv = invitaciones.find((i) => !i.mia && i.estado === 'enviada' && clasesFuturas.has(i.sesionId)
    && !reservas.some((r) => r.claseId === i.sesionId && r.estado !== 'cancelada'));
  if (inv) return { tipo: 'invitacion', claseId: inv.sesionId, nombre: inv.nombre };
  if (bono?.expiraEn && bono.quedan > 0) {
    const dias = Math.round((Date.parse(`${bono.expiraEn.slice(0, 10)}T12:00:00Z`) - Date.parse(`${hoy}T12:00:00Z`)) / 86_400_000);
    if (dias >= 0 && dias <= DIAS_AVISO_BONO) return { tipo: 'bono', dias, quedan: bono.quedan };
  }
  return null;
}
