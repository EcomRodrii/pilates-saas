import type { Metadata } from 'next';
import Link from 'next/link';
import { edicionPorSlug, RUTA_ARCHIVO } from '@/lib/editions/registro';
import { CAPITULOS_2027, CORRECCIONES_2027, novedadesQueYaEstan } from '@/lib/editions/2027/contenido';
import { filaDe } from '@/lib/editions/2027/etiquetas';
import { PREGUNTAS_2027 } from '@/lib/editions/2027/preguntas';
import { paginaDe, urlDe } from '@/lib/seo/paginas';
import { ALTA } from '@/components/landing/enlaces';
import { BadgeAppStore } from '@/components/web/BadgeAppStore';
import { ArrowUpRight } from 'lucide-react';
import { BarraCapitulos } from '@/components/editions/barra-capitulos';
import { AvisoVistaPrevia } from '@/components/editions/aviso-vista-previa';
import { CapituloEdicion } from '@/components/editions/2027/capitulo';
import { DatosEstructurados2027 } from '@/components/editions/2027/datos-estructurados';
import { Escenas } from '@/components/editions/2027/escenas';
import { IndiceNovedades, type GrupoIndice } from '@/components/editions/2027/indice-novedades';
import { Pegatina } from '@/components/editions/2027/pegatina';
import { PortadaEdicion } from '@/components/editions/2027/portada';
import '@/components/editions/2027/edicion-2027.css';
import '@/components/editions/2027/escenas.css';

// Tentare Editions 2027 — «Conecta a tu cliente». Página estática: la puerta (fecha + aprobación) la pone proxy.ts antes
// de llegar aquí, y en vista previa añade `X-Robots-Tag: noindex`. El contenido sale de lib/editions/2027/contenido.ts.

const EDICION = edicionPorSlug('2027')!;
const TOTAL = novedadesQueYaEstan().length;
const SEO = paginaDe(EDICION.ruta)!;

export const metadata: Metadata = {
  title: SEO.titulo,
  description: SEO.descripcion,
  alternates: { canonical: urlDe(EDICION.ruta) },
  openGraph: {
    siteName: 'Tentare', type: 'website', locale: 'es_ES', url: urlDe(EDICION.ruta),
    title: `${EDICION.saludo}. ${EDICION.lema}.`, description: SEO.descripcion,
    images: EDICION.imagenOg ? [{ url: EDICION.imagenOg, width: 1200, height: 630, alt: `${EDICION.marca} ${EDICION.periodo}: ${EDICION.lema}` }] : undefined,
  },
  twitter: { card: 'summary_large_image', title: `${EDICION.saludo}. ${EDICION.lema}.`, description: SEO.descripcion, images: EDICION.imagenOg ? [EDICION.imagenOg] : undefined },
};

const INDICE: GrupoIndice[] = CAPITULOS_2027.map((c) => ({
  id: c.id, numero: c.numero, nombre: c.nombre,
  filas: [...c.lanzamientos.map((n) => filaDe(n, 'lanzamiento')), ...c.ademas.map((n) => filaDe(n, 'mejora'))],
}));

const FECHA = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', timeZone: 'UTC' });

export default function Edicion2027() {
  const barra = CAPITULOS_2027.map(({ id, numero, nombre, tono }) => ({ id, numero, nombre, tono }));
  return (
    <>
      <DatosEstructurados2027 />
      <div className="fe27-franja">
        <Link href="/">Ir a Tentare <ArrowUpRight aria-hidden="true" /></Link>
      </div>
      <main id="contenido">
        <PortadaEdicion novedades={TOTAL} />
        <Escenas />

        <section id="prologo" className="fe27-intro" aria-labelledby="fe27-intro-t">
          <div className="fe-envoltura">
            <h2 id="fe27-intro-t" className="fe27-intro-texto">Un estudio no vive de sus clases. Vive de las personas que vuelven a ellas.</h2>
            <p className="fe27-intro-nota">Tentare Editions 2027 reúne {TOTAL} novedades de Tentare, la plataforma de gestión para estudios de Pilates, yoga y barre. Cada una dice quién la tiene, dónde se usa y qué hay que activar. Lucía y el Estudio Alma son un ejemplo; las pantallas son de Tentare.</p>
            <nav className="fe27-sumario" aria-label="Los ocho capítulos">
              <ol>
                {CAPITULOS_2027.map((c) => (
                  <li key={c.id} data-tono={c.tono}><a href={`#${c.id}`}><span>{c.numero}</span> {c.nombre}</a></li>
                ))}
              </ol>
            </nav>
          </div>
        </section>

        <BarraCapitulos capitulos={barra} idPortada="prologo" sello={<Pegatina className="fe27-barra-sello" />} />

        {CAPITULOS_2027.map((c) => <CapituloEdicion key={c.id} capitulo={c} />)}

        <section id="indice" className="fe27-todo" aria-labelledby="fe27-indice-t">
          <div className="fe-envoltura">
            <h2 id="fe27-indice-t" className="fe-cartel fe27-todo-titulo">Todo, en una lista</h2>
            <IndiceNovedades grupos={INDICE} />

            <details id="correcciones" className="fe27-correcciones">
              <summary><span className="fe-cartel">Correcciones y mejoras continuas</span></summary>
              <p>Lo que fallaba y ya no. Va aparte porque arreglar no es lanzar.</p>
              <ul>
                {CORRECCIONES_2027.map((c) => (
                  <li key={c.fuente}><time dateTime={c.fecha}>{FECHA.format(new Date(c.fecha))}</time><span>{c.texto}</span></li>
                ))}
              </ul>
            </details>
          </div>
        </section>

        <section id="preguntas" className="fe27-todo fe27-preguntas" aria-labelledby="fe27-preguntas-t">
          <div className="fe-envoltura">
            <h2 id="fe27-preguntas-t" className="fe-cartel fe27-todo-titulo">Preguntas rápidas</h2>
            <div className="fe27-preguntas-lista">
              {PREGUNTAS_2027.map(({ q, a }) => <div key={q}><h3>{q}</h3><p>{a}</p></div>)}
            </div>
          </div>
        </section>

        <section className="fe27-cierre" aria-labelledby="fe27-cierre-t">
          <div className="fe-envoltura">
            <h2 id="fe27-cierre-t" className="fe-cartel fe27-cierre-titulo"><span>Conecta</span> <span>en 2027.</span></h2>
            <div className="fe27-cierre-pie">
              <p>¿Ya usas Tentare? Cada novedad te dice si la tienes, dónde se activa o en qué plan entra. ¿Aún no? Crea tu estudio, o descarga la app y busca el tuyo.</p>
              <div className="fe27-cierre-acciones">
                <Link href={ALTA} className="fe-boton">Crea tu estudio</Link>
                <BadgeAppStore alto={44} />
                <Link href={RUTA_ARCHIVO} className="fe27-cierre-archivo">Todas las ediciones</Link>
              </div>
            </div>
          </div>
        </section>
      </main>
      <AvisoVistaPrevia edicion="2027" />
    </>
  );
}
