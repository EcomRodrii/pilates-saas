import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PaginaBio } from '@/components/bio/pagina-bio';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { getStudioSeo } from '@/lib/studio-seo';
import { bioEncendida } from '@/lib/bio/ruta';
import { datosBio, leerBio } from '@/lib/bio/servidor';
import { paraPublicar, urlsPublicas } from '@/lib/bio/documento';

export const dynamic = 'force-dynamic';

// Sin indexar hasta que se decida otra cosa (docs/producto/tentare-bio.md).
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function Bio({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const admin = getSupabaseAdmin();
  const seo = admin ? await getStudioSeo(slug) : null;
  // La puerta primero: apagada no se toca la tabla ni se pregunta nada a Stripe.
  if (!admin || !seo || seo.paginaOculta || !bioEncendida(seo.id)) notFound();
  const { publicado } = await leerBio(admin, seo.id);
  if (!publicado) notFound();
  const datos = await datosBio(admin, slug);
  if (!datos) notFound();
  const doc = paraPublicar(publicado);
  return <PaginaBio doc={doc} urls={urlsPublicas(doc, process.env.NEXT_PUBLIC_SUPABASE_URL ?? '', seo.id)} datos={datos} className="min-h-dvh" />;
}
