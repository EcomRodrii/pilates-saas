import type { Metadata } from 'next';
import Link from 'next/link';
import { edicionPorSlug, RUTA_ARCHIVO } from '@/lib/editions/registro';
import { CAPITULOS_2027, todasLasNovedades } from '@/lib/editions/2027/contenido';
import { paginaDe, urlDe } from '@/lib/seo/paginas';
import { ALTA } from '@/components/landing/enlaces';
import { BadgeAppStore } from '@/components/web/BadgeAppStore';
import { CabeceraEditions } from '@/components/editions/cabecera';
import { BarraCapitulos } from '@/components/editions/barra-capitulos';
import { AvisoVistaPrevia } from '@/components/editions/aviso-vista-previa';
import { CapituloEdicion } from '@/components/editions/2027/capitulo';
import { FotoEdicion } from '@/components/editions/2027/foto';
import { CapturaApp } from '@/components/editions/2027/capturas';
import { Iphone } from '@/components/editions/dispositivos';
import { Pegatina } from '@/components/editions/2027/pegatina';
import '@/components/editions/2027/edicion-2027.css';

// Tentare Editions 2027 — «Conecta a tu cliente». Página estática: la puerta (fecha + aprobación) la pone proxy.ts antes
// de llegar aquí, y en vista previa añade `X-Robots-Tag: noindex`. El contenido sale de lib/editions/2027/contenido.ts.

const EDICION = edicionPorSlug('2027')!;
const TOTAL = todasLasNovedades().length;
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

const PROLOGO =
  'Un estudio no vive de sus clases. Vive de las personas que vuelven a ellas. Esta edición va de eso: de estar en el bolsillo de cada cliente, de que te encuentre quien todavía no te conoce, de que venir se convierta en costumbre y de que tú lo veas todo con menos pasos.';

export default function Edicion2027() {
  const barra = CAPITULOS_2027.map(({ id, numero, nombre, tono }) => ({ id, numero, nombre, tono }));
  return (
    <>
      <CabeceraEditions />
      <main id="contenido">
        <section id="portada" className="fe27-portada" aria-labelledby="fe27-titulo">
          <div className="fe27-portada-texto">
            <h1 id="fe27-titulo" className="fe-cartel fe27-portada-titulo">
              <span>Bienvenido</span>
              <span>a 2027</span>
            </h1>
            <div className="fe27-portada-lado">
              <p className="fe27-portada-marca">{EDICION.marca} <span aria-hidden="true">|</span> Nº {String(EDICION.numero).padStart(2, '0')}</p>
              <p className="fe27-portada-lema">Conecta a tu cliente</p>
              <p className="fe27-portada-intro">
                {TOTAL} novedades en {CAPITULOS_2027.length} capítulos para que tu estudio esté donde están tus clientes: en su móvil, en su
                búsqueda, en su semana.
              </p>
            </div>
          </div>
          <div className="fe27-portada-escena">
            <FotoEdicion clave="portada" prioridad sizes="100vw" className="fe27-portada-foto" alt="Una cliente hace pilates en un reformer, en un estudio con arcos y luz cálida" />
            <div className="fe27-portada-movil">
              <Iphone ancho={300} etiqueta="La app de Tentare">
                <CapturaApp nombre="app-inicio" prioridad alt="El inicio de la app de Tentare: la próxima clase reservada y las de esta semana, de un estudio de ejemplo" />
              </Iphone>
            </div>
            <Pegatina className="fe27-portada-pegatina" />
          </div>
        </section>

        <section id="prologo" className="fe27-intro" aria-label="Presentación">
          <div className="fe-envoltura fe27-intro-rejilla">
            <p className="fe27-intro-texto">{PROLOGO}</p>
            <div className="fe27-intro-lado">
              <p className="fe27-intro-cifra"><b>{TOTAL}</b> novedades</p>
              <p className="fe27-intro-firma">El equipo de Tentare<br />1 de enero de 2027</p>
            </div>
          </div>
        </section>

        <BarraCapitulos capitulos={barra} idPortada="prologo" />

        {CAPITULOS_2027.map((c) => <CapituloEdicion key={c.id} capitulo={c} />)}

        <section className="fe27-cierre" aria-labelledby="fe27-cierre-t">
          <div className="fe-envoltura">
            <h2 id="fe27-cierre-t" className="fe-cartel fe27-cierre-titulo"><span>Bienvenido</span> <span>a 2027.</span></h2>
            <div className="fe27-cierre-pie">
              <p>Todo lo que has leído ya está en Tentare. Abre tu estudio gratis, o descarga la app y busca el tuyo.</p>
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
