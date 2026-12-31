// Lectura y escritura de Tentare Bio (solo servidor). La tabla `studio_bio` no
// tiene políticas: todo pasa por aquí con service_role y el estudio de la sesión.

import 'server-only';
import Stripe from 'stripe';
import { unstable_cache } from 'next/cache';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { getStudioSeo } from '@/lib/studio-seo';
import { getThemePublicado } from '@/lib/theme-data';
import { estadoCobroCuenta } from '@/lib/billing/cuenta-puede-cobrar';
import {
  carpetaBio, leerDocumentoBio, puedeOcultarMarca, resumenValoraciones, verificado,
  type DocumentoBio, type EstudioBio,
} from './documento';
import { archivosCitados, limpiarArchivosBio, nombresBio } from './archivos';

export const carpetaDelEstudio = (studioId: string) => carpetaBio(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '', studioId);

export interface DatosBio {
  nombre: string;
  logoUrl: string | null;
  color: string;
  estudio: EstudioBio;
  valoraciones: { media: number; total: number } | null;
  verificado: boolean;
  puedeOcultarMarca: boolean;
}

export async function leerBio(admin: SupabaseClient, studioId: string): Promise<{ borrador: DocumentoBio; publicado: DocumentoBio | null; version: string | null }> {
  const { data, error } = await admin.from('studio_bio').select('borrador, publicado, actualizado_en').eq('studio_id', studioId).maybeSingle();
  if (error) throw error;
  const base = carpetaDelEstudio(studioId);
  return {
    borrador: leerDocumentoBio(data?.borrador, base),
    publicado: data?.publicado ? leerDocumentoBio(data.publicado, base) : null,
    version: (data?.actualizado_en as string | undefined) ?? null,
  };
}

/** Otra pestaña ha guardado antes, o falta un archivo citado. El mensaje es para quien edita. */
export class ConflictoBio extends Error {}

const OTRA_VERSION = 'Bio se ha guardado desde otra pestaña. Recarga la página antes de guardar.';

/**
 * Guarda el borrador; con `publicar`, además pasa a ser lo que se ve. `version` = la que cargó el editor: nunca se
 * escribe encima de una más nueva. Después borra los archivos sin uso; `sinBorrar` = no se ha podido.
 */
export async function guardarBio(admin: SupabaseClient, studioId: string, dato: unknown, version: string | null, publicar: boolean) {
  const doc = leerDocumentoBio(dato, carpetaDelEstudio(studioId));
  const citados = archivosCitados({ borrador: doc }, carpetaDelEstudio(studioId));
  if (citados.size) {
    const hay = new Set(await nombresBio(admin, studioId));
    if ([...citados].some((n) => !hay.has(n))) throw new ConflictoBio('Falta un archivo de la página. Quítalo y vuelve a añadirlo.');
  }
  const ahora = new Date().toISOString();
  const fila = { borrador: doc, actualizado_en: ahora, ...(publicar ? { publicado: doc, publicado_en: ahora } : {}) };
  const escrita = version
    ? await admin.from('studio_bio').update(fila).eq('studio_id', studioId).eq('actualizado_en', version).select('actualizado_en')
    : await admin.from('studio_bio').insert({ studio_id: studioId, ...fila }).select('actualizado_en');
  if (escrita.error?.code === '23505') throw new ConflictoBio(OTRA_VERSION);
  if (escrita.error) throw escrita.error;
  if (!escrita.data?.length) throw new ConflictoBio(OTRA_VERSION);
  let sinBorrar = false;
  try {
    await limpiarArchivosBio(admin, studioId, process.env.NEXT_PUBLIC_SUPABASE_URL ?? '');
  } catch (e) {
    console.error('[bio:limpiar]', e instanceof Error ? e.message : e);
    sinBorrar = true;
  }
  return { doc, sinBorrar, version: escrita.data[0]!.actualizado_en as string };
}

async function puntuaciones(admin: SupabaseClient, studioId: string): Promise<number[]> {
  const todas: number[] = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await admin.from('valoraciones').select('puntuacion')
      .eq('studio_id', studioId).order('id').range(desde, desde + 999);
    if (error) throw error;
    todas.push(...(data ?? []).map((f) => f.puntuacion as number));
    if ((data?.length ?? 0) < 1000) return todas;
  }
}

// La página es pública y sin sesión: la media se recuerda diez minutos.
const resumenEnCache = unstable_cache(async (studioId: string) => {
  const admin = getSupabaseAdmin();
  return admin ? resumenValoraciones(await puntuaciones(admin, studioId)) : null;
}, ['bio-valoraciones'], { revalidate: 600 });

// Preguntar a Stripe en cada visita sería lento y caro: se recuerda diez minutos.
// Sin respuesta no hay tick.
const cobrosActivos = unstable_cache(async (cuenta: string) => {
  const clave = process.env.STRIPE_SECRET_KEY;
  if (!clave) return false;
  const stripe = new Stripe(clave, { apiVersion: '2026-06-24.dahlia' });
  return (await estadoCobroCuenta(stripe, cuenta, { timeoutMs: 3000 })) === 'PUEDE';
}, ['bio-cobros-activos'], { revalidate: 600 });

/** Todo lo de la cabecera que el estudio no escribe. `null` si la dirección no es de nadie. */
export async function datosBio(admin: SupabaseClient, slug: string): Promise<(DatosBio & { studioId: string; paginaOculta: boolean }) | null> {
  const seo = await getStudioSeo(slug);
  if (!seo) return null;
  const [tema, fila, valoraciones] = await Promise.all([
    getThemePublicado(seo.id),
    admin.from('studios').select('sitio_web, plan, subscription_status, subscription_id, stripe_account_id').eq('id', seo.id).single(),
    resumenEnCache(seo.id),
  ]);
  if (fila.error) throw fila.error;
  const f = fila.data;
  const suscripcion = { plan: f.plan as string | null, subscriptionStatus: f.subscription_status as string | null, subscriptionId: f.subscription_id as string | null };
  const cuenta = f.stripe_account_id as string | null;
  return {
    studioId: seo.id,
    paginaOculta: seo.paginaOculta,
    nombre: seo.nombre,
    logoUrl: seo.logoUrl,
    color: seo.colorPrimario,
    estudio: {
      slug: seo.slug, telefono: seo.telefono, email: seo.email, direccion: seo.direccion, ciudad: seo.ciudad,
      sitioWeb: f.sitio_web as string | null, redesSociales: tema.redesSociales ?? null,
    },
    valoraciones,
    verificado: !!cuenta && verificado(suscripcion, await cobrosActivos(cuenta)),
    puedeOcultarMarca: puedeOcultarMarca(suscripcion),
  };
}
