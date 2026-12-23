// ─────────────────────────────────────────────────────────────────────────────
// Invitación a reseñar Tentare: cuándo se enseña y qué se apunta. Lógica pura.
//
// ⚠️ A quién se pregunta depende SOLO del uso. Aquí no entran la nota privada, los tickets,
// los premios antiguos ni lo que paga: quien va descontento recibe lo mismo, el mismo día.
// La elección la hace `resenas_saas_invitar_elegibles` (SQL) con estos umbrales.
//
// Una invitación y un recordatorio, nunca más:
//   · cada una se queda a la vista unos días desde que se VE por primera vez (recargar o volver a
//     entrar no la repite ni la cuenta otra vez);
//   · «Ahora no» la quita ya y deja el recordatorio para dentro de un mes;
//   · «No volver a preguntar» o abrir una plataforma la terminan para siempre.
// ─────────────────────────────────────────────────────────────────────────────

/** Mínimos de uso. «Días con reservas» descarta una importación hecha en una tarde. */
export const RESENA_MINIMOS = { diasDeUso: 21, reservas: 10, diasConReservas: 5 } as const;
export const RESENA_DIAS_VISIBLE = 7;
export const RESENA_DIAS_HASTA_RECORDATORIO = 30;

export type FaseInvitacion = 'INVITACION' | 'RECORDATORIO';
export type AccionInvitacion = 'mostrada' | 'ahora-no' | 'no-volver' | 'abrir';
export type OrigenClic = 'invitacion' | 'ayuda';

export interface FilaInvitacion {
  elegible_en: string | null;
  mostrada_en: string | null;
  recordatorio_en: string | null;
  pospuesta_en: string | null;
  baja_en: string | null;
  clic_en: string | null;
  clic_plataforma: string | null;
  clic_origen: string | null;
}

const MS_DIA = 86_400_000;
const diasDesde = (iso: string, ahora: Date) => (ahora.getTime() - new Date(iso).getTime()) / MS_DIA;

/** Qué toca enseñar ahora, o `null`. */
export function faseInvitacion(f: FilaInvitacion, ahora: Date = new Date()): FaseInvitacion | null {
  if (!f.elegible_en || f.baja_en || f.clic_en) return null;
  if (f.recordatorio_en) {
    if (f.pospuesta_en && new Date(f.pospuesta_en) >= new Date(f.recordatorio_en)) return null;
    return diasDesde(f.recordatorio_en, ahora) < RESENA_DIAS_VISIBLE ? 'RECORDATORIO' : null;
  }
  if (!f.mostrada_en) return 'INVITACION';
  if (!f.pospuesta_en && diasDesde(f.mostrada_en, ahora) < RESENA_DIAS_VISIBLE) return 'INVITACION';
  return diasDesde(f.pospuesta_en ?? f.mostrada_en, ahora) >= RESENA_DIAS_HASTA_RECORDATORIO ? 'RECORDATORIO' : null;
}

/** Lo que hay que guardar por una acción, o `null` si ya no cambia nada (doble toque, otra pestaña). */
export function cambiosPorAccion(
  f: FilaInvitacion,
  accion: AccionInvitacion,
  ahora: Date = new Date(),
  clic?: { plataforma: string; origen: OrigenClic },
): Partial<FilaInvitacion> | null {
  const iso = ahora.toISOString();
  const fase = faseInvitacion(f, ahora);
  // Responder implica haberla visto, aunque el aviso de «mostrada» se perdiera por el camino.
  const vista: Partial<FilaInvitacion> = fase === 'INVITACION' && !f.mostrada_en ? { mostrada_en: iso }
    : fase === 'RECORDATORIO' && !f.recordatorio_en ? { recordatorio_en: iso } : {};

  switch (accion) {
    case 'mostrada': return Object.keys(vista).length ? vista : null;
    case 'ahora-no': return fase ? { ...vista, pospuesta_en: iso } : null;
    case 'no-volver': return f.baja_en ? null : { ...vista, baja_en: iso };
    case 'abrir':
      if (!clic || f.clic_en) return null;
      return { ...(clic.origen === 'invitacion' ? vista : {}), clic_en: iso, clic_plataforma: clic.plataforma, clic_origen: clic.origen };
  }
}

export type EstadoEmbudo = 'POR_MOSTRAR' | 'A_LA_VISTA' | 'ESPERA_RECORDATORIO' | 'CLIC' | 'BAJA' | 'RECHAZADA' | 'IGNORADA';

/** En qué quedó la invitación de una persona, para el embudo de /interno. Cada una está en UN solo estado. */
export function estadoEmbudo(f: FilaInvitacion, ahora: Date = new Date()): EstadoEmbudo {
  if (f.clic_en) return 'CLIC';
  if (f.baja_en) return 'BAJA';
  if (!f.mostrada_en) return 'POR_MOSTRAR';
  const fase = faseInvitacion(f, ahora);
  if (f.recordatorio_en) {
    if (fase) return 'A_LA_VISTA';
    return f.pospuesta_en && new Date(f.pospuesta_en) >= new Date(f.recordatorio_en) ? 'RECHAZADA' : 'IGNORADA';
  }
  return fase === 'INVITACION' ? 'A_LA_VISTA' : 'ESPERA_RECORDATORIO';
}
