import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { HubShell } from '@/components/web/hub/Hub';
import { PageBreadcrumb } from '@/components/recursos/ArticleStructuredData';
import { AUTOR_BLOG, RUTA_AUTOR } from '@/lib/blog/autor';
import { paginaDe, urlDe } from '@/lib/seo/paginas';
import '@/components/funcionalidades/funcion.css';
import '@/components/web/pagina.css';
import './marca.css';

const PATH = '/marca';
const pagina = paginaDe(PATH)!;
export const metadata: Metadata = {
  title: pagina.titulo,
  description: pagina.descripcion,
  alternates: { canonical: urlDe(PATH) },
  openGraph: { siteName: 'Tentare', type: 'website', locale: 'es_ES', title: pagina.titulo, description: pagina.descripcion, url: urlDe(PATH) },
  twitter: { card: 'summary_large_image', title: pagina.titulo, description: pagina.descripcion },
};

const logos = [
  { nombre: 'Degradado', archivo: 'degradado', fondo: 'claro', detalle: 'Logo principal' },
  { nombre: 'Tinta', archivo: 'tinta', fondo: 'claro', detalle: 'Para fondos claros' },
  { nombre: 'Blanco', archivo: 'blanco', fondo: 'oscuro', detalle: 'Para fondos oscuros' },
];
const capturas = [
  { nombre: 'Inicio del panel', archivo: 'panel-software-gestion-estudio-pilates-1800.webp' },
  { nombre: 'Calendario de clases', archivo: 'calendario-clases-software-estudio-pilates-1800.webp' },
  { nombre: 'Cobros y cuotas', archivo: 'cobros-cuotas-software-estudio-pilates-1800.webp' },
];

export default function MarcaPage() {
  return (
    <HubShell fija="otra">
      <PageBreadcrumb path={PATH} name="Marca" />
      <header className="st-cab">
        <div className="st-cab-in">
          <h1>Marca Tentare.</h1>
          <p className="st-entrada">Logos, capturas y datos de la empresa para publicaciones y materiales editoriales. Descarga los archivos directamente, sin registro.</p>
        </div>
      </header>
      <div className="pg-zona marca-hub">
        <nav className="marca-indice" aria-label="Contenido de marca">
          <a href="#logos">Logos</a><a href="#avatar">Avatares</a><a href="#capturas">Capturas</a><a href="#empresa">Empresa</a>
        </nav>
        <section id="logos" className="marca-seccion">
          <h2>Logos</h2>
          <p>Usa el degradado como versión principal. Mantén las proporciones y elige el contraste según el fondo.</p>
          <div className="marca-grid">
            {logos.map(({ nombre, archivo, fondo, detalle }) => {
              const base = `/marca/tentare-horizontal-${archivo}`;
              return <article className="marca-card" key={archivo}>
                <div className={`marca-preview marca-${fondo}`}>
                  <Image src={base + '.svg'} alt={`Logo Tentare en ${nombre.toLowerCase()}`} width={320} height={100} unoptimized />
                </div>
                <div className="marca-info"><h3>{nombre}</h3><p>{detalle}</p>
                  <div className="marca-links">
                    <a href={base + '.svg'} download>SVG<span className="sr-only"> {nombre}</span></a>
                    <a href={base + '.png'} download>PNG 2400 px<span className="sr-only"> {nombre}</span></a>
                  </div>
                </div>
              </article>;
            })}
          </div>
          <p><a className="marca-descarga" href="/marca/tentare-logos.zip" download>Descargar todos los logos en ZIP</a></p>
          <div className="marca-colores">
            {[['Rosa', '#FF4FA3'], ['Rosa intenso', '#E6007E'], ['Ink', '#0B0B1F']].map(([nombre, hex]) =>
              <div key={hex}><span className="marca-muestra" style={{ backgroundColor: hex }} /><span>{nombre} <code>{hex}</code></span></div>)}
          </div>
          <p>Estos colores describen el logo. La web utiliza también verdes y menta en su interfaz.</p>
        </section>
        <section id="avatar" className="marca-seccion">
          <h2>Avatares</h2>
          <div className="marca-grid">
            {['color', 'claro', 'oscuro'].map((fondo) => <article className="marca-card" key={fondo}>
              <div className="marca-preview"><Image src={`/marca/tentare-avatar-${fondo}.png`} alt={`Avatar Tentare ${fondo}`} width={160} height={160} /></div>
              <div className="marca-info"><h3>Avatar {fondo}</h3><a href={`/marca/tentare-avatar-${fondo}.png`} download>Descargar PNG 1024 px</a></div>
            </article>)}
          </div>
        </section>
        <section id="capturas" className="marca-seccion">
          <h2>Capturas del producto</h2>
          <p>Imágenes del panel con datos sintéticos de demostración.</p>
          <div className="marca-grid">
            {capturas.map(({ nombre, archivo }) => <article className="marca-card" key={archivo}>
              <div className="marca-preview"><Image src={`/landing-nueva/${archivo}`} alt={`Demo de ${nombre.toLowerCase()} con datos de ejemplo`} width={360} height={220} loading="eager" /></div>
              <div className="marca-info"><h3>{nombre}</h3><a href={`/landing-nueva/${archivo}`} download>Descargar WebP<span className="sr-only"> {nombre}</span></a></div>
            </article>)}
          </div>
        </section>
        <section id="empresa" className="marca-seccion">
          <h2>Empresa y fundador</h2>
          <p>Tentare es software español de gestión para estudios boutique de Pilates, yoga y barre.</p>
          <p>{AUTOR_BLOG.nombre}, fundador de Tentare. <Link href={RUTA_AUTOR}>Consultar perfil y retrato publicado</Link>.</p>
          <div className="marca-links">
            <a href="/marca/ficha-tentare.html" download>Descargar ficha HTML</a>
            <Link href="/sobre-tentare">Sobre Tentare</Link>
            <Link href="/prensa">Sala de prensa y contacto</Link>
          </div>
        </section>
      </div>
    </HubShell>
  );
}
