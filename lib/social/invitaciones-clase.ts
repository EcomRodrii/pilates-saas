// Estado de una invitación a clase. «Se apunta» sale de las reservas, no se guarda. Puro.

export type EstadoInvitacion = 'enviada' | 'apuntada' | 'no_puede';

export interface FilaInvitacion {
  id: string; sesion_id: string; de_socio_id: string; para_socio_id: string; declinada_en: string | null;
}

export interface Invitacion {
  id: string; sesionId: string;
  /** La otra persona. */
  socioId: string;
  nombre: string;
  /** La he mandado yo. */
  mia: boolean;
  estado: EstadoInvitacion;
}

export const claveApuntada = (sesionId: string, socioId: string) => `${sesionId}|${socioId}`;

/** Solo entre amigas vigentes: quitar o bloquear a alguien hace desaparecer sus invitaciones. */
export function invitacionesVisibles(
  filas: readonly FilaInvitacion[], yo: string, amigas: ReadonlyMap<string, string>, apuntadas: ReadonlySet<string>,
): Invitacion[] {
  return filas.flatMap((f) => {
    const mia = f.de_socio_id === yo;
    const otra = mia ? f.para_socio_id : f.de_socio_id;
    const nombre = amigas.get(otra);
    if (nombre === undefined) return [];
    const estado: EstadoInvitacion = apuntadas.has(claveApuntada(f.sesion_id, f.para_socio_id)) ? 'apuntada'
      : f.declinada_en ? 'no_puede' : 'enviada';
    return [{ id: f.id, sesionId: f.sesion_id, socioId: otra, nombre, mia, estado }];
  });
}
