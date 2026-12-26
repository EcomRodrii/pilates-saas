import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { compararVersiones } from '@/lib/utils';
import { PageShell } from '@/components/recursos/PageShell';
import { OrganizationStructuredData } from '@/components/OrganizationStructuredData';
import { AyudaMarco } from '@/components/ayuda/AyudaMarco';
import { ListaNovedades, type VersionNovedad } from '@/components/ayuda/lista-novedades';
import { BannerEdicion } from '@/components/edicion/banner-edicion';
import { PageBreadcrumb, PaginaStructuredData } from '@/components/recursos/ArticleStructuredData';
import { EDICION } from '@/lib/edicion/invierno-26';
import { VARIABLE_APROBADAS, aprobadasDe, edicionesPublicadas } from '@/lib/editions/publicacion';
import { IMAGEN_COMPARTIR } from '@/lib/seo/compartir';
import { urlDe } from '@/lib/seo/paginas';

export const metadata: Metadata = {
  title: 'Novedades de Tentare | Centro de Ayuda',
  description: 'Nuevas funcionalidades, mejoras y correcciones publicadas en Tentare, versión a versión.',
  alternates: { canonical: urlDe('/ayuda/novedades') },
  openGraph: {
    siteName: 'Tentare', type: 'website', locale: 'es_ES', title: 'Novedades de Tentare',
    description: 'Nuevas funcionalidades, mejoras y correcciones publicadas en Tentare, versión a versión.',
    url: urlDe('/ayuda/novedades'), images: [IMAGEN_COMPARTIR],
  },
};

// Con la forma del changelog de Shopify (23-nov-2026): título grande, el banner de la edición arriba, línea de tiempo y filtros.
// Reusa la misma tabla que alimenta «Actualizaciones» dentro del panel (`changelog_versiones`), no un changelog paralelo. Esta página
// es pública (sin sesión), así que lee en el servidor con el cliente admin, igual que app/sitemap.ts.
export const revalidate = 300;

/** La última edición abierta, si no es la del banner. Sin aprobar no sale: su enlace llevaría a una página que no existe. */
function edicionNueva() {
  const ultima = edicionesPublicadas(Date.now(), aprobadasDe(process.env[VARIABLE_APROBADAS]))[0];
  return ultima && ultima.ruta !== EDICION.ruta ? ultima : null;
}

export default async function NovedadesPage() {
  const nueva = edicionNueva();
  const admin = getSupabaseAdmin();
  let versiones: VersionNovedad[] = [];
  if (admin) {
    const { data } = await admin
      .from('changelog_versiones')
      .select('id, version, titulo, fecha_publicacion, changelog_cambios(id, etiqueta, texto, orden)')
      .eq('estado', 'publicado')
      .order('fecha_publicacion', { ascending: false });
    versiones = [...(data ?? [])]
      .sort((a, b) => (a.fecha_publicacion === b.fecha_publicacion ? compararVersiones(b.version, a.version) : b.fecha_publicacion.localeCompare(a.fecha_publicacion)))
      .map((v) => ({
        id: v.id, version: v.version, titulo: v.titulo, fecha_publicacion: v.fecha_publicacion,
        cambios: [...(v.changelog_cambios ?? [])].sort((a, b) => a.orden - b.orden),
      }));
  }

  return (
    <PageShell>
      <OrganizationStructuredData />
      <PageBreadcrumb path="/ayuda/novedades" name="Novedades" padre={{ path: '/ayuda', name: 'Centro de Ayuda' }} />
      <PaginaStructuredData path="/ayuda/novedades" tipo="CollectionPage" />
      <AyudaMarco ancho={1024}>
        <p className="nv-sobre">Novedades</p>
        <h1 className="nv-h1">Lo nuevo en Tentare</h1>
        {nueva && (
          <Link href={nueva.ruta} className="nv-nueva">
            <span><strong>{nueva.marca} {nueva.periodo}</strong> {nueva.lema}</span>
            <ArrowRight size={18} aria-hidden="true" />
          </Link>
        )}
        <BannerEdicion className="nv-edicion" />
        {versiones.length === 0
          ? <p className="ay-intro" style={{ marginTop: 40 }}>Todavía no hay versiones publicadas.</p>
          : <ListaNovedades versiones={versiones} />}
      </AyudaMarco>
    </PageShell>
  );
}
