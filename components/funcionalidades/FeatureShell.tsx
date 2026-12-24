import Image from 'next/image';
import Link from 'next/link';
import { Check } from 'lucide-react';
import { PageShell } from '@/components/recursos/PageShell';
import { Boton, HubShell } from '@/components/web/hub/Hub';
import { Foto } from '@/components/home-nueva/foto';
import { OrganizationStructuredData } from '@/components/OrganizationStructuredData';
import { FeatureStructuredData } from './FeatureStructuredData';
import { PortadaFuncion, Relacionadas } from './PortadaFuncion';
import { portadaDe } from './portadas';
import { paginaDe } from '@/lib/seo/paginas';
import { CTA_ALTA } from '@/lib/landing/founding-gratis';
import { Escena } from '@/components/web/home/piezas';
// Las piezas del producto de la home toman sus colores de `--wh-*` (hub.css les pone la paleta menta
// bajo `.hx.wh`): la página va dentro de `HubShell piezas`.
import '@/components/web/home/home.css';
import './funcion.css';

// Armazón compartido de /funcionalidades/<slug>, en el idioma de la landing (dic-2026).
//
// Portada en dos columnas: el texto a la izquierda y, a la derecha, la imagen PROPIA de la página con una pieza del producto encima
// (./portadas.ts, un sitio para las 22). Antes las 22 abrían igual —texto centrado y un dibujo debajo— y no se distinguía una de otra.
// Bajo la portada, por este orden: la pantalla real del panel (`portada.pantalla`), la `captura`, la `pieza` o el `visual` de la página.
//
// `visual` sigue existiendo para lo que NO tiene pantalla que enseñar (la cadena de huellas de una factura, el reparto del margen).
// Cuando hay pantalla, se enseña la pantalla.

export interface CapturaHero {
  src: string;
  alt: string;
  /** Qué mirar en la captura. Va debajo. Una frase. */
  pie: string;
  ancho: number;
  alto: number;
}

export function FeatureShell({
  path,
  busqueda,
  h1,
  intro,
  chips,
  captura,
  pieza,
  visual,
  children,
}: {
  /** Path en lib/seo/paginas.ts. De ahí salen miga de pan, JSON-LD y relacionadas. */
  path: string;
  /**
   * La búsqueda que responde la página, en palabras de quien la escribe
   * («Software de reservas para estudios de Pilates»). Va DENTRO del h1, con
   * la letra pequeña del antetítulo: el titular grande es una frase con gancho
   * («Reservan solas, a las siete de la mañana») y, sin esta línea, ningún h1
   * de las funcionalidades decía de qué trataba la página (rastreo del
   * 7-oct-2026). Mismo patrón que el h1 de la home.
   */
  busqueda: string;
  h1: React.ReactNode;
  intro: React.ReactNode;
  /** 2-4 etiquetas cortas con lo concreto que hace. Nada de adjetivos. */
  chips: string[];
  /** La pantalla real, si no está ya en `portadas.ts`. Preferible a `visual` siempre que exista una. */
  captura?: CapturaHero;
  /** Una pieza de la home (piezas.tsx) con su descripción, cuando no hay captura nueva. */
  pieza?: { descripcion: string; contenido: React.ReactNode; movil?: boolean };
  /** Solo para lo que no tiene pantalla: un flujo, una cadena, un cálculo. */
  visual?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pagina = paginaDe(path);
  const portada = portadaDe(path);
  const pantalla = portada?.pantalla;

  return (
    <PageShell>
      <OrganizationStructuredData />
      <FeatureStructuredData path={path} />
      <HubShell fija="producto" piezas>
        <header className="ft-hero">
          <div className="ft-hero-in">
            <div className="ft-hero-texto">
              {/* Miga de pan visible, no solo en JSON-LD: es navegación real. */}
              <nav aria-label="Migas de pan" className="hx-miga">
                <Link href="/">Inicio</Link>
                <span aria-hidden>/</span>
                <Link href="/funcionalidades">Funcionalidades</Link>
                <span aria-hidden>/</span>
                <span className="hx-miga-aqui">{pagina?.etiqueta ?? ''}</span>
              </nav>

              <h1 className="hx-h1">
                <span className="hx-h1-cat">{busqueda}</span>{' '}
                <span className="hx-h1-promesa">{h1}</span>
              </h1>
              <p className="hx-lead">{intro}</p>

              <div className="hx-acciones">
                <Boton href="/crear-estudio">{CTA_ALTA}</Boton>
                <Link href="/precios" className="hx-boton-linea">Ver precios</Link>
              </div>

              {chips.length > 0 && (
                <ul className="ft-lista">
                  {chips.map((c) => <li key={c}><Check size={17} strokeWidth={2.2} aria-hidden />{c}</li>)}
                </ul>
              )}
            </div>
            {portada && <PortadaFuncion path={path} {...portada} />}
          </div>
        </header>

        {pantalla ? (
          <div className="hx-montaje">
            <figure className="ft-pantalla">
              <Foto nombre={pantalla.foto} alt={pantalla.alt} sizes="(max-width: 1280px) 94vw, 1200px" />
              <figcaption>{pantalla.pie}</figcaption>
            </figure>
          </div>
        ) : captura ? (
          <div className="hx-montaje">
            <figure className="ft-pantalla">
              <Image src={captura.src} alt={captura.alt} width={captura.ancho} height={captura.alto} sizes="(max-width: 1280px) 94vw, 1200px" />
              <figcaption>{captura.pie}</figcaption>
            </figure>
          </div>
        ) : pieza ? (
          <div className="hx-montaje">
            <div className={pieza.movil ? 'hx-montaje-caja hx-montaje-caja--escena hx-montaje-caja--movil' : 'hx-montaje-caja hx-montaje-caja--escena'}>
              <Escena descripcion={pieza.descripcion}>{pieza.contenido}</Escena>
            </div>
          </div>
        ) : visual ? (
          <div className="hx-montaje">
            <div className="hx-montaje-caja hx-montaje-caja--visual">{visual}</div>
          </div>
        ) : null}

        <div className="ft-cuerpo-zona">
          <article className="feat-body">{children}</article>
        </div>

        <Relacionadas path={path} />
      </HubShell>
    </PageShell>
  );
}
