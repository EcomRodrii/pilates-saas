import Image from 'next/image';
import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { Boton } from '@/components/web/hub/Hub';
import { ArticleFaq } from '@/components/recursos/ArticleFaq';
import { FaqStructuredData } from '@/components/recursos/ArticleStructuredData';
import { CTA_ALTA } from '@/lib/landing/founding-gratis';
import { Foto } from '@/components/home-nueva/foto';
import { cierreDe } from './portadas';

// Piezas de cuerpo compartidas por las páginas de funcionalidad. Son las que
// SÍ deben repetirse (una sección es una sección); los dibujos propios de cada
// página viven en ./visuales.

export function Seccion({ id, titulo, children }: { id: string; titulo: string; children: React.ReactNode }) {
  return (
    <section className="ft-sec">
      <h2 id={id}>{titulo}</h2>
      <div className="ft-sec-c">{children}</div>
    </section>
  );
}

/** Entradilla de sección: un párrafo grande que resume antes del detalle. */
export function Entradilla({ children }: { children: React.ReactNode }) {
  return <p className="ft-entradilla">{children}</p>;
}

/**
 * Aviso honesto. Distinto del `Callout` de las guías a propósito: este se usa
 * para los límites reales del producto ("esto todavía no", "esto depende de
 * que configures aquello"), y tiene que verse distinto de una ventaja.
 */
export function Limite({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  // Entre dos líneas y con su icono: se ve distinto de una ventaja sin volver a las cajas de color (#2458, fase 2.4).
  return (
    <div className="ft-limite">
      <AlertTriangle size={20} aria-hidden />
      <div>
        <b>{titulo}</b>
        <div>{children}</div>
      </div>
    </div>
  );
}

/** Tabla con scroll horizontal propio: el `<body>` nunca se desplaza en móvil. */
export function Tabla({ cabeceras, filas, primeraColumnaAncha = true }: { cabeceras: string[]; filas: React.ReactNode[][]; primeraColumnaAncha?: boolean }) {
  return (
    <div className="feat-tabla">
      <div>
        <table>
          <thead>
            <tr>{cabeceras.map((c, i) => <th key={c} style={i === 0 && primeraColumnaAncha ? { minWidth: 190 } : undefined}>{c}</th>)}</tr>
          </thead>
          <tbody>
            {filas.map((fila, i) => (
              <tr key={i}>{fila.map((celda, j) => <td key={j} data-etiqueta={j === 0 ? undefined : cabeceras[j]}>{celda}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Rejilla de "qué puedes configurar": título corto + una línea de explicación. */
export function Rejilla({ items, columnas = 2 }: { items: { titulo: string; body: React.ReactNode }[]; columnas?: 2 | 3 }) {
  // Lista con líneas finas, no cajas: en dos columnas las cortas; con tres o más ideas largas, el nombre a la izquierda y la explicación al lado.
  return (
    <dl className={columnas === 3 ? 'ft-rej ft-rej--filas' : 'ft-rej'}>
      {items.map((it) => (
        <div key={it.titulo}>
          <dt>{it.titulo}</dt>
          <dd>{it.body}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Caso de uso concreto: escena de estudio real, no un beneficio abstracto. */
export function CasoDeUso({ hora, titulo, children }: { hora: string; titulo: string; children: React.ReactNode }) {
  return (
    <div className="ft-caso">
      <span>{hora}</span>
      <div>
        <h3>{titulo}</h3>
        <div>{children}</div>
      </div>
    </div>
  );
}

export function FeatureFaq({ items }: { items: { q: string; a: string }[] }) {
  return (
    <>
      <FaqStructuredData items={items} />
      <ArticleFaq items={items} />
    </>
  );
}

/** Cierre de página: verde hondo a lo ancho, con la foto que le toca a la página en ./portadas.ts. */
export function CierreCta({ path, titulo, body, enlace = { href: '/precios', texto: 'Ver precios' } }: { path: string; titulo: string; body: string; enlace?: { href: string; texto: string } }) {
  return (
    <section className="ft-cierre">
      <div className="ft-cierre-texto">
        <h2>{titulo}</h2>
        <p>{body}</p>
        <div className="hx-acciones hx-acciones--izq">
          <Boton href="/crear-estudio" tipo="claro">{CTA_ALTA}</Boton>
          <Link href={enlace.href} className="hx-boton-linea hx-boton-linea--oscuro">{enlace.texto}</Link>
        </div>
      </div>
      <Foto nombre={cierreDe(path)} sizes="(max-width: 1000px) 94vw, 560px" />
    </section>
  );
}

/**
 * Captura vertical (de móvil) dentro del cuerpo.
 *
 * Aparte de la del encabezado a propósito: aquella vive en un marco ancho
 * pensado para una pantalla de escritorio, y una captura de móvil ahí queda
 * como una tira estrecha con dos vacíos a los lados.
 */
export function CapturaMovil({ src, alt, pie, children }: { src?: string; alt?: string; pie: string; children?: React.ReactNode }) {
  // `children`: una pieza en lugar de la imagen (la app nueva en el iPhone, fase 2.4).
  return (
    <figure className="ft-movil">
      {children ?? (src && <Image src={src} alt={alt ?? ''} width={920} height={2000} sizes="(max-width: 620px) 92vw, 260px" />)}
      <figcaption>{pie}</figcaption>
    </figure>
  );
}
