// Los archivos de Bio. `bio-borrador` (privado) recibe lo que sube el estudio; `bio-media` (público) solo copias
// hechas al publicar, con un nombre nuevo cada vez. Así lo que se retira de publicado no vuelve a citarse nunca y
// borrarlo no compite con ningún guardado. Sin `@/` ni `server-only`: lo ejecutan `node --test` y la purga.

import type { SupabaseClient } from '@supabase/supabase-js';
import { archivosDe, BUCKET_BIO, BUCKET_BORRADOR, leerDocumentoBio } from './documento.ts';

/** Edad mínima de un archivo que nadie cita para que la limpieza lo borre: una publicación o un guardado en curso
 *  tardan segundos. */
export const PLAZO_PUBLICO_MS = 60 * 60_000;
export const PLAZO_BORRADOR_MS = 24 * 60 * 60_000;

/** Identificador de una publicación, con su hora delante: la edad de una copia no depende de la fecha que le ponga
 *  Storage al copiar. Tiene forma de UUID. */
export function idPublicacion(ahora = Date.now()): string {
  const hora = ahora.toString(16).padStart(12, '0');
  return `${hora.slice(0, 8)}-${hora.slice(8)}-${crypto.randomUUID().slice(14)}`;
}
const horaDePublicacion = (nombre: string) => {
  const m = /^([0-9a-f]{8})-([0-9a-f]{4})-[0-9a-f-]+__/.exec(nombre);
  return m ? parseInt(m[1]! + m[2]!, 16) : null;
};

type Objeto = { name: string; id?: string | null; created_at?: string | null };

async function listar(admin: SupabaseClient, bucket: string, carpeta: string): Promise<Objeto[]> {
  const todos: Objeto[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await admin.storage.from(bucket).list(carpeta, { limit: 1000, offset });
    // Sin la migración no hay bucket, y por tanto nada que borrar.
    if (error && /bucket not found/i.test(error.message)) return todos;
    if (error) throw new Error(`listando ${bucket}: ${error.message}`);
    todos.push(...(data ?? []));
    if ((data?.length ?? 0) < 1000) return todos;
  }
}

/** Nombre → fecha de subida de los archivos en borrador del estudio. */
export async function borradorSubido(admin: SupabaseClient, studioId: string): Promise<Map<string, number>> {
  const objetos = (await listar(admin, BUCKET_BORRADOR, studioId)).filter((o) => o.id);
  return new Map(objetos.map((o) => [o.name, Date.parse(o.created_at ?? '')]));
}

/** Los archivos (no subcarpetas) de la carpeta del estudio. */
export async function nombresBio(admin: SupabaseClient, bucket: string, studioId: string): Promise<string[]> {
  return (await listar(admin, bucket, studioId)).filter((o) => o.id).map((o) => o.name);
}

export async function borrarDe(admin: SupabaseClient, bucket: string, studioId: string, nombres: string[]): Promise<void> {
  for (let i = 0; i < nombres.length; i += 100) {
    const { error } = await admin.storage.from(bucket).remove(nombres.slice(i, i + 100).map((n) => `${studioId}/${n}`));
    if (error) throw new Error(`borrando ${bucket}: ${error.message}`);
  }
}

/**
 * La limpieza programada, sin depender de que nadie vuelva a guardar: recoge lo que dejó un borrado fallido, una
 * pestaña cerrada o una publicación a medias. Primero lista y después lee. Un estudio que falla no frena a los demás.
 */
export async function barrerBio(admin: SupabaseClient, ahora = Date.now()): Promise<{ borrados: number; errores: number }> {
  const resumen = { borrados: 0, errores: 0 };
  const tareas: { bucket: string; columna: string; plazo: number; studioId: string }[] = [];
  for (const [bucket, columna, plazo] of [[BUCKET_BIO, 'publicado', PLAZO_PUBLICO_MS], [BUCKET_BORRADOR, 'borrador', PLAZO_BORRADOR_MS]] as const) {
    for (const o of await listar(admin, bucket, '')) if (!o.id) tareas.push({ bucket, columna, plazo, studioId: o.name });
  }
  // En orden aleatorio: si una pasada se corta por tiempo, la siguiente no se queda otra vez sin los mismos.
  tareas.sort(() => Math.random() - 0.5);
  for (const { bucket, columna, plazo, studioId } of tareas) {
    try {
      const objetos = await listar(admin, bucket, studioId);
      const { data, error } = await admin.from('studio_bio').select('borrador, publicado').eq('studio_id', studioId).maybeSingle();
      if (error) throw new Error(error.message);
      const citados = new Set(archivosDe(leerDocumentoBio((data as Record<string, unknown> | null)?.[columna])));
      // Sin fecha no se sabe su edad: se queda.
      const sobran = objetos
        .filter((o) => o.id && !citados.has(o.name) && ahora - (horaDePublicacion(o.name) ?? Date.parse(o.created_at ?? '')) > plazo)
        .map((o) => o.name);
      await borrarDe(admin, bucket, studioId, sobran);
      resumen.borrados += sobran.length;
    } catch (e) {
      console.error('[bio:barrer]', bucket, e instanceof Error ? e.message : e);
      resumen.errores++;
    }
  }
  return resumen;
}

/** Supresión del estudio: fuera la página y todos sus archivos. La fila de `studios` se conserva, así que no hay cascada. */
export async function borrarBioDelEstudio(admin: SupabaseClient, studioId: string): Promise<number> {
  const { error } = await admin.from('studio_bio').delete().eq('studio_id', studioId);
  // La purga ya corre en producción y la tabla puede no existir todavía.
  if (error && !['42P01', 'PGRST205'].includes(error.code)) throw new Error(`borrando studio_bio: ${error.message}`);
  let total = 0;
  for (const bucket of [BUCKET_BIO, BUCKET_BORRADOR]) {
    const nombres = await nombresBio(admin, bucket, studioId);
    await borrarDe(admin, bucket, studioId, nombres);
    total += nombres.length;
  }
  return total;
}
