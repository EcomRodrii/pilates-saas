// La Bandeja de la app global: de cada estudio, el último mensaje de la alumna
// con él, cuándo fue y si hay algo sin leer. Mismo resumen que la lista de la
// app del estudio (GET /api/public/mensajeria/conversaciones), de todas a la vez.

import {
  instantesUltimoMensaje, resumirConversaciones,
  type FilaLectura, type FilaUltimoMensaje,
} from './resumen.ts';
import type { getSupabaseAdmin } from '../db/supabase-admin.ts';

export interface MensajeDeEstudio {
  slug: string;
  texto: string;
  en: string;
  sinLeer: boolean;
}

interface FilaParticipacion { conversacion_id: string; socio_id: string; leido_hasta: string }
interface FilaConversacion { id: string; studio_id: string; tipo: string; creado_en: string; ultimo_mensaje_en: string }
type Socia = { id: string; studio_id: string };

export function mensajesPorEstudio(
  socias: readonly Socia[],
  slugs: ReadonlyMap<string, string | null>,
  participaciones: readonly FilaParticipacion[],
  conversaciones: readonly FilaConversacion[],
  ultimos: FilaUltimoMensaje[],
  userId: string,
): MensajeDeEstudio[] {
  const estudioDeSocia = new Map(socias.map((s) => [s.id, s.studio_id]));
  // Suya = participa con SU ficha de ESE estudio. La marca es la de esa fila,
  // tenga la cuenta que tenga (puede haber borrado la suya y vuelto con otra).
  const lecturas: FilaLectura[] = [];
  const suyas = conversaciones.filter((c) => {
    const p = participaciones.find((x) => x.conversacion_id === c.id && estudioDeSocia.get(x.socio_id) === c.studio_id);
    if (p) lecturas.push({ conversacion_id: c.id, auth_user_id: userId, leido_hasta: p.leido_hasta });
    return !!p;
  });
  const porSlug = new Map<string, MensajeDeEstudio>();
  for (const c of resumirConversaciones([...suyas], ultimos, lecturas, userId, 'alumna', { ocultarRetirados: true })) {
    const slug = slugs.get(c.studio_id);
    if (!slug || c.ultimo_cuerpo === null) continue;
    const texto = c.ultimo_cuerpo.replace(/\s+/g, ' ').trim().slice(0, 160);
    const fila: MensajeDeEstudio = {
      slug,
      texto: c.ultimo_remitente_auth_user_id === userId && !c.ultimo_oculto ? `Tú: ${texto}` : texto,
      en: c.ultimo_mensaje_en,
      sinLeer: c.sin_leer,
    };
    const previa = porSlug.get(slug);
    const masNueva = !previa || Date.parse(previa.en) < Date.parse(fila.en) ? fila : previa;
    porSlug.set(slug, { ...masNueva, sinLeer: fila.sinLeer || !!previa?.sinLeer });
  }
  return [...porSlug.values()];
}

/**
 * Con service-role: la RLS no protege nada de esto. `socias` tienen que ser SOLO
 * las fichas ya vinculadas a la cuenta del JWT, nunca las unidas por email.
 */
export async function bandejaDeLaCuenta(
  admin: NonNullable<ReturnType<typeof getSupabaseAdmin>>,
  userId: string,
  socias: readonly Socia[],
  slugs: ReadonlyMap<string, string | null>,
): Promise<MensajeDeEstudio[]> {
  if (socias.length === 0) return [];
  const p = await admin.from('conversacion_participantes')
    .select('conversacion_id, socio_id, leido_hasta').in('socio_id', socias.map((s) => s.id));
  if (p.error) throw p.error;
  const participaciones = (p.data ?? []) as FilaParticipacion[];
  if (participaciones.length === 0) return [];
  const c = await admin.from('conversaciones')
    .select('id, studio_id, tipo, creado_en, ultimo_mensaje_en')
    .in('id', participaciones.map((x) => x.conversacion_id))
    .in('studio_id', socias.map((s) => s.studio_id))
    .order('ultimo_mensaje_en', { ascending: false }).limit(200);
  if (c.error) throw c.error;
  const conversaciones = (c.data ?? []) as FilaConversacion[];
  if (conversaciones.length === 0) return [];
  const m = await admin.from('mensajes')
    .select('conversacion_id, cuerpo, remitente_auth_user_id, creado_en, oculto_en')
    .in('conversacion_id', conversaciones.map((x) => x.id))
    .in('creado_en', instantesUltimoMensaje(conversaciones));
  if (m.error) throw m.error;
  return mensajesPorEstudio(socias, slugs, participaciones, conversaciones, (m.data ?? []) as FilaUltimoMensaje[], userId);
}
