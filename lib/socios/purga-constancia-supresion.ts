// La constancia de envíos de valoración lleva el id de la clienta y se borra al suprimirla. Si ese borrado falla, la
// supresión NO está terminada: queda un pendiente propio en `supresiones.terceros_pendientes` hasta que la base
// confirme el borrado, lo reintenten la ruta de eliminar o el barrido periódico.
import * as Sentry from '@sentry/nextjs';
import type { SupabaseClient } from '@supabase/supabase-js';
import { purgarEnviosDeSocias } from '@/lib/valoraciones/marcador-envio';
import type { TerceroPendiente } from './terceros-supresion.ts';

export const esConstancia = (p: { tercero?: unknown }) => p.tercero === 'constancia_envios';

export const pendienteConstancia = (socioId: string): TerceroPendiente => ({
  tercero: 'constancia_envios', ref: socioId,
  motivo: 'Sin confirmar el borrado del registro de sus envíos', en: new Date().toISOString(),
});

/** `null` solo si la base confirma el borrado. Nunca lanza. */
export async function purgarConstancia(admin: SupabaseClient, socioId: string): Promise<TerceroPendiente | null> {
  try {
    await purgarEnviosDeSocias(admin, [socioId]);
    return null;
  } catch (e) {
    console.error('[supresion] no se pudo purgar la constancia de envíos', e);
    Sentry.captureException(e, { tags: { area: 'rgpd', tipo: 'purga-constancia-envios' } });
    return pendienteConstancia(socioId);
  }
}

/**
 * Anota el pendiente ANTES de purgar, junto a lo que ya había (`resto`): si se corta a medias o la purga falla, no se
 * pierde. Solo escribe la lista; quien llama guarda el resultado final. Devuelve lo que devuelva la purga.
 */
export async function purgarConstanciaAnotando(
  admin: SupabaseClient, studioId: string, socioId: string, resto: TerceroPendiente[],
): Promise<TerceroPendiente | null> {
  const { error } = await admin.from('supresiones')
    .update({ terceros_pendientes: [...resto.filter(p => !esConstancia(p)), pendienteConstancia(socioId)] })
    .eq('studio_id', studioId).eq('socio_id', socioId);
  if (error) console.error('[supresion] no se pudo anotar la purga pendiente', error);
  return purgarConstancia(admin, socioId);
}

/** Barrido: repite las purgas que quedaron anotadas y quita la anotación solo cuando el borrado se confirma. */
export async function reintentarPurgasConstancia(admin: SupabaseClient): Promise<{ cerradas: number; siguen: number }> {
  const { data, error } = await admin
    .from('supresiones')
    .select('studio_id, socio_id, terceros_pendientes, terceros_revisados_en')
    .contains('terceros_pendientes', JSON.stringify([{ tercero: 'constancia_envios' }]))
    .limit(100);
  if (error) throw new Error(error.message);

  let cerradas = 0;
  let siguen = 0;
  for (const fila of data ?? []) {
    if (await purgarConstancia(admin, fila.socio_id as string)) { siguen++; continue; }
    const antes = fila.terceros_pendientes as TerceroPendiente[];
    const resto = antes.filter(p => !esConstancia(p));
    // Solo si la lista sigue como se leyó: una pasada de la ruta a la vez no se pisa.
    const { data: guardada, error: errGuardar } = await admin
      .from('supresiones')
      // Sin nada más pendiente tras una pasada completa, queda comprobada y la solicitud se puede cerrar.
      .update({
        terceros_pendientes: resto,
        ...(resto.length === 0 && fila.terceros_revisados_en ? { terceros_verificados_en: new Date().toISOString() } : {}),
      })
      .eq('studio_id', fila.studio_id as string)
      .eq('socio_id', fila.socio_id as string)
      .eq('terceros_pendientes', JSON.stringify(antes))
      .select('socio_id');
    if (!errGuardar && guardada?.length) cerradas++; else siguen++;
  }
  return { cerradas, siguen };
}
