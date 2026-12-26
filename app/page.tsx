import type { Metadata } from 'next';
import { LandingCliente } from '@/components/landing/LandingCliente';
import { Cabecera } from '@/components/home-nueva/cabecera';
import { Confianza } from '@/components/home-nueva/confianza';
import { Diferencia } from '@/components/home-nueva/diferencia';
import { Revelar } from '@/components/home-nueva/revelar';
import { AppTentare, Cambio, Contacto, Heroe, LlamadaFinal, Preguntas, Precios, Producto, UnDia } from '@/components/home-nueva/secciones';
import { FranjaOferta } from '@/components/web/FranjaOferta';
import { PieWeb } from '@/components/web/PieWeb';
import { estadoDemo } from '@/lib/demo/interruptor';
import { variablePortada } from '@/app/_fuentes/fuentes-portada';
import '@/components/home-nueva/figma.css';
import { logosClientesLanding } from '@/lib/landing/logos-clientes-servidor';
import { paginaDe, urlDe } from '@/lib/seo/paginas';

// La franja de logos de clientes se lee en servidor (solo estudios con
// consentimiento, lib/landing/logos-clientes-servidor.ts): la home se regenera
// como mucho cada hora en vez de congelarse en el build. Un consentimiento que
// se retira tarda como mucho una hora en salir de la landing.
export const revalidate = 3600;

// La home tiene sus PROPIOS metadatos (fase 5 del SEO, 23-sep). Hasta entonces
// esta página era un componente de cliente, no podía exportarlos y heredaba
// título, descripción y canonical del layout raíz; y como el layout declaraba
// `canonical: '/'`, cualquier página nueva sin canonical propio habría quedado
// declarada como copia de la home. El canonical se quitó del layout
// (lib/seo/paginas.test.ts vigila que cada página indexable declare el suyo).
//
// Título, descripción y URL salen del registro (`paginaDe('/')`), la misma
// fuente que el sitemap y los tests: una sola frase, en un solo sitio.
const pagina = paginaDe('/')!;

const COMPARTIR = {
  titulo: 'Software de gestión para estudios de Pilates, Yoga y Barre',
  descripcion: 'Reservas y lista de espera, app con tu marca para tus clientes, bonos y cobros en un solo panel. Empieza gratis, sin tarjeta.',
  imagen: '/compartir/software-gestion-estudios-pilates-yoga-barre.jpg',
  alt: 'Tentare, software de gestión para estudios de Pilates, Yoga y Barre: el logo, estudios que lo usan y los informes del panel',
};

export const metadata: Metadata = {
  title: pagina.titulo,
  description: pagina.descripcion,
  alternates: { canonical: urlDe('/') },
  // Un `openGraph` de página SUSTITUYE al del layout entero (no se fusiona por
  // claves), así que repite las que el layout ponía: tipo, idioma y nombre.
  //
  // Lo que sale en la vista previa al compartir el enlace (WhatsApp, iMessage,
  // Telegram, LinkedIn...). El `<title>` y la descripción de arriba son los del
  // buscador y se quedan como están; esto es otro texto, para otra situación.
  //
  // La imagen es un JPG estático (scripts/miniaturas-compartir.mjs: el logo, los
  // de varios estudios y el panel) y NO un `app/opengraph-image.tsx`: con ese fichero-convención al lado
  // habría dos `og:image` en la misma página. Se declara aquí con URL absoluta (`metadataBase` del layout).
  openGraph: {
    siteName: 'Tentare',
    type: 'website',
    locale: 'es_ES',
    title: COMPARTIR.titulo,
    description: COMPARTIR.descripcion,
    url: urlDe('/'),
    images: [{ url: COMPARTIR.imagen, width: 1200, height: 630, alt: COMPARTIR.alt, type: 'image/jpeg' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: COMPARTIR.titulo,
    description: COMPARTIR.descripcion,
    images: [{ url: COMPARTIR.imagen, width: 1200, height: 630, alt: COMPARTIR.alt }],
  },
};

// La home nueva (nov-2026): el diseño de Figma de la diseñadora, en español, con la identidad y los datos reales de Tentare (planes y
// precios de `PLAN_INFO`, preguntas de `FAQ_ITEMS`, logos de estudios con consentimiento, el panel real en el héroe, el pie de la web
// pública). Sustituye a la home anterior (héroe + «Lo que antes te llevaba la tarde» + producto por áreas + momentos + etapas…).
//
// ⚠️ El <h1> es TEXTO en el HTML del servidor (e2e/landing-h1-texto.spec.ts) y dice la categoría que se busca, entera: «Software de
// gestión para estudios de Pilates, yoga y barre.». Los datos estructurados (JSON-LD) y la medición siguen
// en LandingCliente; aquí solo cambia lo que se ve.
//
// El enlace de la demo del héroe abre la demo personalizada (/demo) cuando está abierta a todos (lib/demo/interruptor.ts); si no, baja al contacto.

export default async function HomePage() {
  const logos = await logosClientesLanding();
  const demoHref = estadoDemo(process.env.DEMO_PERSONALIZADA).boton ? '/demo' : '#contacto';
  return (
    <LandingCliente conArmazonPropio>
      <div className={`lf ${variablePortada}`}>
        <Revelar />
        <FranjaOferta />
        <Cabecera />
        <main>
          <Heroe demoHref={demoHref} />
          <Confianza logos={logos} />
          <Diferencia />
          <UnDia />
          <Producto />
          <AppTentare />
          <Cambio />
          <LlamadaFinal />
          <Precios />
          <Preguntas />
          <Contacto />
        </main>
        <PieWeb />
      </div>
    </LandingCliente>
  );
}
