// La constancia de envíos de valoración lleva el id de la clienta y se borra al suprimirla. Si ese borrado falla, la
// supresión NO está terminada: queda un pendiente propio en `supresiones.terceros_pendientes` hasta que la base
// confirme el borrado, lo reintenten la ruta de eliminar o el barrido periódico.
import * as Sentry from '@sentry/nextjs';
import type { SupabaseClient } from '@supabase/supabase-js';
import { purgarEnviosDeSocias } from '@/lib/valoraciones/marcador-envio';
import { clavePendiente, escribirPendientes } from './pendientes-supresion.ts';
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
 * Anota el pendiente ANTES de purgar, junto a lo que se va a borrar fuera (`resto`): si se corta a medias o la purga
 * falla, no se pierde. Nunca quita nada de lo anotado. `anotado: false` = no se puede dar por hecha.
 */
export async function purgarConstanciaAnotando(
  admin: SupabaseClient, studioId: string, socioId: string, resto: TerceroPendiente[],
): Promise<{ envios: TerceroPendiente | null; anotado: boolean }> {
  const marca = pendienteConstancia(socioId);
  const lista = await escribirPendientes(admin, studioId, socioId, actual => {
    const ya = new Set(actual.map(clavePendiente));
    return [
      ...actual.filter(p => !esConstancia(p)),
      ...resto.filter(p => !esConstancia(p) && !ya.has(clavePendiente(p))),
      marca,
    ];
  });
  return { envios: await purgarConstancia(admin, socioId), anotado: lista !== null };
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
    // Sobre lo que haya al guardar: una pasada de la ruta a la vez no se pisa. Sin nada más pendiente tras una
    // pasada completa queda comprobada y la solicitud se puede cerrar.
    const lista = await escribirPendientes(admin, fila.studio_id as string, fila.socio_id as string,
      actual => actual.filter(p => !esConstancia(p)),
      queda => (queda.length === 0 && fila.terceros_revisados_en ? { terceros_verificados_en: new Date().toISOString() } : {}));
    if (lista) cerradas++; else siguen++;
  }
  // Pasada cortada (la base la dejó sin revisar): si fallaron a la vez la purga y su anotación no hay constancia que
  // reintentar. Se purga igualmente; solo se anota si vuelve a fallar. No la da por verificada.
  const cortadas = await admin
    .from('supresiones')
    .select('studio_id, socio_id, terceros_pendientes')
    .is('terceros_revisados_en', null)
    .contains('terceros_pendientes', JSON.stringify([{ tercero: 'stripe_customer', ref: '' }]))
    .order('ejecutada_en', { ascending: false })
    .limit(100);
  if (cortadas.error) throw new Error(cortadas.error.message);
  for (const fila of cortadas.data ?? []) {
    if ((fila.terceros_pendientes as TerceroPendiente[]).some(esConstancia)) continue;
    const envios = await purgarConstancia(admin, fila.socio_id as string);
    if (!envios) continue;
    siguen++;
    await escribirPendientes(admin, fila.studio_id as string, fila.socio_id as string,
      actual => [...actual.filter(p => !esConstancia(p)), envios]);
  }
  return { cerradas, siguen };
}
