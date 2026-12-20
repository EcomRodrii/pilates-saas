import { requireSupabaseAdmin } from '@/lib/db/supabase-admin';
import { rebotesDeEmails } from '@/lib/emails/rebotes-consulta';
import { normalizarEmail } from '@/lib/emails/rebotes';

/**
 * Qué socias tienen la dirección rota, devuelto como IDs internos y NO como direcciones: lo que devuelve un
 * `step.run` lo guarda Inngest (EE. UU.) y una lista de emails son datos personales. Quien llama reconstruye el
 * conjunto de direcciones fuera del paso con las fichas que ya tiene.
 */
export async function idsConEmailRoto(socias: readonly { id: string; email?: string | null }[]): Promise<string[]> {
  if (!socias.length) return [];
  const rotos = await rebotesDeEmails(requireSupabaseAdmin(), socias.map(s => s.email));
  return socias.filter(s => !!s.email && s.email.trim() !== '' && rotos.has(normalizarEmail(s.email))).map(s => s.id);
}

/** Las direcciones (normalizadas) de las socias cuyo id está en `ids`. Se calcula fuera del paso. */
export function emailsDeIds(socias: readonly { id: string; email?: string | null }[], ids: readonly string[]): Set<string> {
  const rotas = new Set(ids);
  return new Set(socias.filter(s => rotas.has(s.id) && !!s.email).map(s => normalizarEmail(s.email as string)));
}
