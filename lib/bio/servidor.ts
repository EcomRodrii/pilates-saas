// Lectura y escritura de Tentare Bio (solo servidor). La tabla `studio_bio` no
// tiene políticas: todo pasa por aquí con service_role y el estudio de la sesión.

import 'server-only';
import Stripe from 'stripe';
import { unstable_cache } from 'next/cache';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { getStudioSeo } from '@/lib/studio-seo';
import { getThemePublicado } from '@/lib/theme-data';
import { getLayout } from '@/lib/layout-data';
import { misReservasVisible } from './mis-reservas';
import { estadoCobroCuenta } from '@/lib/billing/cuenta-puede-cobrar';
import {
  archivosDe, BUCKET_BIO, BUCKET_BORRADOR, conArchivos, leerDocumentoBio, paraPublicar, puedeOcultarMarca,
  resumenValoraciones, verificado, type DocumentoBio, type EstudioBio,
} from './documento';
import { borradorSubido, borrarDe, idPublicacion, PLAZO_BORRADOR_MS } from './archivos';

export interface DatosBio {
  nombre: string;
  logoUrl: string | null;
  color: string;
  /** La «Apariencia» de su app de alumna: la reserva desde Bio se ve igual. */
  apariencia: unknown;
  aparienciaAplicada: boolean;
  estudio: EstudioBio;
  valoraciones: { media: number; total: number } | null;
  verificado: boolean;
  puedeOcultarMarca: boolean;
  misReservas: boolean;
}

export async function leerBio(admin: SupabaseClient, studioId: string): Promise<{ borrador: DocumentoBio; publicado: DocumentoBio | null; version: string | null }> {
  const { data, error } = await admin.from('studio_bio').select('borrador, publicado, actualizado_en').eq('studio_id', studioId).maybeSingle();
  if (error) throw error;
  return {
    borrador: leerDocumentoBio(data?.borrador),
    publicado: data?.publicado ? leerDocumentoBio(data.publicado) : null,
    version: (data?.actualizado_en as string | undefined) ?? null,
  };
}

/** Enlaces temporales a los archivos del borrador, para la vista previa del editor. */
export async function urlsDeBorrador(admin: SupabaseClient, studioId: string, doc: DocumentoBio): Promise<Record<string, string>> {
  const nombres = archivosDe(doc);
  if (!nombres.length) return {};
  const { data, error } = await admin.storage.from(BUCKET_BORRADOR).createSignedUrls(nombres.map((n) => `${studioId}/${n}`), 8 * 3600);
  if (error) throw error;
  return Object.fromEntries(nombres.flatMap((n, i) => (data?.[i]?.signedUrl ? [[n, data[i].signedUrl]] : [])));
}

/** Otra pestaña ha guardado antes, o falta un archivo citado. El mensaje es para quien edita. */
export class ConflictoBio extends Error {}

const OTRA_VERSION = 'Bio se ha guardado desde otra pestaña. Recarga la página antes de guardar.';

/**
 * Guarda el borrador; con `publicar`, además copia sus archivos a la zona pública (con nombre nuevo) y pasa a ser lo
 * que se ve. `version` = la que cargó el editor: nunca se escribe encima de una más nueva. Después borra las copias
 * que se han retirado; `sinBorrar` = no se ha podido (lo reintenta la limpieza programada).
 */
export async function guardarBio(admin: SupabaseClient, studioId: string, dato: unknown, version: string | null, publicar: boolean) {
  const doc = leerDocumentoBio(dato);
  const previo = await admin.from('studio_bio').select('borrador, publicado').eq('studio_id', studioId).maybeSingle();
  if (previo.error) throw previo.error;
  if (archivosDe(doc).length) {
    const subidos = await borradorSubido(admin, studioId);
    const yaGuardados = new Set(archivosDe(leerDocumentoBio(previo.data?.borrador)));
    // Un archivo que aún no estaba guardado y está a punto de cumplir el plazo no se admite: la limpieza podría
    // borrarlo entre esta comprobación y la escritura. Así nunca borra uno que se esté guardando.
    const limite = Date.now() - (PLAZO_BORRADOR_MS - 60 * 60_000);
    if (archivosDe(doc).some((n) => !subidos.has(n) || (!yaGuardados.has(n) && !(subidos.get(n)! > limite)))) {
      throw new ConflictoBio('Falta un archivo de la página. Quítalo y vuelve a añadirlo.');
    }
  }

  const publicacion = idPublicacion();
  const visible = paraPublicar(doc);
  const copias: string[] = [];
  let publicado: DocumentoBio | null = null;
  const deshacerCopias = () => borrarDe(admin, BUCKET_BIO, studioId, copias).catch((e) => console.error('[bio:copias]', e instanceof Error ? e.message : e));

  const ahora = new Date().toISOString();
  if (publicar) {
    try {
      for (const n of archivosDe(visible)) {
        const copia = `${publicacion}__${n}`;
        const { error } = await admin.storage.from(BUCKET_BORRADOR).copy(`${studioId}/${n}`, `${studioId}/${copia}`, { destinationBucket: BUCKET_BIO });
        if (error) throw error;
        copias.push(copia);
      }
    } catch (e) {
      await deshacerCopias();
      throw e;
    }
    publicado = conArchivos(visible, (n) => `${publicacion}__${n}`);
  }

  const fila = { borrador: doc, actualizado_en: ahora, ...(publicar ? { publicado, publicado_en: ahora } : {}) };
  const escrita = version
    ? await admin.from('studio_bio').update(fila).eq('studio_id', studioId).eq('actualizado_en', version).select('actualizado_en')
    : await admin.from('studio_bio').insert({ studio_id: studioId, ...fila }).select('actualizado_en');
  // Solo se deshacen las copias cuando consta que no se ha escrito. Ante otro error (p. ej. un corte de red) la fila
  // podría haberse guardado y estar citándolas: se quedan, y si sobran las recoge la limpieza.
  if (escrita.error?.code === '23505' || (!escrita.error && !escrita.data?.length)) {
    await deshacerCopias();
    throw new ConflictoBio(OTRA_VERSION);
  }
  if (escrita.error) throw escrita.error;
  const nueva = escrita.data![0]!.actualizado_en as string;

  let sinBorrar = false;
  if (publicar && previo.data?.publicado) {
    try {
      await borrarDe(admin, BUCKET_BIO, studioId, archivosDe(leerDocumentoBio(previo.data.publicado)));
    } catch (e) {
      console.error('[bio:retirar]', e instanceof Error ? e.message : e);
      sinBorrar = true;
    }
  }
  return { doc, publicado, sinBorrar, version: nueva };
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
  const [tema, layout, fila, valoraciones] = await Promise.all([
    getThemePublicado(seo.id),
    getLayout(seo.id),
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
    apariencia: seo.aparienciaApp,
    aparienciaAplicada: seo.aparienciaAplicada !== false,
    estudio: {
      slug: seo.slug, telefono: seo.telefono, email: seo.email, direccion: seo.direccion, ciudad: seo.ciudad,
      sitioWeb: f.sitio_web as string | null, redesSociales: tema.redesSociales ?? null,
    },
    valoraciones,
    verificado: !!cuenta && verificado(suscripcion, await cobrosActivos(cuenta)),
    puedeOcultarMarca: puedeOcultarMarca(suscripcion),
    misReservas: misReservasVisible(layout?.bloques.reservar.publicado ?? []),
  };
}
