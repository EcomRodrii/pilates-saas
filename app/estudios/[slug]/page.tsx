import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { MarcoEstudios } from '@/components/web/estudios/MarcoEstudios';
import { SeguirEnFicha } from '@/components/web/estudios/SeguirEnFicha';
import { FaqStructuredData } from '@/components/recursos/ArticleStructuredData';
import { EstudioStructuredData } from '@/components/seo/estudio-structured-data';
import { dondeEsta, horarioPorDias, preguntasFicha, resumenFicha, tituloFicha, type DatosFicha } from '@/lib/descubrir/ficha-google';
import { fichaDeEstudio } from '@/lib/descubrir/servidor';
import { MENSAJE_ESTUDIO_EN_PAUSA } from '@/lib/publico/estudio-en-pausa';
import { BASE_URL } from '@/lib/seo/paginas';
import { estudioIndexable } from '@/lib/seo/estudio-indexable-servidor';
import { getStudioSeo } from '@/lib/studio-seo';
import { eventosJsonLd } from '@/lib/seo/recomendados-jsonld';
import { diaEnEstudio } from '@/lib/calendario-hora-estudio';

// La ficha pública de un estudio del buscador, entera en el HTML del servidor: es lo que leen Google y las IAs. Quién tiene
// ficha lo decide el buscador (`fichaDeEstudio`); quién se indexa, la misma regla que su página de reservas.
export const dynamic = 'force-dynamic';

const cargar = cache(async (slug: string) => {
  const [ficha, estudio] = await Promise.all([fichaDeEstudio(slug, new Date(), { conPausa: true }), getStudioSeo(slug)]);
  if (!ficha || !estudio) return null;
  const datos: DatosFicha = {
    nombre: ficha.estudio.nombre,
    direccion: ficha.estudio.direccion,
    ciudad: ficha.estudio.ciudad,
    telefono: estudio.telefono?.trim() || null,
    clases: [...new Set(ficha.clases.map((c) => c.nombre))],
    tarifas: ficha.tarifas ?? [],
  };
  return { ficha, estudio, datos };
});

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const x = await cargar(slug);
  if (!x) return { title: 'Estudio no disponible', robots: { index: false, follow: false } };
  const title = tituloFicha(x.datos);
  const description = (x.ficha.estudio.descripcion || resumenFicha(x.datos)).slice(0, 160);
  const url = `${BASE_URL}/estudios/${slug}`;
  const indexable = await estudioIndexable(x.estudio.id);
  return {
    title,
    description,
    alternates: { canonical: url },
    robots: { index: indexable, follow: true },
    twitter: { card: x.ficha.estudio.foto ? 'summary_large_image' : 'summary', title, description, ...(x.ficha.estudio.foto ? { images: [x.ficha.estudio.foto] } : {}) },
    openGraph: { siteName: 'Tentare', type: 'website', locale: 'es_ES', title, description, url, ...(x.ficha.estudio.foto ? { images: [x.ficha.estudio.foto] } : {}) },
  };
}

export default async function FichaPublica({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const x = await cargar(slug);
  if (!x) notFound();
  const { ficha, estudio, datos } = x;
  const donde = dondeEsta(datos);
  const enPausa = ficha.estudio.enPausa === true;
  // En pausa no hay reservas: ni horario ni eventos que prometan clases que no se pueden reservar.
  const horario = enPausa ? [] : horarioPorDias(ficha.clases);
  const preguntas = preguntasFicha(datos);
  const clases = datos.clases.map((nombre) => ficha.clases.find((c) => c.nombre === nombre)!);
  const reservar = `/reservar/${slug}`;
  const url = `${BASE_URL}/estudios/${slug}`;
  const migas = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Inicio', item: BASE_URL },
      { '@type': 'ListItem', position: 2, name: 'Estudios', item: `${BASE_URL}/estudios` },
      { '@type': 'ListItem', position: 3, name: datos.nombre, item: url },
    ],
  };
  // Los que pagan Tentare: cada clase del horario que se ve aquí, como evento (lib/seo/recomendados-jsonld.ts).
  const eventos = ficha.estudio.recomendado && !enPausa ? eventosJsonLd({
    estudio: { nombre: datos.nombre, url, direccion: datos.direccion, ciudad: datos.ciudad, codigoPostal: estudio.codigoPostal, foto: ficha.estudio.foto },
    clases: ficha.clases, diasVisibles: new Set(horario.map((d) => d.dia)), diaDe: diaEnEstudio, reservar: `${BASE_URL}${reservar}`,
  }) : [];

  return (
    <MarcoEstudios>
      <EstudioStructuredData estudio={{
        nombre: datos.nombre, url, direccion: datos.direccion, ciudad: datos.ciudad, codigoPostal: estudio.codigoPostal,
        telefono: datos.telefono, email: null, descripcion: ficha.estudio.descripcion || resumenFicha(datos), imagenUrl: ficha.estudio.foto,
      }} />
      <FaqStructuredData items={preguntas} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(migas).replace(/</g, '\\u003c') }} />
      {eventos.length > 0 && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(eventos).replace(/</g, '\\u003c') }} />}

      {ficha.estudio.foto && (
        // eslint-disable-next-line @next/next/no-img-element -- foto del estudio, de un host que no está en la lista de next/image
        <img src={ficha.estudio.foto} alt={`Sala de ${datos.nombre}`} className="aspect-[21/9] w-full rounded-3xl object-cover" />
      )}
      {ficha.estudio.recomendado && <p className="pt-6 text-xs font-semibold uppercase tracking-[.08em] text-[#635cdf]">Recomendado</p>}
      <h1 className={`${ficha.estudio.recomendado ? 'pt-1' : 'pt-6'} text-4xl font-semibold tracking-tight`}>{datos.nombre}</h1>
      {donde && (
        <p className="pt-2 text-neutral-600">
          {donde}
          {' · '}
          <a className="underline" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${datos.nombre}, ${donde}`)}`} rel="noopener noreferrer" target="_blank">Ver en el mapa</a>
        </p>
      )}
      {datos.telefono && <p className="pt-1 text-neutral-600">Teléfono: <a className="underline" href={`tel:${datos.telefono.replace(/\s/g, '')}`}>{datos.telefono}</a></p>}
      <p className="max-w-2xl pt-4 text-lg leading-relaxed text-neutral-700">{ficha.estudio.descripcion || resumenFicha(datos)}</p>
      {enPausa && (
        <p role="status" className="mt-6 max-w-2xl rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-[15px] text-amber-900">{MENSAJE_ESTUDIO_EN_PAUSA}</p>
      )}
      <div className="mt-6 flex flex-wrap items-center gap-3">
        {!enPausa && <Link href={reservar} className="inline-flex h-12 items-center rounded-full bg-neutral-900 px-7 text-[15px] font-medium text-white hover:bg-neutral-700">Reservar clase</Link>}
        <SeguirEnFicha slug={slug} nombre={datos.nombre} seguidores={ficha.estudio.seguidores ?? null} />
      </div>

      {horario.length > 0 && (
        <section className="pt-12">
          <h2 className="text-2xl font-semibold tracking-tight">Horario de {datos.nombre}</h2>
          <div className="grid gap-x-8 gap-y-6 pt-4 sm:grid-cols-2 lg:grid-cols-3">
            {horario.map((d) => (
              <div key={d.dia}>
                <h3 className="border-b border-neutral-200 pb-2 font-medium">{d.etiqueta}</h3>
                <ul className="pt-2">
                  {d.clases.map((c) => (
                    <li key={`${c.hora}-${c.nombre}`} className="flex gap-3 py-1 text-[15px]">
                      <span className="tabular-nums text-neutral-500">{c.hora}</span><span>{c.nombre}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}

      {clases.length > 0 && (
        <section className="pt-12">
          <h2 className="text-2xl font-semibold tracking-tight">Clases</h2>
          <ul className="grid gap-x-8 pt-2 sm:grid-cols-2">
            {clases.map((c) => (
              <li key={c.nombre} className="border-b border-neutral-200 py-4">
                <h3 className="font-medium">{c.nombre}</h3>
                {c.descripcion && <p className="pt-1 text-[15px] text-neutral-600">{c.descripcion}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {datos.tarifas.length > 0 && (
        <section className="pt-12">
          <h2 className="text-2xl font-semibold tracking-tight">Precios</h2>
          <ul className="max-w-2xl pt-2">
            {datos.tarifas.map((t) => (
              <li key={`${t.nombre}-${t.importe}`} className="flex items-baseline justify-between gap-4 border-b border-neutral-200 py-3">
                <span>{t.nombre}{t.detalle && <span className="text-neutral-500"> · {t.detalle}</span>}</span>
                <span className="font-medium tabular-nums">{t.precio}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="pt-12">
        <h2 className="text-2xl font-semibold tracking-tight">Preguntas frecuentes</h2>
        <div className="max-w-2xl pt-2">
          {preguntas.map((p) => (
            <div key={p.q} className="border-b border-neutral-200 py-4">
              <h3 className="font-medium">{p.q}</h3>
              <p className="pt-1 text-[15px] leading-relaxed text-neutral-600">{p.a}</p>
            </div>
          ))}
        </div>
      </section>
    </MarcoEstudios>
  );
}
