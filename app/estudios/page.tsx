import type { Metadata } from 'next';
import Link from 'next/link';
import * as Sentry from '@sentry/nextjs';
import { MarcoEstudios } from '@/components/web/estudios/MarcoEstudios';
import { PageBreadcrumb } from '@/components/recursos/ArticleStructuredData';
import { directorioDeEstudios, type EstudioEnDirectorio } from '@/lib/descubrir/servidor';
import { PROVINCIAS } from '@/lib/geo/provincias';
import { BASE_URL, paginaDe, urlDe } from '@/lib/seo/paginas';
import { directorioJsonLd, ordenDirectorio } from '@/lib/seo/recomendados-jsonld';

export const dynamic = 'force-dynamic';
const pagina = paginaDe('/estudios')!;

export const metadata: Metadata = {
  title: pagina.titulo,
  description: pagina.descripcion,
  alternates: { canonical: urlDe('/estudios') },
  openGraph: { siteName: 'Tentare', type: 'website', locale: 'es_ES', title: pagina.titulo, description: pagina.descripcion, url: urlDe('/estudios') },
};

const SIN_PROVINCIA = 'Otros';

export default async function PaginaEstudios() {
  const estudios = await directorioDeEstudios().catch((e) => {
    Sentry.captureException(e);
    return [] as EstudioEnDirectorio[];
  });
  const grupos = new Map<string, EstudioEnDirectorio[]>();
  for (const e of estudios) {
    const provincia = (e.provincia && PROVINCIAS[e.provincia]?.nombre) || SIN_PROVINCIA;
    grupos.set(provincia, [...(grupos.get(provincia) ?? []), e]);
  }
  // Dentro de cada provincia, primero los que pagan Tentare («Recomendado»); el `ItemList` va en el mismo orden.
  const ordenados = [...grupos].sort(([a], [b]) => Number(a === SIN_PROVINCIA) - Number(b === SIN_PROVINCIA) || a.localeCompare(b, 'es'))
    .map(([provincia, suyos]) => [provincia, ordenDirectorio(suyos)] as const);
  const lista = directorioJsonLd(ordenados.flatMap(([, suyos]) => suyos), BASE_URL);

  return (
    <MarcoEstudios>
      <PageBreadcrumb path="/estudios" name="Estudios" />
      {lista && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(lista).replace(/</g, '\\u003c') }} />}
      <h1 className="pt-6 text-4xl font-semibold tracking-tight">Estudios de Pilates y yoga</h1>
      <p className="pt-3 text-lg text-neutral-600">Mira el horario y los precios y reserva tu clase online.</p>
      {!estudios.length && <p className="pt-10 text-neutral-600">Ahora mismo no podemos enseñar la lista. Vuelve en un rato.</p>}
      {ordenados.map(([provincia, suyos]) => (
        <section key={provincia} className="pt-10">
          <h2 className="text-xl font-semibold">{provincia}</h2>
          <ul className="grid gap-x-8 pt-3 sm:grid-cols-2">
            {suyos.map((e) => (
              <li key={e.slug} className="border-b border-neutral-200">
                <Link href={`/estudios/${e.slug}`} className="block py-4 hover:underline">
                  {e.recomendado && <span className="block pb-0.5 text-[11px] font-semibold uppercase tracking-[.08em] text-[#635cdf]">Recomendado</span>}
                  <span className="block font-medium">{e.nombre}</span>
                  <span className="block text-sm text-neutral-500">{e.direccion}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </MarcoEstudios>
  );
}
