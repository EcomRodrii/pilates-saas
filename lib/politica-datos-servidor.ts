import 'server-only';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { COLUMNAS_POLITICA, POLITICA_POR_DEFECTO, POLITICA_SI_FALLA_LA_LECTURA, politicaDeFila, type PoliticaDatos } from '@/lib/politica-datos';

/** Lee la política del estudio (servidor). Error de lectura → cierra IA y salud. */
export async function leerPoliticaEstudio(studioId: string): Promise<PoliticaDatos> {
  const admin = getSupabaseAdmin();
  if (!admin) return POLITICA_SI_FALLA_LA_LECTURA;
  const { data, error } = await admin.from('studios').select(COLUMNAS_POLITICA).eq('id', studioId).maybeSingle();
  if (error) return POLITICA_SI_FALLA_LA_LECTURA;
  return data ? politicaDeFila(data as Record<string, unknown>) : POLITICA_POR_DEFECTO;
}
