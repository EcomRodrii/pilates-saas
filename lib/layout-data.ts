// ═══════════════════════════════════════════════════════════════════════════
// Capa de datos de la configuración de menú (Fase 4 · menú por cadena)
// ═══════════════════════════════════════════════════════════════════════════
//
// El menú/home se configura POR CADENA, no por sede: una cadena multi-sede tiene
// UN solo menú, consistente en todas sus sedes (antes cada sede tenía su fila en
// studio_layout y el menú cambiaba al cambiar de sede activa, sin explicación).
//
// Alcance = cadena_id de la sede si la tiene, si no la propia sede. El layout de
// una cadena vive en cadenas.layout_config; el de un estudio suelto sigue en
// studio_layout.config (mismo formato). Lecturas service-role + React cache.

import { z } from 'zod';
import { cache } from 'react';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { invalidarCatalogoPublico } from '@/lib/cache/catalogo-estudio';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  resolveLayout,
  layoutConfigSchema,
  layoutDraftSchema,
  fusionarLayout,
  bloqueHomeSchema,
  type LayoutConfig,
  type LayoutDraft,
  DEFAULT_LAYOUT,
} from '@/lib/layout-schema';
import type { BloqueHome, PantallaId } from '@/lib/portal-home-bloques';
import { ocultosDeInicio } from '@/lib/modulos/menu-inicial';

// Dónde vive el layout de esta sede: en su cadena (compartido con las demás
// sedes) o en la propia sede si no pertenece a ninguna cadena.
type Alcance = { tipo: 'cadena'; id: string } | { tipo: 'estudio'; id: string; creadoEn: string | null };

async function alcanceDe(admin: SupabaseClient, studioId: string, estricto = false): Promise<Alcance> {
  const { data, error } = await admin
    .from('studios')
    .select('cadena_id, creado_en')
    .eq('id', studioId)
    .maybeSingle();
  if (estricto && error) throw new Error(`LAYOUT_LEER: ${error.message}`);
  return data?.cadena_id
    ? { tipo: 'cadena', id: data.cadena_id }
    : { tipo: 'estudio', id: studioId, creadoEn: (data?.creado_en as string | null | undefined) ?? null };
}

// `estricto`: para escribir. Sin él, un fallo de lectura cae a la config de fábrica (bien para pintar, fatal para guardar).
async function leerConfig(admin: SupabaseClient, alcance: Alcance, estricto = false): Promise<unknown> {
  if (alcance.tipo === 'cadena') {
    const { data, error } = await admin
      .from('cadenas')
      .select('layout_config')
      .eq('id', alcance.id)
      .maybeSingle();
    if (estricto && error) throw new Error(`LAYOUT_LEER: ${error.message}`);
    return data?.layout_config ?? null;
  }
  const { data, error } = await admin
    .from('studio_layout')
    .select('config')
    .eq('studio_id', alcance.id)
    .maybeSingle();
  if (estricto && error) throw new Error(`LAYOUT_LEER: ${error.message}`);
  return data?.config ?? null;
}

/**
 * El layout de este alcance, resuelto. Sin nada guardado, el de fábrica; y en un estudio nuevo, el
 * de fábrica con el menú corto (lib/modulos/menu-inicial.ts). Lo usan también las escrituras: la
 * primera, sea la que sea (posponer una tarjeta, un bloque de la app), deja guardado ese menú y no
 * el entero.
 */
async function leerLayout(admin: SupabaseClient, alcance: Alcance, estricto = false): Promise<ReturnType<typeof resolveLayout>> {
  const config = await leerConfig(admin, alcance, estricto);
  if (config === null && alcance.tipo === 'estudio') {
    const ocultos = ocultosDeInicio({ creadoEn: alcance.creadoEn });
    if (ocultos.length > 0) return { ...resolveLayout(null), ocultos };
  }
  return resolveLayout(config);
}

/** Config de menú de la sede (compartida por cadena). Fallback a default. */
export const getLayout = cache(async (studioId: string): Promise<LayoutConfig> => {
  const admin = getSupabaseAdmin();
  if (!admin || !studioId) return DEFAULT_LAYOUT;
  const alcance = await alcanceDe(admin, studioId);
  return await leerLayout(admin, alcance);
});

/**
 * Todas las sedes a las que afecta una escritura de este alcance.
 *
 * ⚠️ En una cadena la escritura es UNA sobre la cadena, pero el catálogo
 * público está cacheado POR SEDE: invalidar solo la sede desde la que se
 * publicó dejaría a las demás sirviendo el layout anterior. Es una consulta
 * más en una acción manual y rara (publicar), no en el camino de lectura.
 */
async function sedesDelAlcance(admin: SupabaseClient, alcance: Alcance): Promise<string[]> {
  if (alcance.tipo === 'estudio') return [alcance.id];
  const { data } = await admin.from('studios').select('id').eq('cadena_id', alcance.id);
  return (data ?? []).map((r) => (r as { id: string }).id);
}

/** Escribe la config final resuelta, en cadena o en la sede suelta según el alcance. */
async function escribirConfig(admin: SupabaseClient, alcance: Alcance, final: LayoutConfig): Promise<void> {
  if (alcance.tipo === 'cadena') {
    const { error } = await admin
      .from('cadenas')
      .update({ layout_config: final })
      .eq('id', alcance.id);
    if (error) throw new Error(`LAYOUT_GUARDAR: ${error.message}`);
  } else {
    const { error } = await admin
      .from('studio_layout')
      .upsert(
        { studio_id: alcance.id, config: final, actualizado_en: new Date().toISOString() },
        { onConflict: 'studio_id' },
      );
    if (error) throw new Error(`LAYOUT_GUARDAR: ${error.message}`);
  }
}

/**
 * Guarda (fusiona) un parche parcial de layout (owner). El merge evita que
 * guardar el MENÚ pise la config de la HOME y viceversa (son dos áreas del
 * editor que envían solo su parte). Valida con zod; lanza si inválida. En una
 * cadena escribe una sola vez, sobre la cadena: aplica a todas las sedes.
 *
 * No toca `bloques` — ese campo tiene su propio flujo borrador/publicado por
 * pantalla (guardarBloquesBorrador/publicarBloques más abajo), a diferencia
 * del resto de este esquema, que se aplica en vivo.
 */
export async function guardarLayout(studioId: string, parche: LayoutDraft): Promise<LayoutConfig> {
  const admin = getSupabaseAdmin();
  if (!admin) throw new Error('LAYOUT_SIN_ADMIN');
  const validado = layoutDraftSchema.parse(parche);

  const alcance = await alcanceDe(admin, studioId);
  const actual = await leerLayout(admin, alcance);

  // `bloques` se conserva siempre: ver fusionarLayout (lib/layout-schema.ts).
  const final = fusionarLayout(actual, validado);

  await escribirConfig(admin, alcance, final);
  // Se aplica en vivo (este esquema no tiene borrador), así que el catálogo
  // cacheado queda obsoleto en el mismo instante en que se escribe.
  invalidarCatalogoPublico(...(await sedesDelAlcance(admin, alcance)));
  return final;
}

/**
 * Pospone o descarta (o devuelve) una tarjeta del Inicio de UNA sede. Va en la misma
 * fila que el resto del layout (jsonb, sin migración); en una cadena, la clave lleva
 * el estudio, así que aparcar en una sede no la esconde en las demás.
 */
export async function aparcarTarjetaInicio(
  studioId: string,
  tarjetaId: string,
  aparcada: { hasta: string | null; por: string; en: string } | null,
): Promise<void> {
  const admin = getSupabaseAdmin();
  if (!admin) throw new Error('LAYOUT_SIN_ADMIN');
  const alcance = await alcanceDe(admin, studioId, true);
  const actual = await leerLayout(admin, alcance, true);
  const aparcadas = { ...actual.inicio.aparcadas };
  const clave = `${studioId}:${tarjetaId}`;
  if (aparcada) aparcadas[clave] = aparcada;
  else delete aparcadas[clave];
  await escribirConfig(admin, alcance, { ...actual, inicio: { aparcadas } });
}

/** Las aparcadas de esta sede, ya sin el prefijo del estudio. */
export async function aparcadasDelInicio(studioId: string) {
  const { inicio } = await getLayout(studioId);
  const prefijo = `${studioId}:`;
  return Object.fromEntries(
    Object.entries(inicio.aparcadas).filter(([k]) => k.startsWith(prefijo)).map(([k, v]) => [k.slice(prefijo.length), v]),
  );
}

// ── Constructor de bloques del portal (Fase 3, generalizado a todas las
// pantallas en la Fase 1 del Theme Builder) ─────────────────────────────────
// Draft/publish PROPIO por pantalla — ver comentario en layout-schema.ts.
// Mismo patrón que theme-data.ts (guardarBorradorTheme/publicarTheme), pero
// dentro de la misma fila de studio_layout/cadenas en vez de una tabla aparte
// (studio_layout.config ya es jsonb libre, cero migración de esquema).

/** Bloques BORRADOR de una pantalla del portal (editor). */
export const getBloquesBorrador = cache(async (studioId: string, pantalla: PantallaId): Promise<BloqueHome[]> => {
  const admin = getSupabaseAdmin();
  if (!admin || !studioId) return DEFAULT_LAYOUT.bloques[pantalla].draft;
  const alcance = await alcanceDe(admin, studioId);
  return (await leerLayout(admin, alcance)).bloques[pantalla].draft;
});

/** Bloques PUBLICADOS de una pantalla del portal (runtime, lo que ve la clienta). */
export const getBloquesPublicado = cache(async (studioId: string, pantalla: PantallaId): Promise<BloqueHome[]> => {
  const admin = getSupabaseAdmin();
  if (!admin || !studioId) return DEFAULT_LAYOUT.bloques[pantalla].publicado;
  const alcance = await alcanceDe(admin, studioId);
  return (await leerLayout(admin, alcance)).bloques[pantalla].publicado;
});

/** Los publicados, para el editor que va a guardar encima: un fallo de lectura lanza, no devuelve los de fábrica. */
export async function getBloquesPublicadoEstricto(studioId: string, pantalla: PantallaId): Promise<BloqueHome[]> {
  const admin = getSupabaseAdmin();
  if (!admin || !studioId) throw new Error('LAYOUT_SIN_ADMIN');
  const alcance = await alcanceDe(admin, studioId, true);
  return (await leerLayout(admin, alcance, true)).bloques[pantalla].publicado;
}

/** Guarda (reemplaza) el BORRADOR de bloques de una pantalla. No toca lo publicado ni las demás pantallas. */
export async function guardarBloquesBorrador(studioId: string, pantalla: PantallaId, bloques: BloqueHome[]): Promise<BloqueHome[]> {
  const admin = getSupabaseAdmin();
  if (!admin) throw new Error('LAYOUT_SIN_ADMIN');
  const validados = z.array(bloqueHomeSchema).parse(bloques);

  const alcance = await alcanceDe(admin, studioId);
  const actual = await leerLayout(admin, alcance);
  const final = layoutConfigSchema.parse({
    ...actual,
    bloques: { ...actual.bloques, [pantalla]: { ...actual.bloques[pantalla], draft: validados } },
  });
  await escribirConfig(admin, alcance, final);
  return validados;
}

/** Publica el borrador de bloques de una pantalla: copia draft → publicado. */
export async function publicarBloques(studioId: string, pantalla: PantallaId): Promise<BloqueHome[]> {
  const admin = getSupabaseAdmin();
  if (!admin) throw new Error('LAYOUT_SIN_ADMIN');

  const alcance = await alcanceDe(admin, studioId);
  const actual = await leerLayout(admin, alcance);
  const publicado = actual.bloques[pantalla].draft;
  const final = layoutConfigSchema.parse({
    ...actual,
    bloques: { ...actual.bloques, [pantalla]: { draft: publicado, publicado } },
  });
  await escribirConfig(admin, alcance, final);
  invalidarCatalogoPublico(...(await sedesDelAlcance(admin, alcance)));
  return publicado;
}
