// Los avisos de Inicio, por prioridad: uno principal y como mucho dos más (sin nada que hacer, no sale ninguno).
// Puro y sin `@/`. Base aprobada por el fundador (14-dic-2026): plaza liberada · pago · invitación · bono que caduca.

/** Días antes de caducar en los que un bono o una recuperación se avisan. */
export const DIAS_AVISO_BONO = 7;
/** A partir de cuántas horas antes, su clase pide tener a mano el QR. */
export const HORAS_AVISO_QR = 3;
export const MAX_AVISOS = 3;

export type AvisoInicio =
  | { tipo: 'plaza'; claseId: string }
  | { tipo: 'qr'; claseId: string }
  | { tipo: 'recuperacion'; dias: number; cuantas: number }
  | { tipo: 'espera'; claseId: string; porAprobar?: boolean }
  | { tipo: 'pago' }
  | { tipo: 'invitacion'; claseId: string; nombre: string }
  | { tipo: 'bono'; dias: number; quedan: number };

export function elegirAvisos({ hoy, ahoraMs, reservas, clasesFuturas, hayQuePagar, invitaciones = [], bono, recuperaciones, proxima }: {
  hoy: string;
  ahoraMs: number;
  reservas: readonly { claseId: string; estado: string; ofertaExpiraEn?: string | null; porAprobar?: boolean }[];
  /** Ids de las clases que aún no han empezado. */
  clasesFuturas: ReadonlySet<string>;
  hayQuePagar: boolean;
  invitaciones?: readonly { sesionId: string; nombre: string; mia: boolean; estado: string }[];
  /** El bono que se gasta primero, solo si no tiene cuota. */
  bono: { expiraEn: string | null; quedan: number } | null;
  recuperaciones?: { disponibles: number; proximaCaducidad: string | null } | null;
  /** Su próxima clase confirmada. */
  proxima?: { claseId: string; inicio: string } | null;
}): AvisoInicio[] {
  const dentroDePlazo = (fecha: string | null | undefined) => {
    if (!fecha) return null;
    const dias = Math.round((Date.parse(`${fecha.slice(0, 10)}T12:00:00Z`) - Date.parse(`${hoy}T12:00:00Z`)) / 86_400_000);
    return dias >= 0 && dias <= DIAS_AVISO_BONO ? dias : null;
  };
  const avisos: AvisoInicio[] = [];
  const plaza = reservas.find((r) => r.estado === 'en-espera' && !!r.ofertaExpiraEn && Date.parse(r.ofertaExpiraEn) > ahoraMs);
  if (plaza) avisos.push({ tipo: 'plaza', claseId: plaza.claseId });
  if (proxima && Date.parse(proxima.inicio) - ahoraMs <= HORAS_AVISO_QR * 3_600_000) avisos.push({ tipo: 'qr', claseId: proxima.claseId });
  if (hayQuePagar) avisos.push({ tipo: 'pago' });
  const inv = invitaciones.find((i) => !i.mia && i.estado === 'enviada' && clasesFuturas.has(i.sesionId)
    && !reservas.some((r) => r.claseId === i.sesionId && r.estado !== 'cancelada'));
  if (inv) avisos.push({ tipo: 'invitacion', claseId: inv.sesionId, nombre: inv.nombre });
  const diasRecup = recuperaciones && recuperaciones.disponibles > 0 ? dentroDePlazo(recuperaciones.proximaCaducidad) : null;
  if (diasRecup !== null) avisos.push({ tipo: 'recuperacion', dias: diasRecup, cuantas: recuperaciones!.disponibles });
  const diasBono = bono && bono.quedan > 0 ? dentroDePlazo(bono.expiraEn) : null;
  if (diasBono !== null) avisos.push({ tipo: 'bono', dias: diasBono, quedan: bono!.quedan });
  const espera = reservas.find((r) => r.estado === 'en-espera' && r !== plaza && clasesFuturas.has(r.claseId));
  if (espera) avisos.push({ tipo: 'espera', claseId: espera.claseId, ...(espera.porAprobar ? { porAprobar: true } : {}) });
  return avisos.slice(0, MAX_AVISOS);
}
