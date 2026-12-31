// Los archivos de Bio (bucket público `bio-media`, carpeta del estudio): un archivo que ya no usa ni el borrador ni
// lo publicado se borra, para que su URL deje de responder. Solo se lista y se borra dentro de `<studioId>/`: nada
// compartido (logo, fotos de clases) vive ahí. Sin `@/` ni `server-only`: lo ejecutan `node --test` y la purga.

import type { SupabaseClient } from '@supabase/supabase-js';
import { BUCKET_BIO, carpetaBio } from './documento.ts';

type Fila = { borrador?: unknown; publicado?: unknown } | null;

/** Los nombres de archivo que citan el borrador o lo publicado. */
export function archivosCitados(fila: Fila, base: string): Set<string> {
  const texto = JSON.stringify([fila?.borrador ?? null, fila?.publicado ?? null]);
  return new Set(texto.split(base).slice(1).map((t) => t.split(/["?#\\]/)[0]!));
}

async function listar(admin: SupabaseClient, studioId: string) {
  const todos: { name: string; id?: string | null; created_at?: string | null }[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await admin.storage.from(BUCKET_BIO).list(studioId, { limit: 1000, offset });
    // Sin la migración no hay bucket, y por tanto nada que borrar.
    if (error && /bucket not found/i.test(error.message)) return todos;
    if (error) throw new Error(`listando ${BUCKET_BIO}: ${error.message}`);
    todos.push(...(data ?? []));
    if ((data?.length ?? 0) < 1000) return todos;
  }
}

async function borrar(admin: SupabaseClient, studioId: string, nombres: string[]) {
  for (let i = 0; i < nombres.length; i += 100) {
    const { error } = await admin.storage.from(BUCKET_BIO).remove(nombres.slice(i, i + 100).map((n) => `${studioId}/${n}`));
    if (error) throw new Error(`borrando ${BUCKET_BIO}: ${error.message}`);
  }
}

/** Los archivos que hay ahora en la carpeta del estudio. */
export async function nombresBio(admin: SupabaseClient, studioId: string): Promise<string[]> {
  return (await listar(admin, studioId)).filter((o) => o.id).map((o) => o.name);
}

/**
 * Tras guardar: fuera todo lo que no citan ni el borrador ni lo publicado. Primero se lista y después se lee, para no
 * llevarse lo que se suba a partir de ahí. A quien tenga algo subido y sin guardar, su guardado le dirá que falta.
 */
export async function limpiarArchivosBio(admin: SupabaseClient, studioId: string, supabaseUrl: string): Promise<void> {
  const nombres = await nombresBio(admin, studioId);
  const { data, error } = await admin.from('studio_bio').select('borrador, publicado').eq('studio_id', studioId).maybeSingle();
  if (error) throw new Error(error.message);
  const citados = archivosCitados(data, carpetaBio(supabaseUrl, studioId));
  await borrar(admin, studioId, nombres.filter((n) => !citados.has(n)));
}

/** Supresión del estudio: fuera la página y todos sus archivos. La fila de `studios` se conserva, así que no hay cascada. */
export async function borrarBioDelEstudio(admin: SupabaseClient, studioId: string): Promise<number> {
  const { error } = await admin.from('studio_bio').delete().eq('studio_id', studioId);
  // La purga ya corre en producción y la tabla puede no existir todavía.
  if (error && !['42P01', 'PGRST205'].includes(error.code)) throw new Error(`borrando studio_bio: ${error.message}`);
  const nombres = await nombresBio(admin, studioId);
  await borrar(admin, studioId, nombres);
  return nombres.length;
}
