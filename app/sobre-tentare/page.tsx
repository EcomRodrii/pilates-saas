import type { Metadata } from 'next';
import Link from 'next/link';
import { HubShell } from '@/components/web/hub/Hub';
import { Foto } from '@/components/home-nueva/foto';
import { CierreCta } from '@/components/funcionalidades/bloques';
import { MiniaturaFuncion } from '@/components/funcionalidades/PortadaFuncion';
import { GRATIS_CON_LIMITES } from '@/lib/landing/founding-gratis';
import { PageBreadcrumb } from '@/components/recursos/ArticleStructuredData';
import { ID_ORGANIZACION, OrganizationStructuredData } from '@/components/OrganizationStructuredData';
import { LEGAL } from '@/lib/legal-info';
import { G2_URL } from '@/lib/seo/g2';
import { FaqStructuredData } from '@/components/recursos/ArticleStructuredData';
import { RESUMEN_PRODUCTO } from '@/lib/seo/resumen-producto';
import { paginaDe, urlDe } from '@/lib/seo/paginas';
import '@/components/funcionalidades/funcion.css';
import '@/components/web/pagina.css';

// «Sobre Tentare» (fase 5b del rediseño, 23-sep): la página de entidad. Es lo
// primero que un buscador —y una persona— busca para saber quién hay detrás y si
// es de fiar. Solo dice lo que es verificable en el propio sitio (titular y
// domicilio del aviso legal, contacto, precio público, sin permanencia). Nada de
// trayectoria, cifras ni clientes: si el fundador quiere contar su historia, es
// él quien la escribe (el copy público se propone, no se inventa — #2263).
//
// 7-oct-2026: gana «Cómo escribimos las guías y las comparativas» (#como-
// escribimos) y los datos propios que publicamos. Es el método que ya cumplen
// los artículos (lib/recursos/articulos/validar.ts: fuente y fecha en cada cifra
// de fuera, nada sin comprobar) y las comparativas («no consta», fecha de
// revisión): contado, para que la autoría de las guías —que enlaza aquí— tenga
// detrás un método y no solo un nombre.

const PATH = '/sobre-tentare';
const pagina = paginaDe(PATH)!;

export const metadata: Metadata = {
  title: pagina.titulo,
  description: pagina.descripcion,
  alternates: { canonical: urlDe(PATH) },
  twitter: { card: 'summary_large_image', title: pagina.titulo, description: pagina.descripcion },
  openGraph: { siteName: 'Tentare', type: 'website', locale: 'es_ES', title: pagina.titulo, description: pagina.descripcion, url: urlDe(PATH) },
};

const PRINCIPIOS = [
  { titulo: 'Precio público', texto: 'Los planes cuestan lo que dice la página de precios, IVA incluido. No hay que pedir presupuesto ni pasar por una demo para saberlo.' },
  { titulo: 'Sin permanencia', texto: 'Pagas mes a mes o por años, como prefieras. Si te vas, exportas tus clientes, reservas, suscripciones, recibos y pagos.' },
  { titulo: 'Una persona al otro lado', texto: 'El soporte es por WhatsApp o por email, en español, con alguien que sabe cómo funciona un estudio.' },
  { titulo: 'Lo que se dice, se cumple', texto: 'Cuando una función está en desarrollo lo escribimos así (por ejemplo, el envío automático de facturas a la AEAT), y cuando algo no lo hacemos, también.' },
];

const METODO = [
  'En las guías que terminan con una lista de «Fuentes», cada cifra que no es nuestra lleva su enlace y la fecha en que la consultamos.',
  'Si no hemos podido comprobar un dato, no lo escribimos.',
  'De otros programas solo contamos lo que consta en su web pública, con la fecha de la revisión. Si un dato no aparece, lo decimos así: «no consta».',
  'Los precios de los estudios salen de las tarifas que publican en su web: 80 estudios de 8 ciudades, revisados el 31 de diciembre de 2026.',
  'Cada guía dice cuándo se revisó por última vez.',
  'Somos parte interesada: Tentare es un software para estudios. Cuando una guía o una comparativa habla de Tentare, lo dice.',
  'Antes de publicarse, esas guías pasan una comprobación automática: que cada tabla de cifras diga de dónde salen, que cada fuente lleve su fecha, que sus enlaces existan y que no usen ninguna de las frases sobre Tentare que tenemos marcadas como no ciertas.',
];

const DATOS_PROPIOS = [
  { href: '/recursos/precio-clase-de-pilates', titulo: 'Precio de una clase de pilates', texto: 'Lo que cobran 80 estudios de 8 ciudades por reformer, suelo y privada.' },
  { href: '/recursos/bonos-de-pilates', titulo: 'Bonos de pilates', texto: 'Tamaños, descuentos y caducidades reales, con una calculadora de precios.' },
  { href: '/recursos/rentabilidad-estudio-de-pilates', titulo: 'Rentabilidad de un estudio', texto: 'La cuenta completa y una calculadora del punto de equilibrio.' },
  { href: '/recursos/precios-reformer-mat', titulo: 'Reformer vs. mat', texto: 'Coste por plaza y cuánto factura un reformer según la ocupación.' },
  { href: '/soluciones/estudio-de-pilates-reformer', titulo: 'Calculadora de plazas vacías', texto: 'Lo que cuestan al mes las plazas de reformer que no se reservan.' },
  { href: '/comparativa', titulo: 'Comparativa de 13 programas', texto: 'Precio, permanencia y funciones, con lo que consta en la web de cada uno.' },
];

export default function SobreTentarePage() {
  const ld = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'AboutPage',
        '@id': `${urlDe(PATH)}#pagina`,
        url: urlDe(PATH),
        name: pagina.titulo,
        inLanguage: 'es-ES',
        isPartOf: { '@id': `${LEGAL.url}/#web` },
        about: [{ '@id': ID_ORGANIZACION }, { '@id': `${LEGAL.url}/#software` }],
        dateModified: pagina.actualizado,
      },
    ],
  };

  return (
    <HubShell fija="otra">
      <OrganizationStructuredData />
      <FaqStructuredData items={RESUMEN_PRODUCTO.map(({ q, a }) => ({ q, a }))} />
      <PageBreadcrumb path={PATH} name="Sobre Tentare" />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />

      <header className="st-cab">
        <div className="st-cab-in">
          <h1>Sobre Tentare.</h1>
          <p className="st-entrada">
            Tentare es una plataforma española de gestión integral para centros y estudios boutique de Pilates (Reformer, Mat o suelo), yoga y barre. Centraliza las reservas, las plazas fijas, las recuperaciones, las membresías, los cobros, la facturación y el equipo en un solo panel, con una app con la marca de cada estudio para sus clientes.
          </p>
          <p><Link href="/marca">Consultar los recursos de marca</Link> · <Link href="/prensa">Sala de prensa</Link></p>
        </div>
      </header>

      <div className="pg-zona">
        <figure className="ft-pantalla">
          <Foto nombre="panel" alt="El inicio del panel de Tentare con datos de ejemplo: el estado del estudio y lo que hay que atender" sizes="(max-width: 1240px) 94vw, 1200px" prioridad />
          <figcaption>El inicio del panel, con datos de ejemplo.</figcaption>
        </figure>
      </div>

      <div className="pg-zona">
        <section id="producto" className="ft-sec" aria-labelledby="resumen-tentare">
          <h2 id="resumen-tentare">Tentare: producto, condiciones y disponibilidad</h2>
          <div className="ft-sec-c">
            <p>Resumen del producto revisado el <time dateTime="2026-12-25">25 de diciembre de 2026</time>. Cada respuesta enlaza la página que explica sus reglas.</p>
            {RESUMEN_PRODUCTO.map((item) => (
              <div key={item.id} id={item.id} className="st-respuesta">
                <h3>{item.q}</h3>
                <p>{item.a}</p>
                <ul aria-label={`Más información: ${item.q}`}>
                  {item.fuentes.map((fuente) => <li key={fuente.href}><Link href={fuente.href}>{fuente.texto}</Link></li>)}
                </ul>
              </div>
            ))}
          </div>
        </section>

        <section id="quien" className="ft-sec">
          <h2>Quién está detrás</h2>
          <div className="ft-sec-c">
            <p className="ft-entradilla">
              Tentare la fundó y la mantiene <strong><Link href="/blog/marcos-roca">{LEGAL.titular}</Link></strong>, desde {LEGAL.domicilio}. Las guías del{' '}
              <Link href="/recursos">blog</Link> las firma Tentare, y responde de ellas. Los datos del titular, tal como exige la ley, están en el <Link href="/legal">aviso legal</Link>.
            </p>
            <p>
              <a href="https://www.linkedin.com/company/tentare/" target="_blank" rel="noopener noreferrer">LinkedIn</a>
              <span aria-hidden> · </span>
              <a href="https://www.instagram.com/tentareapp/" target="_blank" rel="noopener noreferrer">Instagram</a>
              <span aria-hidden> · </span>
              <a href={G2_URL} target="_blank" rel="noopener noreferrer">Reseñas en G2</a>
            </p>
          </div>
        </section>

        <section className="ft-sec">
          <h2>Cómo trabajamos</h2>
          <div className="ft-sec-c">
            <dl className="ft-rej">
              {PRINCIPIOS.map((p) => (
                <div key={p.titulo}>
                  <dt>{p.titulo}</dt>
                  <dd>{p.texto}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section id="como-escribimos" className="ft-sec">
          <h2>Cómo escribimos las guías y las comparativas</h2>
          <div className="ft-sec-c">
            <p>Las guías de recursos y las comparativas siguen las mismas reglas:</p>
            <ol className="st-metodo">
              {METODO.map((m) => <li key={m}><span>{m}</span></li>)}
            </ol>
            <p>
              Si ves un dato desactualizado o un error, escríbenos a <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a> y lo corregimos.
            </p>
          </div>
        </section>

        <section className="pg-bloque">
          <h2 className="pg-h2">Datos y herramientas que publicamos</h2>
          <div className="st-datos" style={{ marginTop: 'clamp(24px, 3vw, 40px)' }}>
            {DATOS_PROPIOS.map((d) => (
              <Link key={d.href} href={d.href} className="hx-rel-card">
                <MiniaturaFuncion path={d.href} />
                <b>{d.titulo}</b>
                <span>{d.texto}</span>
              </Link>
            ))}
          </div>
        </section>

        <section className="ft-sec">
          <h2>Contacto</h2>
          <div className="ft-sec-c">
            <p className="ft-entradilla">
              Escríbenos a <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a> o por WhatsApp desde el botón de la web. Para la seguridad de tus datos, mira{' '}
              <Link href="/seguridad">cómo los protegemos</Link>.
            </p>
          </div>
        </section>

        <CierreCta path={PATH} titulo="Pruébalo con tu estudio de verdad." body={`${GRATIS_CON_LIMITES}, sin tarjeta y sin permanencia.`} />
      </div>
    </HubShell>
  );
}
