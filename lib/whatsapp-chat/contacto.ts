// Quién escribe, en la forma mínima que Tentare guarda: una referencia por estudio (`contacto_ref`), nunca el nombre de
// perfil ni el texto. PURO (sin base de datos ni red).
//
// Meta identifica a una persona de dos maneras: su teléfono (`wa_id`/`from`) y, desde 2026, su BSUID (identificador por
// negocio; puede llegar SIN teléfono si la persona usa nombre de usuario). Los nombres exactos de los campos del BSUID en el
// webhook (`contacts[].user_id`, `messages[].from_user_id`) están pendientes de comprobar con una cuenta real (ver
// docs/WHATSAPP-RESERVAS.md): se aceptan las dos formas y, si no hay ninguna, el mensaje se descarta sin contestar.
import { telefonoE164 } from '../decision/mensajes-socia.ts';

export interface ContactoWebhook { wa_id?: string; user_id?: string; profile?: { name?: string } }
export interface MensajeConIdentidad {
  from?: string;
  from_user_id?: string;
  user_id?: string;
}

export interface Contacto {
  /** `tel:+34…` o `bsuid:…`: la clave de la conversación y de la identidad dentro de UN estudio. */
  ref: string;
  /** E.164 con «+», si Meta lo dio. */
  telefono: string | null;
  bsuid: string | null;
  /** A quién se contesta: el teléfono si lo hay, si no el BSUID (`enviarWhatsApp*` entiende las dos). */
  destino: string;
}

export const BSUID_VALIDO = /^[A-Za-z0-9._:-]{4,120}$/;

export const refTelefono = (e164: string) => `tel:${e164}`;
export const refBsuid = (id: string) => `bsuid:${id}`;

export function contactoDeMensaje(m: MensajeConIdentidad, contactos: ContactoWebhook[] | undefined): Contacto | null {
  const telefono = m.from ? telefonoE164(m.from) : null;
  const porTel = telefono ? contactos?.find((c) => c.wa_id && telefonoE164(c.wa_id) === telefono) : undefined;
  const crudo = (m.from_user_id ?? m.user_id ?? porTel?.user_id ?? (contactos?.length === 1 && !contactos[0].wa_id ? contactos[0].user_id : undefined) ?? '').trim();
  const bsuid = BSUID_VALIDO.test(crudo) ? crudo : null;
  if (telefono) return { ref: refTelefono(telefono), telefono, bsuid, destino: telefono };
  if (bsuid) return { ref: refBsuid(bsuid), telefono: null, bsuid, destino: refBsuid(bsuid) };
  return null;
}

/** Las referencias con las que se puede buscar a esta persona: primero el BSUID (estable por negocio), luego el teléfono. */
export function refsDeBusqueda(c: Contacto): string[] {
  return [c.bsuid ? refBsuid(c.bsuid) : null, c.telefono ? refTelefono(c.telefono) : null].filter((x): x is string => !!x);
}

/**
 * Los vínculos que valen solos: los que la persona confirmó con su cuenta. El que salió de «el teléfono está en una sola
 * ficha» se comprueba contra las fichas en CADA mensaje: un número mal apuntado o que cambia de dueño no puede seguir
 * enseñando las reservas de otra persona cuando el estudio ya lo ha corregido.
 */
export const vinculosFiables = <T extends { origen?: unknown }>(filas: readonly T[]): T[] =>
  filas.filter((f) => f.origen === 'vinculacion');

/** El aviso de sistema de Meta por cambio de número o de identificador (BSUID). Ver docs/WHATSAPP-RESERVAS.md. */
export interface MensajeSistema {
  from?: string;
  type?: string;
  system?: { type?: string; wa_id?: string; user_id?: string; previous_user_id?: string };
}

/**
 * Las referencias cuya confirmación deja de valer con ese aviso: todas las que nombra, las de antes y las de ahora (volver a
 * confirmar es un toque). Vacío si el mensaje no es uno de esos dos avisos.
 */
export function refsAnuladasPorAviso(m: MensajeSistema): string[] {
  if (m.type !== 'system' || (m.system?.type !== 'user_changed_number' && m.system?.type !== 'user_changed_user_id')) return [];
  const telefonos = [m.from, m.system.wa_id].map((t) => (t ? telefonoE164(t) : null)).filter((t): t is string => !!t).map(refTelefono);
  const bsuids = [m.system.previous_user_id, m.system.user_id].filter((b): b is string => !!b && BSUID_VALIDO.test(b)).map(refBsuid);
  return [...new Set([...telefonos, ...bsuids])];
}

/** «baja» o «desvincular», sin más: la persona retira la unión de su WhatsApp con su ficha. */
export const esBaja = (texto: string | undefined): boolean => /^\s*(baja|desvincular)\s*[.!]?\s*$/i.test(texto ?? '');
