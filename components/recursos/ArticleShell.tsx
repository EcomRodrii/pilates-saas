import Image from 'next/image';
import Link from 'next/link';
import { OrganizationStructuredData } from '@/components/OrganizationStructuredData';
import { WhatsAppIcon } from '@/components/icons/brand-icons';
import { ArticulosRelacionados } from '@/components/recursos/ArticulosRelacionados';
import { BarraBlog } from '@/components/recursos/BarraBlog';
import { DescargaAlLlegar } from '@/components/recursos/DescargaAlLlegar';
import { FotoBlog } from '@/components/recursos/FotoBlog';
import { IndiceArticulo, type TocItem } from '@/components/recursos/IndiceArticulo';
import { IslaWeb } from '@/components/web/IslaWeb';
import { PieWeb } from '@/components/web/PieWeb';
import { captchaDeServidorListo } from '@/lib/auth/captcha-servidor';
import { CTA_ALTA, GRATIS_CON_LIMITES, LIMITES_GRATIS } from '@/lib/landing/founding-gratis';
import { LEGAL } from '@/lib/legal-info';
import { elegirRelacionados, relacionadasDeProducto } from '@/lib/recursos/articulos/relacionados';
import { RECURSOS_DESCARGABLES, type SlugDescarga } from '@/lib/recursos/descargas';
import { fechaCorta, type CategoriaRecursos } from '@/lib/recursos/guias';
import { FOTO_DESCARGA, FRANJA, fotosDeSeccion, imagenBlog, portadaDeGuia } from '@/lib/recursos/imagenes';
import { FIRMA_GUIAS } from '@/lib/recursos/schema';
import { TARJETAS, tarjeta } from '@/lib/recursos/tarjetas';
import { PAGINAS } from '@/lib/seo/paginas';
import './blog.css';

// El armazón de una guía del blog (rediseño del 26-dic-2026, a la manera del blog de Shopify; las medidas, en blog.css):
// barra del blog, franja de alta, titular, portada, tres columnas (índice, texto y lateral), «Sigue leyendo», la descarga
// del pie y la llamada final. Lo usan los artículos escritos como datos (ArticuloDatos) y las cinco guías con página propia.
//
// Con el slug basta para la portada, la fecha, la sección y las relacionadas: salen de lib/recursos.

/** Lo que se ofrece al lado del texto según de qué va la guía. Ninguna guía se ofrece a sí misma. */
const DE_APOYO: Record<CategoriaRecursos, { slug: string; titulo: string; texto: string; boton: string }> = {
  abrir: { slug: 'rentabilidad-estudio-de-pilates', titulo: 'El modelo de tu estudio a 12 meses', texto: 'Tu año mes a mes, en Excel, con la ocupación que necesitas para cubrir costes.', boton: 'Ver el modelo' },
  rentabilidad: { slug: 'bonos-de-pilates', titulo: 'La calculadora de bonos', texto: 'Cuánto sale cada sesión según el descuento, y si algún bono queda por debajo de tu coste.', boton: 'Abrir la calculadora' },
  operacion: { slug: 'como-gestionar-un-estudio-de-pilates', titulo: 'El checklist del cierre de mes', texto: 'Lo que revisar cada mes en clientes, clases, equipo, dinero y local.', boton: 'Ver el checklist' },
  sustituciones: { slug: 'cubrir-baja-instructora', titulo: 'Cubrir una baja, paso a paso', texto: 'A quién avisar, en qué orden y qué decir a los clientes.', boton: 'Leer la guía' },
  software: { slug: 'mejor-software-para-estudios-de-pilates', titulo: '13 programas, comparados', texto: 'Precio, permanencia y qué hace bien cada uno, para Pilates, yoga y barre.', boton: 'Ver la comparativa' },
  espana: { slug: 'iva-clases-de-pilates', titulo: 'El IVA de tus clases', texto: 'Qué tipo se aplica a cada clase y qué cambia si eres autónomo o sociedad.', boton: 'Leer la guía' },
};

const SIZES_PORTADA = '(max-width: 1420px) calc(100vw - 32px), 1388px';
const SIZES_INTERIOR = '(max-width: 706px) calc(100vw - 32px), 674px';

/** Las fotos que van en una sección de la guía, con el pie que dice por qué están ahí. */
export function FotosDeSeccion({ slug, seccion }: { slug: string; seccion: string }) {
  return fotosDeSeccion(slug, seccion).map((f) => (
    <figure key={f.archivo}>
      <FotoBlog foto={f} sizes={SIZES_INTERIOR} />
      {f.pie && <figcaption>{f.pie}</figcaption>}
    </figure>
  ));
}

/** «Pon en marcha tu estudio»: la llamada de debajo de la entrada. */
export function CajaEmpieza() {
  return (
    <div className="blg-caja">
      <p style={{ margin: 0, fontSize: 24, lineHeight: 1.33, color: 'var(--b-tinta)' }}>Pon en marcha tu estudio con Tentare</p>
      <p>Reservas, bonos, cobros y la app de tu estudio con tu marca, en un solo sitio.</p>
      <Link href="/crear-estudio" className="blg-boton">{CTA_ALTA}</Link>
      <p className="blg-letra-chica">{GRATIS_CON_LIMITES}.</p>
    </div>
  );
}

export function ArticleShell({ slug, title, intro, readTime, toc, cta, descargas = [], children }: {
  slug: string;
  title: string;
  intro: string;
  readTime: string;
  toc: TocItem[];
  /** La llamada final. Sin `enlace`, lleva al alta. */
  cta: { titulo: string; texto?: string; enlace?: { href: string; texto: string } };
  /** Las descargas que la guía ya ofrece dentro del texto: la del pie será otra. */
  descargas?: string[];
  children: React.ReactNode;
}) {
  const guia = tarjeta(slug);
  const portada = portadaDeGuia(slug);
  const apoyo = DE_APOYO[guia.categoria].slug === slug ? DE_APOYO.software : DE_APOYO[guia.categoria];
  const url = `${LEGAL.url}/recursos/${slug}`;
  const deProducto = relacionadasDeProducto(guia, TARJETAS)
    .map((href) => ({ href, etiqueta: PAGINAS.find((p) => p.path === href)?.etiqueta ?? href }));
  const delPie: SlugDescarga = descargas.includes('mensajes-llenar-clases-recuperar-alumnas') ? 'checklist-mensual-estudio-de-pilates' : 'mensajes-llenar-clases-recuperar-alumnas';
  const descarga = RECURSOS_DESCARGABLES[delPie];

  return (
    <div className="blg">
      <OrganizationStructuredData />
      <IslaWeb />
      <BarraBlog actual={guia.categoria} />

      <aside className="blg-franja" aria-label="Empieza con Tentare">
        {FRANJA.map((f) => <FotoBlog key={f} foto={imagenBlog(f)} sizes="160px" decorativa />)}
        <p className="blg-franja-titulo">Empieza hoy con Tentare</p>
        <p>Pon en marcha las reservas de tu estudio hoy mismo y usa estas guías para abrir, llenar las clases y cobrar sin perseguir a nadie.</p>
        <div className="blg-franja-botones">
          <Link href="/crear-estudio" className="blg-boton">{CTA_ALTA}</Link>
          <Link href="/precios" className="blg-boton blg-boton--linea">Ver precios</Link>
        </div>
      </aside>

      <main>
        <header className="art-head">
          <nav aria-label="Migas de pan" className="art-migas">
            <ol>
              <li><Link href="/recursos">Blog</Link></li>
              <li><Link href={`/recursos#${guia.categoria}`}>{guia.seccion}</Link></li>
            </ol>
          </nav>
          <h1 className="blg-t1">{title}</h1>
          <p className="art-dek">{intro}</p>
        </header>

        {portada && (
          <figure className="art-portada blg-ancho">
            <FotoBlog foto={portada} sizes={SIZES_PORTADA} prioritaria />
            {portada.pie && <figcaption>{portada.pie}</figcaption>}
          </figure>
        )}

        <div className="blg-ancho art-columnas">
          <p className="art-byline">
            Por {FIRMA_GUIAS}
            <span>
              {guia.actualizado ? 'Actualizado el' : 'Publicado el'} <time dateTime={guia.fecha}>{fechaCorta(guia.fecha)}</time> · {readTime}
            </span>
          </p>

          <div className="art-izquierda">
            <div className="art-izquierda-fija">
              <IndiceArticulo items={toc} />
              <Link href="/crear-estudio" className="blg-menta">
                <span>Tu estudio, con las reservas en marcha. <b>Gratis.</b></span>
                <em>{CTA_ALTA} <span aria-hidden>↗</span></em>
              </Link>
            </div>
          </div>

          <article className="art-body">
            {children}
            <footer className="art-fin">
              <p>
                Por {FIRMA_GUIAS}
                <span>Publicado el <time dateTime={guia.publicado}>{fechaCorta(guia.publicado)}</time> · <Link href="/sobre-tentare#como-escribimos">Cómo escribimos las guías</Link></span>
              </p>
              <div className="art-compartir">
                Compartir
                <ul>
                  <li><a href={`https://wa.me/?text=${encodeURIComponent(`${title} ${url}`)}`} target="_blank" rel="noopener noreferrer" aria-label="Compartir por WhatsApp"><WhatsAppIcon size={20} /></a></li>
                  <li><a href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`} target="_blank" rel="noopener noreferrer" aria-label="Compartir en LinkedIn"><span aria-hidden>in</span></a></li>
                  <li><a href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`} target="_blank" rel="noopener noreferrer" aria-label="Compartir en Facebook"><span aria-hidden>f</span></a></li>
                </ul>
              </div>
            </footer>
          </article>

          <aside className="art-lateral" aria-label="También te puede servir">
            <div className="blg-aparte">
              <p>{apoyo.titulo}</p>
              <p>{apoyo.texto}</p>
              <Link href={`/recursos/${apoyo.slug}`} className="blg-boton blg-boton--linea">{apoyo.boton}</Link>
            </div>
            <div className="blg-app">
              <Image src="/producto/portadas/movil-app-estudio-pilates.webp" alt="" width={880} height={440} sizes="253px" />
              <p>La app de tu estudio, con tu marca</p>
              <Link href="/funcionalidades/app-para-alumnas" className="blg-boton">Ver la app</Link>
            </div>
            <div className="blg-aparte">
              <p>¿Vienes de otro programa?</p>
              <p>Cámbiate a Tentare sin perder clientes, bonos ni historial.</p>
              <Link href="/soluciones/cambiar-de-software" className="blg-boton blg-boton--linea">Cambiar de software</Link>
            </div>
          </aside>
        </div>

        <ArticulosRelacionados guias={elegirRelacionados(slug, TARJETAS)} deProducto={deProducto} />

        {/* Sin captcha de servidor, la ruta de descargas responde 503 a todo: mejor no enseñar un formulario que siempre falla. */}
        {captchaDeServidorListo() && (
          <aside className="blg-oscura" aria-label="Descarga gratuita">
            <FotoBlog foto={imagenBlog(FOTO_DESCARGA)} sizes="(max-width: 760px) 100vw, 50vw" />
            <div className="blg-oscura-texto">
              <DescargaAlLlegar recurso={delPie} formato={descarga.formato} llamada={descarga.llamada} promesa={descarga.promesa} />
            </div>
          </aside>
        )}

        <section className="blg-cierre" aria-labelledby="empieza">
          <h2 id="empieza" className="blg-t1">{cta.titulo}</h2>
          {cta.texto && <p>{cta.texto}</p>}
          <Link href={cta.enlace?.href ?? '/crear-estudio'} className="blg-boton blg-boton--grande">{cta.enlace?.texto ?? CTA_ALTA}</Link>
          {!cta.enlace && !cta.texto?.includes(LIMITES_GRATIS) && <p className="blg-letra-chica">{GRATIS_CON_LIMITES}, sin permanencia.</p>}
        </section>
      </main>

      <PieWeb />
    </div>
  );
}
