import type { Metadata } from 'next';
import Link from 'next/link';
import { HubShell } from '@/components/web/hub/Hub';
import { PageBreadcrumb } from '@/components/recursos/ArticleStructuredData';
import { OrganizationStructuredData } from '@/components/OrganizationStructuredData';
import { LEGAL } from '@/lib/legal-info';
import { paginaDe, urlDe } from '@/lib/seo/paginas';
import '@/components/funcionalidades/funcion.css';
import '@/components/web/pagina.css';

// Sala de prensa: lo que necesita quien va a escribir sobre Tentare. Solo lo
// verificable en el propio sitio. No lista apariciones: las que hay a fecha de
// hoy son notas de prensa propias, no cobertura independiente.

const PATH = '/prensa';
const pagina = paginaDe(PATH)!;

export const metadata: Metadata = {
  title: pagina.titulo,
  description: pagina.descripcion,
  alternates: { canonical: urlDe(PATH) },
  twitter: { card: 'summary_large_image', title: pagina.titulo, description: pagina.descripcion },
  openGraph: { siteName: 'Tentare', type: 'website', locale: 'es_ES', title: pagina.titulo, description: pagina.descripcion, url: urlDe(PATH) },
};

const DESCARGAS = [
  { href: '/logo-horizontal.png', texto: 'Logo horizontal', detalle: 'PNG, 1200 × 318' },
  { href: '/icon-512.png', texto: 'Símbolo', detalle: 'PNG, 512 × 512' },
  { href: '/landing-nueva/panel-software-gestion-estudio-pilates-1800.webp', texto: 'Captura del inicio del panel', detalle: 'WebP, datos de ejemplo' },
  { href: '/landing-nueva/calendario-clases-software-estudio-pilates-1800.webp', texto: 'Captura del calendario', detalle: 'WebP, datos de ejemplo' },
  { href: '/landing-nueva/cobros-cuotas-software-estudio-pilates-1800.webp', texto: 'Captura de cobros y cuotas', detalle: 'WebP, datos de ejemplo' },
];

export default function PrensaPage() {
  return (
    <HubShell fija="otra">
      <OrganizationStructuredData />
      <PageBreadcrumb path={PATH} name="Prensa" />

      <header className="st-cab">
        <div className="st-cab-in">
          <h1>Prensa.</h1>
          <p className="st-entrada">
            Datos, logos y contacto para escribir sobre Tentare o sobre los estudios de Pilates, yoga y barre.
          </p>
        </div>
      </header>

      <div className="pg-zona">
        <section id="tentare" className="ft-sec">
          <h2>Qué es Tentare</h2>
          <div className="ft-sec-c">
            <p className="ft-entradilla">
              Tentare es un software español de gestión para estudios boutique de Pilates, yoga y barre: reservas, cuotas y bonos,
              cobros, facturación y equipo en un panel, con una app con la marca de cada estudio para sus clientes.
            </p>
            <p>
              Lo fundó y lo mantiene <Link href="/blog/marcos-roca">{LEGAL.titular}</Link>, desde {LEGAL.domicilio}. Más en{' '}
              <Link href="/sobre-tentare">Sobre Tentare</Link>.
            </p>
          </div>
        </section>

        <section id="datos" className="ft-sec">
          <h2>Datos que puedes citar</h2>
          <div className="ft-sec-c">
            <p>
              Tarifas publicadas en su web por 80 estudios de 8 ciudades españolas, consultadas el 31 de diciembre de 2026.
              Son medianas de esa muestra, no una estadística oficial.
            </p>
            <ul>
              <li>Clase suelta de reformer en grupo: 25 € (33 estudios con dato).</li>
              <li>Cuota de una clase de reformer a la semana: 75 € al mes (58 estudios).</li>
              <li>Clase suelta privada: 55 € (43 estudios).</li>
            </ul>
            <p>
              Cítalo como «Tentare, estudio de precios de clases de Pilates» y enlaza a la{' '}
              <Link href="/recursos/precio-clase-de-pilates">metodología, las tablas por ciudad y las fuentes</Link>.
            </p>
          </div>
        </section>

        <section id="descargas" className="ft-sec">
          <h2>Logos y capturas</h2>
          <div className="ft-sec-c">
            <p>Puedes usarlos para ilustrar una información sobre Tentare.</p>
            <ul>
              {DESCARGAS.map((d) => (
                <li key={d.href}>
                  <a href={d.href} download>{d.texto}</a> ({d.detalle})
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="contacto" className="ft-sec">
          <h2>Contacto de prensa</h2>
          <div className="ft-sec-c">
            <p className="ft-entradilla">
              Escribe a <a href={`mailto:${LEGAL.email}?subject=Prensa`}>{LEGAL.email}</a> con «Prensa» en el asunto.
            </p>
          </div>
        </section>
      </div>
    </HubShell>
  );
}
