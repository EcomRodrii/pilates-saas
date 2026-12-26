import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, ArrowRightLeft, CircleHelp, GraduationCap, Headset } from 'lucide-react';
import { PageShell } from '@/components/recursos/PageShell';
import { IslaWeb } from '@/components/web/IslaWeb';
import { PieWeb } from '@/components/web/PieWeb';
import { FranjaOferta } from '@/components/web/FranjaOferta';
import { FaqStructuredData, PageBreadcrumb, PaginaStructuredData } from '@/components/recursos/ArticleStructuredData';
import { OrganizationStructuredData } from '@/components/OrganizationStructuredData';
import { FAQ_ITEMS } from '@/components/landing/data';
import { ALTA } from '@/components/landing/enlaces';
import { estadoDemo } from '@/lib/demo/interruptor';
import { CTA_ALTA, GRATIS_RESERVAS_MES, LIMITES_GRATIS, PRECIO_FOUNDING_PAGO, SI_PASAS, TOPE_GRATIS, precioMesWeb } from '@/lib/landing/founding-gratis';
import { logosClientesLanding } from '@/lib/landing/logos-clientes-servidor';
import { paginaDe, urlDe } from '@/lib/seo/paginas';
import '@/components/comparativa/comparativa.css';

const PATH = '/comparativa';
const pagina = paginaDe(PATH)!;

// Los logotipos de la franja de estudios se leen en servidor (solo con consentimiento), como en la home.
export const revalidate = 3600;

export const metadata: Metadata = {
  title: pagina.titulo,
  description: pagina.descripcion,
  alternates: { canonical: urlDe(PATH) },
  openGraph: {
    siteName: 'Tentare',
    type: 'website',
    title: pagina.titulo,
    description: 'Las diferencias que se notan cada día y cada fin de mes en un estudio de Pilates en España.',
    url: urlDe(PATH),
    images: [{ url: '/comparativa/opengraph-image' }],
  },
};

// Mismo orden que las columnas de la tabla ROWS de abajo (bsport, momence,
// eversports, mindbody, timp, lorari, bonsai, glofox, viday, gesyoga,
// bookyway, deporweb, flowstark) — si se reordena aquí, hay que reordenar
// las celdas del <tbody> también, o la cabecera deja de casar con los datos.
//
// Los últimos 5 (ViDay, GesYoga, BookyWay, DeporWeb, Flowstark) no son los
// competidores "conocidos" habituales — son los que de verdad aparecen en
// el SERP español para "gestión pilates"/"gestión centros de pilates", las
// únicas 2 queries con volumen real en Search Console verificadas el
// 20-ago-2026. Se añadieron tras esa auditoría, no antes.
const COMPETITORS = [
  { slug: 'tentare-vs-bsport', name: 'bsport' },
  { slug: 'tentare-vs-momence', name: 'Momence' },
  { slug: 'tentare-vs-eversports', name: 'Eversports' },
  { slug: 'tentare-vs-mindbody', name: 'Mindbody' },
  { slug: 'tentare-vs-timp', name: 'TIMP' },
  { slug: 'tentare-vs-lorari', name: 'Lorari' },
  { slug: 'tentare-vs-bonsai', name: 'Bonsai' },
  { slug: 'tentare-vs-glofox', name: 'Glofox' },
  { slug: 'tentare-vs-viday', name: 'ViDay' },
  { slug: 'tentare-vs-gesyoga', name: 'GesYoga' },
  { slug: 'tentare-vs-bookyway', name: 'BookyWay' },
  { slug: 'tentare-vs-deporweb', name: 'DeporWeb' },
  { slug: 'tentare-vs-flowstark', name: 'Flowstark' },
];

type Verdict = 'yes' | 'no' | 'partial';

const MARCAS: Record<Verdict, { simbolo: string; clase: string }> = {
  yes: { simbolo: '✓', clase: 'cm-si' }, no: { simbolo: '✗', clase: 'cm-no' }, partial: { simbolo: '≈', clase: 'cm-casi' },
};

function Mark({ v, label }: { v: Verdict; label: string }) {
  return <><span className={`cm-v ${MARCAS[v].clase}`}>{MARCAS[v].simbolo}</span> {label}</>;
}

// Cada celda es lo que CONSTA en la web pública del competidor, con la fecha de
// la revisión (23-sep-2026) y la fuente en su página 1 a 1. «No consta» significa
// que su web pública no lo indica: no que no exista, y nunca se rellena con «sí»
// ni con «no». Una versión anterior de esta tabla atribuía a los competidores
// contratos anuales, comisiones y sedes de alojamiento que nadie había
// comprobado; eso no vuelve a entrar. Glofox: su columna sale de nuestra guía
// (texto del fundador) y solo lleva lo que ella dice.
const ROWS: {
  feature: string;
  tentare: [Verdict, string];
  bsport: [Verdict, string];
  momence: [Verdict, string];
  eversports: [Verdict, string];
  mindbody: [Verdict, string];
  timp: [Verdict, string];
  lorari: [Verdict, string];
  bonsai: [Verdict, string];
  glofox: [Verdict, string];
  viday: [Verdict, string];
  gesyoga: [Verdict, string];
  bookyway: [Verdict, string];
  deporweb: [Verdict, string];
  flowstark: [Verdict, string];
}[] = [
  {
    feature: 'Precio público en la web',
    tentare: ['yes', 'Gratis hasta 150 reservas en los últimos 30 días; si pasas de ahí, 29 €/mes con IVA'],
    bsport: ['no', 'Pide presupuesto'],
    momence: ['no', 'Pide hablar con ellos'],
    eversports: ['yes', 'Desde 33 €/mes + IVA'],
    mindbody: ['partial', 'Desde 99 €/mes por ubicación'],
    timp: ['yes', 'Desde 50 €/mes'],
    lorari: ['yes', '16 €/mes + IVA (12 € pagando el año)'],
    bonsai: ['yes', 'Gratis (3 % extra) o 29 €/mes + IVA'],
    glofox: ['partial', 'Desde 99 USD/mes'],
    viday: ['yes', 'Desde 39 €/mes + IVA'],
    gesyoga: ['yes', 'Desde 12 €/mes + IVA'],
    bookyway: ['partial', '1,50 € por usuario adicional'],
    deporweb: ['no', 'No publica cifras'],
    flowstark: ['yes', 'Gratis (50 clientes) o 19 €/mes'],
  },
  {
    feature: 'Sin permanencia',
    tentare: ['yes', 'Sí, mes a mes'],
    bsport: ['partial', 'No consta'],
    momence: ['partial', 'No consta'],
    eversports: ['partial', 'No consta; el plan anual se factura por año'],
    mindbody: ['partial', 'Depende del plan'],
    timp: ['partial', 'Mínimo de 3 meses en la mayoría de planes'],
    lorari: ['yes', 'Cancela cuando quieras'],
    bonsai: ['partial', 'Mensual sin compromiso; anual por adelantado'],
    glofox: ['partial', 'No consta'],
    viday: ['yes', 'Sí'],
    gesyoga: ['partial', 'No consta'],
    bookyway: ['yes', 'Sin suscripción'],
    deporweb: ['partial', 'No consta'],
    flowstark: ['yes', 'Cancela cuando quieras'],
  },
  {
    feature: 'Facturación España (Veri*factu)',
    tentare: ['partial', 'Facturas numeradas; Veri*Factu, todavía no activo'],
    bsport: ['yes', 'Sí, activándolo con su gestor de cuenta'],
    momence: ['partial', 'No consta'],
    eversports: ['yes', 'Sí, por 10 €/mes más por centro'],
    mindbody: ['partial', 'No consta'],
    timp: ['yes', 'Sí, con TicketBAI'],
    lorari: ['partial', 'No consta'],
    bonsai: ['partial', 'No consta'],
    glofox: ['partial', 'No consta'],
    viday: ['yes', 'Sí, con TicketBAI'],
    gesyoga: ['yes', 'Sí (en modo ERP)'],
    bookyway: ['partial', 'No consta'],
    deporweb: ['partial', 'Artículos y webinars; no consta certificación'],
    flowstark: ['partial', 'No consta'],
  },
  {
    feature: 'Datos alojados en la UE',
    tentare: ['yes', 'Base de datos en la UE; algunos proveedores, fuera'],
    bsport: ['partial', 'No consta'],
    momence: ['partial', 'No consta'],
    eversports: ['partial', 'No consta'],
    mindbody: ['partial', 'No consta'],
    timp: ['partial', 'No consta'],
    lorari: ['partial', 'No consta'],
    bonsai: ['yes', 'Servidores en la UE, según sus condiciones'],
    glofox: ['partial', 'No consta'],
    viday: ['partial', 'No consta'],
    gesyoga: ['partial', 'No consta'],
    bookyway: ['partial', 'No consta'],
    deporweb: ['partial', 'No consta'],
    flowstark: ['partial', 'No consta'],
  },
  {
    feature: 'Comisión por clientes nuevos del marketplace',
    tentare: ['yes', 'Sin marketplace'],
    bsport: ['partial', 'No consta'],
    momence: ['yes', 'Sin marketplace'],
    eversports: ['yes', 'Sin comisión por reservas de su app o web'],
    mindbody: ['partial', '20 % (tope 30 $) en la 1.ª compra'],
    timp: ['partial', 'TIMPY: comisión sin porcentaje público'],
    lorari: ['partial', 'No consta'],
    bonsai: ['partial', 'No consta'],
    glofox: ['partial', 'No consta'],
    viday: ['partial', 'No consta'],
    gesyoga: ['partial', 'No consta'],
    bookyway: ['yes', 'No es un agregador'],
    deporweb: ['partial', 'No consta'],
    flowstark: ['partial', 'No consta'],
  },
  {
    feature: 'Sustitución de instructores',
    tentare: ['yes', 'Con tu visto bueno; autónoma en gratis, Estudio y Cadena, o con complemento de 12 €/mes'],
    bsport: ['yes', 'Sustituciones automáticas'],
    momence: ['yes', 'Automatiza sustituciones'],
    eversports: ['yes', 'Gestión de sustituciones'],
    mindbody: ['partial', 'No consta'],
    timp: ['partial', 'No consta'],
    lorari: ['partial', 'No consta'],
    bonsai: ['partial', 'No consta'],
    glofox: ['partial', 'No consta'],
    viday: ['partial', 'No consta'],
    gesyoga: ['partial', 'No consta'],
    bookyway: ['partial', 'No consta'],
    deporweb: ['partial', 'No consta'],
    flowstark: ['partial', 'No consta'],
  },
  {
    feature: 'Elegir plaza o reformer al reservar',
    tentare: ['yes', 'Si la sala tiene sus puestos definidos'],
    bsport: ['yes', 'Selección de plazas'], // pro.bsport.io, revisado el 7-oct-2026
    momence: ['yes', 'Spot scheduling'],
    eversports: ['yes', 'Spot booking'],
    mindbody: ['yes', 'Pick-a-Spot (plan Accelerate)'],
    timp: ['partial', 'No consta'],
    lorari: ['partial', 'No consta'],
    bonsai: ['partial', 'No consta'],
    glofox: ['partial', 'No consta'],
    viday: ['partial', 'No consta'],
    gesyoga: ['partial', 'No consta'],
    bookyway: ['partial', 'No consta'],
    deporweb: ['partial', 'No consta'],
    flowstark: ['partial', 'No consta'],
  },
];

// El logotipo de cada programa, tomado de su propia web. `entintar`: su archivo viene en blanco. `conNombre`: es solo el
// icono y se acompaña del nombre.
const LOGOS: Record<string, { src: string; ancho: number; alto: number; entintar?: boolean; conNombre?: boolean }> = {
  bsport: { src: 'bsport.svg', ancho: 92, alto: 32 },
  momence: { src: 'momence.svg', ancho: 228, alto: 28, entintar: true },
  eversports: { src: 'eversports.svg', ancho: 196, alto: 40 },
  mindbody: { src: 'mindbody.svg', ancho: 191, alto: 40 },
  timp: { src: 'timp.webp', ancho: 149, alto: 40 },
  lorari: { src: 'lorari.png', ancho: 40, alto: 40, conNombre: true },
  bonsai: { src: 'bonsai.svg', ancho: 168, alto: 40 },
  glofox: { src: 'glofox-logo.svg', ancho: 155, alto: 48 },
  viday: { src: 'viday-logo.webp', ancho: 136, alto: 48 },
  gesyoga: { src: 'gesyoga-logo.webp', ancho: 158, alto: 48 },
  bookyway: { src: 'bookyway-logo.png', ancho: 185, alto: 48, entintar: true },
  deporweb: { src: 'deporweb-logo.webp', ancho: 136, alto: 48 },
  flowstark: { src: 'flowstark-logo.png', ancho: 40, alto: 40, conNombre: true },
};

type Clave = Exclude<keyof (typeof ROWS)[number], 'feature'>;
const claveDe = (slug: string) => slug.replace('tentare-vs-', '') as Clave;

// Las preguntas de la home que le sirven a quien está comparando.
// (25-dic-2026: buscaban «alumnas» cuando los textos ya decían «clientes», y dos de las cinco no salían.)
const DE_LA_HOME = FAQ_ITEMS.filter((p) => /traer mis clientes|permanencia|datos de mi estudio|cobro a mis clientes|tienen una app/i.test(p.q));

// Las tres alternativas que más se buscan, contestadas aquí y no solo en su guía. Cada dato del
// competidor sale de la tabla de su página (su web pública, con fuente y fecha), y se dice cuándo
// encaja mejor el otro: una respuesta que no lo diga no le sirve a nadie, tampoco a un buscador con IA.
const ALTERNATIVAS = [
  {
    q: '¿Qué alternativa a TIMP hay para un estudio de Pilates?',
    a: `Tentare es una alternativa a TIMP pensada para estudios de clases: plaza por reformer, plazas fijas, recuperaciones, bonos y cobros en un solo programa. TIMP publica desde 50 € al mes para un profesional y sube según cuántos tengas; Tentare no cobra por instructor, es gratis ${LIMITES_GRATIS} y no tiene permanencia. Si tu negocio es fisioterapia, estética o una academia, TIMP cubre más tipos de actividad.`,
  },
  {
    q: '¿Qué alternativa a bsport hay en España con el precio público?',
    a: `Tentare publica su precio: gratis ${LIMITES_GRATIS} y, si pasas de ahí, ${PRECIO_FOUNDING_PAGO} € al mes con IVA, sin permanencia. bsport no publica sus tarifas y hay que pedir presupuesto. Si quieres una app publicada en las tiendas con el nombre de tu estudio, bsport la incluye en sus planes superiores; en Tentare, tus clientes ven tu marca dentro de la app Tentare o en la que añaden desde el navegador.`,
  },
  {
    q: '¿Y una alternativa a Momence en español?',
    a: `Tentare: el panel, la app de los clientes y el soporte están en español, y el precio está en la web (gratis ${LIMITES_GRATIS}, sin permanencia). La web de Momence está en inglés y no publica precios. Si eres una franquicia de seis sedes o más y necesitas un panel que las sume todas, Momence lo tiene; en Tentare trabajas en una sede cada vez.`,
  },
] as const;

const PREGUNTAS = [...ALTERNATIVAS, ...DE_LA_HOME];

const AYUDAS = [
  { href: '/ayuda', titulo: 'Centro de ayuda', texto: 'Guías paso a paso de cada parte del panel.', Icono: CircleHelp },
  { href: '/soporte', titulo: 'Soporte', texto: 'Escríbenos por WhatsApp o correo: te responde una persona.', Icono: Headset },
  { href: '/academy', titulo: 'Academy', texto: 'Aprende a usar Tentare con los datos de tu estudio.', Icono: GraduationCap },
  { href: '/soluciones/cambiar-de-software', titulo: 'Cambiar de software', texto: 'Qué se puede traer de tu programa actual y qué no.', Icono: ArrowRightLeft },
];

function Punto({ titulo, texto, enlace, href }: { titulo: string; texto: string; enlace: string; href: string }) {
  return (
    <div className="cm-punto">
      <h4>{titulo}</h4>
      <p>{texto}</p>
      <Link href={href} className="cm-enlace">{enlace}</Link>
    </div>
  );
}

export default async function ComparativaPage() {
  const estudios = await logosClientesLanding();
  const demoHref = estadoDemo(process.env.DEMO_PERSONALIZADA).boton ? '/demo' : '/#contacto';
  const cifras = [
    { n: '0 %', t: 'de comisión sobre tus cobros', d: 'Pagas la tarifa de Stripe por procesar cada pago; Tentare no añade nada.', nota: 1 },
    { n: String(GRATIS_RESERVAS_MES), t: 'reservas gratis en los últimos 30 días', d: `Si pasas de ahí, ${PRECIO_FOUNDING_PAGO} € al mes con IVA.`, nota: 2 },
    { n: String(COMPETITORS.length), t: 'programas comparados', d: 'Cada dato, con su fuente en la página de cada comparativa.', nota: 3 },
    { n: '0', t: 'meses de permanencia', d: 'Pagas mes a mes y te vas cuando quieras, con tus datos.', nota: 2 },
  ];

  return (
    <PageShell>
      <OrganizationStructuredData />
      <PageBreadcrumb path="/comparativa" name="Comparativa" />
      <PaginaStructuredData path="/comparativa" tipo="CollectionPage" />
      <FaqStructuredData items={PREGUNTAS} />
      {/* La cabecera va FUERA de `.cmps`: sus reglas de enlaces pisarían las del menú. */}
      <FranjaOferta />
      <IslaWeb plana />
      <div className="cmps">

        <div className="cm-fondo">
          <header className="cm-ancho cm-heroe">
            <div>
              <p className="cm-ojo">★ El software Nº1 para estudios de Pilates</p>
              <h1>
                {/* La búsqueda de esta página es la comparativa y los precios de los
                    13 rivales; «el mejor software» (la lista editorial) es de
                    /recursos/mejor-software-para-estudios-de-pilates. */}
                <span className="cm-categoria">Comparativa de software para estudios de Pilates: precios y funciones</span>{' '}
                Tentare frente a los 13 software con los que más se compara.
              </h1>
              <p className="cm-sub">Para un <strong>estudio de Pilates en España</strong>, Tentare gana donde se nota cada día y cada fin de mes: precio público, sin comisión sobre tus cobros, plazas fijas y una app con tu marca. Compáralo por tu cuenta.</p>
              <div className="cm-acciones">
                <Link href={ALTA} className="cm-boton cm-negro">{CTA_ALTA}</Link>
                <Link href={demoHref} className="cm-boton">Pedir una demo</Link>
              </div>
              <p className="cm-guia">
                ¿Prefieres una guía con criterios para elegir, programa por programa? Lee{' '}
                <Link href="/recursos/mejor-software-para-estudios-de-pilates" className="cm-enlace">el mejor software para estudios de Pilates, yoga y barre en 2026</Link>.
              </p>
            </div>
            <figure className="cm-collage">
              <div className="cm-marco"><Image src="/assets/foto-reformer.webp" alt="Una clase de Pilates en reformer" title="Clase de reformer" width={1400} height={1620} sizes="(max-width: 1000px) 60vw, 360px" priority /></div>
              {/* Lo flotante es decorado: la captura (datos de muestra) y una clase de ejemplo. */}
              <div className="cm-flota cm-panel" aria-hidden="true"><Image src="/landing-nueva/calendario-clases-software-estudio-pilates-1000.webp" alt="" width={1440} height={895} sizes="(max-width: 1000px) 60vw, 400px" /></div>
              <div className="cm-flota cm-clase" aria-hidden="true"><b>Reformer · 18:00</b><span>8 de 8 plazas · 2 en lista de espera</span><i className="cm-barra" /><span>Ejemplo</span></div>
            </figure>
          </header>
          <ul className="cm-ancho cm-cifras">
            {cifras.map((c) => (
              <li key={c.t}><p className="cm-n">{c.n}</p><p className="cm-t">{c.t}<sup>{c.nota}</sup></p><p className="cm-d">{c.d}</p></li>
            ))}
          </ul>
        </div>

        <section className="cm-seccion cm-gris" aria-labelledby="cm-uno-a-uno">
          <div className="cm-ancho">
            <p className="cm-ojo">Comparativas 1 a 1</p>
            <h2 id="cm-uno-a-uno">Tentare frente a cada programa, en detalle</h2>
            <p className="cm-sub">Cada guía compara el precio, las funciones y cómo cambiar. Debajo de cada logotipo, el precio que su web publica.</p>
            <ul className="cm-rivales">
              {COMPETITORS.map((c) => {
                const logo = LOGOS[claveDe(c.slug)];
                return (
                  <li key={c.slug}>
                    <Link href={`/comparativa/${c.slug}`} className="cm-rival">
                      <span className="cm-marca">
                        {/* eslint-disable-next-line @next/next/no-img-element -- logotipos de terceros en SVG y mapa de bits, a su tamaño */}
                        <img src={`/comparativa/logos/${logo.src}`} alt={logo.conNombre ? '' : `Logotipo de ${c.name}`} width={logo.ancho} height={logo.alto} loading="lazy" className={[logo.entintar && 'cm-entintar', logo.conNombre && 'cm-icono'].filter(Boolean).join(' ') || undefined} />
                        {logo.conNombre && c.name}
                      </span>
                      <span className="cm-pie">
                        <span className="cm-precio">{ROWS[0][claveDe(c.slug)][1]}</span>
                        <span className="cm-enlace">Tentare vs {c.name}</span>
                      </span>
                    </Link>
                  </li>
                );
              })}
              <li>
                <Link href="/recursos/mejor-software-para-estudios-de-pilates" className="cm-rival">
                  <span className="cm-marca">Tentare</span>
                  <span className="cm-pie"><span className="cm-precio">Guía con criterios para elegir</span><span className="cm-enlace">El mejor software para Pilates, yoga y barre</span></span>
                </Link>
              </li>
            </ul>
            <div className="cm-cambia">
              <span className="cm-circulo"><ArrowRight size={24} aria-hidden /></span>
              <div>
                <h4>Cambia sin empezar de cero</h4>
                <p>El importador lee los CSV o Excel de tu programa actual: clientes, bonos, reservas y clases. Revisas un acta y, si algo no cuadra, lo deshaces. Las tarjetas guardadas no se pueden pasar.</p>
              </div>
              <Link href="/soluciones/cambiar-de-software" className="cm-boton cm-chico">Cómo cambiar de software</Link>
            </div>
          </div>
        </section>

        <section className="cm-seccion" aria-labelledby="cm-por-que">
          <div className="cm-ancho">
            <p className="cm-ojo">Por qué elegir Tentare</p>
            <h2 id="cm-por-que">Por qué un estudio elige Tentare</h2>
            <p className="cm-sub">Reservas, cobros y datos de tu estudio desde un único panel.</p>

            <div className="cm-bloque">
              <figure className="cm-visual">
                <Image className="cm-foto" src="/landing-nueva/mujer-ropa-deportiva-consulta-movil-960.webp" alt="Un cliente consulta su móvil" title="Reservar desde el móvil" width={960} height={1349} sizes="(max-width: 1000px) 80vw, 460px" />
                <div className="cm-flota cm-arriba" aria-hidden="true"><b>Plaza libre</b><span>La siguiente de la lista sube sola</span></div>
                <div className="cm-flota cm-abajo" aria-hidden="true"><b>Reserva confirmada</b><span>Reformer · jueves 18:00</span></div>
              </figure>
              <div className="cm-texto">
                <h3>Reservas y lista de espera</h3>
                <Punto titulo="Tus clientes reservan solas" texto="Desde la app con el nombre y los colores de tu estudio, o desde tu página de reservas." enlace="Ver reservas online" href="/funcionalidades/reservas-online" />
                <Punto titulo="La plaza que se libera no se pierde" texto="La lista de espera avisa y sube a la siguiente." enlace="Ver lista de espera" href="/funcionalidades/lista-de-espera" />
              </div>
            </div>

            <div className="cm-bloque cm-inverso">
              <figure className="cm-visual">
                <Image className="cm-foto" src="/landing-nueva/selfie-espejo-reformer-estudio-pilates-761.webp" alt="Un cliente sobre un reformer de Pilates" title="Foto en el espejo del estudio" width={761} height={1280} sizes="(max-width: 1000px) 80vw, 460px" />
                <div className="cm-flota cm-arriba" aria-hidden="true"><span>Pago recibido</span><b>120,00 €</b></div>
                <div className="cm-flota cm-abajo" aria-hidden="true"><b>Recibo y factura</b><span>Se generan con el cobro</span></div>
              </figure>
              <div className="cm-texto">
                <h3>Cobros y facturas</h3>
                <Punto titulo="Cuotas que se cobran solas" texto="Con la tarjeta guardada; si un cobro falla, se reintenta." enlace="Ver cobros recurrentes" href="/funcionalidades/cobros-recurrentes" />
                <Punto titulo="Cada cobro, con su papel" texto="Recibo siempre y, salvo en efectivo, su factura numerada." enlace="Ver facturación" href="/funcionalidades/facturacion" />
              </div>
            </div>

            <div className="cm-bloque">
              <figure className="cm-visual cm-pantallas">
                <div className="cm-pantalla"><Image src="/landing-nueva/panel-software-gestion-estudio-pilates-1800.webp" alt="El inicio del panel de Tentare con lo que hay que atender hoy (datos de muestra)" title="El panel de Tentare" width={1440} height={800} sizes="(max-width: 1000px) 90vw, 600px" /></div>
                <div className="cm-pantalla2"><Image src="/landing-nueva/informes-ingresos-ocupacion-software-estudio-pilates-1000.webp" alt="Los informes del panel de Tentare: lo cobrado y la ocupación del mes (datos de muestra)" title="Informes de ingresos y ocupación" width={1440} height={895} sizes="(max-width: 1000px) 80vw, 480px" /></div>
              </figure>
              <div className="cm-texto">
                <h3>Tu estudio de un vistazo</h3>
                <Punto titulo="Lo que necesita tu atención" texto="Qué falta por cobrar, qué clases van vacías y quién lleva semanas sin venir." enlace="Ver informes" href="/funcionalidades/informes-y-rentabilidad" />
                <Punto titulo="Pregúntale a Tentare" texto="Responde con los datos de tu estudio y no cambia nada sin tu visto bueno." enlace="Ver precios y planes" href="/precios" />
              </div>
            </div>

            <div className="cm-negra">
              <p>Compruébalo con tu propio estudio.<small>Sin permanencia. Sin sorpresas.</small></p>
              <Link href={ALTA} className="cm-boton cm-chico">{CTA_ALTA}</Link>
            </div>
          </div>
        </section>

        {estudios.length > 0 && (
          <section className="cm-seccion cm-verde" aria-labelledby="cm-estudios-t">
            <div className="cm-ancho">
              <h2 id="cm-estudios-t">Estudios que ya trabajan con Tentare</h2>
              <ul className="cm-estudios">
                {estudios.slice(0, 8).map((l) => (
                  <li key={l.logoUrl}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- logos de Supabase Storage de forma libre */}
                    <img src={l.logoUrl} alt={l.nombre} width={170} height={70} loading="lazy" />
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}

        <section className="cm-seccion" aria-labelledby="cm-planes-t">
          <div className="cm-ancho cm-precios">
            <div>
              <p className="cm-ojo">Precios</p>
              <h3 id="cm-planes-t">Planes para estudios de todos los tamaños</h3>
              <p className="cm-sub">Precio publicado, sin pedir presupuesto.</p>
              <div className="cm-acciones"><Link href="/precios" className="cm-boton cm-chico">Ver precios</Link></div>
            </div>
            <div className="cm-planes">
              <div><h4>Founding Studio · Gratis</h4><p>{TOPE_GRATIS}; {SI_PASAS}.</p><Link href={ALTA} className="cm-enlace">{CTA_ALTA}</Link></div>
              <div><h4>Estudio · {precioMesWeb('ESTUDIO')} €/mes</h4><p>Sin límite de clientes ni de reservas, con las oportunidades y el Autopilot de Rendimiento, y redacción con IA.</p><Link href="/precios" className="cm-enlace">Ver qué incluye</Link></div>
              <div><h4>Cadena · {precioMesWeb('CADENA')} €/mes</h4><p>Varias sedes en una sola cuenta, con catálogo común.</p><Link href="/#contacto" className="cm-enlace">Hablar con el equipo</Link></div>
            </div>
          </div>
        </section>

        <section className="cm-seccion" style={{ paddingTop: 0 }} aria-labelledby="cm-tabla-t">
          <div className="cm-ancho">
            <h2 id="cm-tabla-t">Tentare frente a los demás, dato por dato</h2>
            <p className="cm-sub">✓ sí · ✗ no · ≈ con matices, o no consta en su web.</p>
            <p className="cm-desliza">Desliza la tabla para ver todo →</p>
            <div className="cm-envuelve" role="region" aria-labelledby="cm-tabla-t" tabIndex={0}>
              <table>
                <thead>
                  <tr>
                    <th scope="col">Para tu estudio</th>
                    <th scope="col" className="cm-nos">Tentare</th>
                    {COMPETITORS.map((c) => <th key={c.slug} scope="col">{c.name}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {ROWS.map((r) => (
                    <tr key={r.feature}>
                      <th scope="row">{r.feature}</th>
                      <td className="cm-nos"><Mark v={r.tentare[0]} label={r.tentare[1]} /></td>
                      {COMPETITORS.map((c) => <td key={c.slug}><Mark v={r[claveDe(c.slug)][0]} label={r[claveDe(c.slug)][1]} /></td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="cm-aviso">Basado en la información pública de cada proveedor a 23 de septiembre de 2026, con la fuente en cada página 1 a 1 de arriba. «No consta» significa que su web pública no lo indica, no que no exista. Las funciones y precios cambian con el tiempo; verifica siempre con la fuente actual. bsport, Momence, Eversports, Mindbody, TIMP, Lorari, Bonsai, Glofox, ViDay, GesYoga, BookyWay, DeporWeb y Flowstark son marcas de sus respectivos propietarios; esta comparación es orientativa y sin ánimo de menoscabo.</p>
          </div>
        </section>

        <section className="cm-seccion cm-gris" aria-labelledby="cm-nohay-t">
          <div className="cm-ancho">
            <p className="cm-ojo">Para que lo sepas antes</p>
            <h2 id="cm-nohay-t">Lo que Tentare todavía no tiene.</h2>
            <div className="cm-nohay">
              <article>
                <h4>Una app con tu nombre en las tiendas</h4>
                <p>Tus clientes tienen la app de Tentare en App Store, con el logo y los colores de tu estudio dentro, y en cualquier móvil pueden instalarla desde el navegador con tu nombre y tu icono. Lo que no hay es una app publicada con el nombre de tu estudio, ni app de Tentare en Google Play. Bsport, Eversports, Mindbody y otros ofrecen apps propias para los clientes del estudio.</p>
              </article>
              <article>
                <h4>Un marketplace que te traiga clientes</h4>
                <p>Mindbody y Eversports tienen su propio marketplace de captación (Mindbody cobra hasta un 20 %, con tope, en la primera compra de cada cliente nuevo). Tentare no tiene marketplace, y tampoco cobra comisión por cliente nuevo.</p>
              </article>
            </div>
            <p className="cm-franqueza">Preferimos decírtelo antes de que lo descubras. Si algo de esto es imprescindible para ti hoy, escríbenos antes de probar y te decimos con franqueza si Tentare te sirve.</p>
          </div>
        </section>

        <section className="cm-seccion" aria-labelledby="cm-preguntas-t">
          <div className="cm-ancho">
            <h2 id="cm-preguntas-t" style={{ marginBottom: 24 }}>Preguntas sobre cambiar a Tentare</h2>
            {PREGUNTAS.map((p) => (
              <details key={p.q}><summary><span>{p.q}</span><i aria-hidden="true" /></summary><p>{p.a}</p></details>
            ))}
            <ol className="cm-notas">
              <li>Tarifas de Stripe aparte, según tu cuenta.</li>
              <li>Precios y condiciones en la página de precios.</li>
              <li>Fecha y fuentes de la revisión, bajo la tabla y en cada comparativa.</li>
            </ol>
          </div>
        </section>

        <div className="cm-ancho"><h2 className="cm-ayuda-titulo">La ayuda que necesitas para empezar</h2></div>
        <div className="cm-cola">
          <ul className="cm-ancho cm-ayudas">
            {AYUDAS.map((a) => (
              <li key={a.href}><Link href={a.href}><span className="cm-circulo"><a.Icono size={22} aria-hidden /></span><h4>{a.titulo}</h4><p>{a.texto}</p></Link></li>
            ))}
          </ul>
        </div>
      </div>

      <PieWeb />
    </PageShell>
  );
}
