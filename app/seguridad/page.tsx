import type { Metadata } from 'next';
import Link from 'next/link';
import { Check, X } from 'lucide-react';
import { Boton, HubShell } from '@/components/web/hub/Hub';
import { CierreCta } from '@/components/funcionalidades/bloques';
import { PortadaFuncion } from '@/components/funcionalidades/PortadaFuncion';
import { CTA_ALTA, GRATIS_CON_LIMITES } from '@/lib/landing/founding-gratis';
import { ArticleFaq } from '@/components/recursos/ArticleFaq';
import { FaqStructuredData, PageBreadcrumb, PaginaStructuredData } from '@/components/recursos/ArticleStructuredData';
import { FAQ_SEGURIDAD } from '@/lib/seo/faq-hubs';
import { OrganizationStructuredData } from '@/components/OrganizationStructuredData';
import { paginaDe, urlDe } from '@/lib/seo/paginas';
import '@/components/funcionalidades/funcion.css';
import '@/components/web/pagina.css';

const PATH = '/seguridad';
const pagina = paginaDe(PATH)!;

export const metadata: Metadata = {
  title: pagina.titulo,
  description: pagina.descripcion,
  alternates: { canonical: urlDe(PATH) },
  openGraph: {
    siteName: 'Tentare',
    type: 'website',
    title: pagina.titulo,
    description: 'Datos aislados por estudio, base de datos en la UE y diseñado con el RGPD en mente. Sin permanencia.',
    url: urlDe(PATH),
    images: [{ url: '/seguridad/opengraph-image' }],
  },
};

const PILLARS = [
  {
    title: 'Cada estudio, aislado',
    body: 'Seguridad a nivel de fila en todas las tablas de la base de datos: tu estudio accede únicamente a sus propios datos, nunca a los de otro. Es una barrera técnica, no solo una pantalla.',
  },
  {
    title: 'Datos en Europa, RGPD',
    body: 'La base de datos se aloja en la Unión Europea (Fráncfort). Algunos proveedores que usamos pueden tratar datos fuera de la UE: están listados, con su ubicación, en la política de privacidad.',
  },
  {
    title: 'Datos de salud, con consentimiento',
    body: 'La ficha clínica de tus clientes (lesiones, embarazo, condiciones) es categoría especial del RGPD. Se guarda con consentimiento explícito y acceso restringido por rol.',
  },
  {
    title: 'Facturas con numeración legal',
    body: 'Las facturas se emiten con numeración legal correlativa. Veri*Factu (la huella, el QR y el envío del registro a la AEAT) todavía no está activo en ningún estudio: hoy no llevan huella ni QR y no se envían a la AEAT.',
  },
  {
    title: 'Pagos que no tocan tu servidor',
    body: 'Los cobros se procesan con Stripe. Tentare no almacena los números de tarjeta de tus clientes — los gestiona el proveedor de pagos certificado.',
  },
  {
    title: 'Copias de seguridad',
    body: 'Guardamos una copia diaria fuera de la propia base de datos, en almacenamiento independiente. La restauración desde el panel está desactivada temporalmente: si necesitas recuperar datos, lo hacemos contigo desde soporte.',
  },
  {
    title: 'Acceso protegido',
    body: 'Inicio de sesión seguro con tu cuenta o con Google, permisos por rol para tu equipo, límites anti-abuso en las peticiones y monitorización continua de errores. Cada instructor ve solo lo que le corresponde.',
  },
  {
    title: 'Tus datos son tuyos',
    body: 'Sin permanencia y sin secuestro de datos. Puedes exportar tus clientes, tu historial y tus facturas cuando quieras. Si un día te vas, te llevas tus clientes, sus reservas, sus cobros y tus facturas.',
  },
];

const NEVER = [
  'No vendemos ni cedemos los datos de tus clientes a terceros para publicidad.',
  'No guardamos números de tarjeta en nuestros servidores.',
  'No te atamos con contratos de permanencia ni cobros por marcharte.',
];

export default function SeguridadPage() {
  return (
    <HubShell fija="otra">
      <OrganizationStructuredData />
      <PageBreadcrumb path={PATH} name="Seguridad" />
      <PaginaStructuredData path={PATH} />

      <header className="ft-hero">
        <div className="ft-hero-in">
          <div className="ft-hero-texto">
            <h1 className="hx-h1">
              <span className="hx-h1-cat">Seguridad y privacidad</span>{' '}
              <span className="hx-h1-promesa">Tus datos y los de tus clientes, protegidos.</span>
            </h1>
            <p className="hx-lead">Tentare gestiona información sensible de tu negocio y de tus clientes. Está construido desde el primer día para que esos datos estén aislados, alojados en Europa y bajo tu control.</p>
            <div className="hx-acciones">
              <Boton href="/crear-estudio">{CTA_ALTA}</Boton>
              <Link href="/privacidad" className="hx-boton-linea">Política de privacidad</Link>
            </div>
            <ul className="ft-lista">
              {['Base de datos en la UE', 'Diseñado con el RGPD en mente', 'Cifrado en tránsito', 'Sin permanencia'].map((t) => <li key={t}><Check size={17} strokeWidth={2.2} aria-hidden />{t}</li>)}
            </ul>
          </div>
          <PortadaFuncion
            path={PATH}
            pieza={{
              titulo: 'Dónde está cada cosa',
              filas: [
                { texto: 'La base de datos', detalle: 'Fráncfort, en la Unión Europea' },
                { texto: 'La copia diaria', detalle: 'Fuera de la base de datos, aparte' },
                { texto: 'Los números de tarjeta', detalle: 'En Stripe, nunca en Tentare' },
                { texto: 'La ficha de salud', detalle: 'Con consentimiento y acceso por rol' },
              ],
            }}
            descripcion="Dónde está cada cosa: la base de datos, en Fráncfort, en la Unión Europea; la copia diaria, en un almacenamiento aparte; los números de tarjeta, en Stripe y nunca en Tentare; y la ficha de salud, con consentimiento y acceso por rol."
          />
        </div>
      </header>

      <div className="pg-zona" style={{ paddingTop: 'clamp(48px, 6vw, 88px)' }}>
        <section className="ft-sec">
          <h2>Cómo los protegemos</h2>
          <div className="ft-sec-c">
            <dl className="ft-rej">
              {PILLARS.map((p) => (
                <div key={p.title}>
                  <dt>{p.title}</dt>
                  <dd>{p.body}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section className="ft-sec">
          <h2>Construido sobre infraestructura de referencia</h2>
          <div className="ft-sec-c">
            <dl className="ft-rej">
              {[['Supabase', 'Postgres + Auth'], ['Stripe', 'Pagos'], ['Cloudflare', 'Copias y antibots'], ['Sentry', 'Monitorización']].map(([quien, que]) => (
                <div key={quien}>
                  <dt>{quien}</dt>
                  <dd>{que}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section className="ft-sec">
          <h2>Lo que nunca hacemos con tus datos.</h2>
          <div className="ft-sec-c">
            <ul className="pg-lista pg-lista--no">
              {NEVER.map((t) => <li key={t}><X size={18} strokeWidth={2.2} aria-hidden />{t}</li>)}
            </ul>
            <p className="pg-nota">
              ¿Necesitas detalles para tu asesoría? Escríbenos a <a href="mailto:soporte@tentare.app">soporte@tentare.app</a>.
            </p>
          </div>
        </section>

        <section className="ft-sec" aria-labelledby="preguntas-frecuentes">
          <h2 id="preguntas-frecuentes">Preguntas frecuentes sobre tus datos</h2>
          <div className="ft-sec-c">
            <FaqStructuredData items={FAQ_SEGURIDAD} />
            <ArticleFaq items={FAQ_SEGURIDAD} />
          </div>
        </section>

        <CierreCta path={PATH} titulo="Tranquila con tus datos. Y con tu estudio." body={`${GRATIS_CON_LIMITES}, sin tarjeta y sin permanencia.`} />
      </div>
    </HubShell>
  );
}
