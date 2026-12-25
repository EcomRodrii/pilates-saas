import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, Check } from 'lucide-react';
import { PageShell } from '@/components/recursos/PageShell';
import { Boton, HubShell } from '@/components/web/hub/Hub';
import { Confianza } from '@/components/home-nueva/confianza';
import { Foto, type NombreFoto } from '@/components/home-nueva/foto';
import { CierreCta } from '@/components/funcionalidades/bloques';
import { PortadaFuncion, Relacionadas } from '@/components/funcionalidades/PortadaFuncion';
import { solucionDe } from '@/components/funcionalidades/portadas';
import { ArticleFaq } from '@/components/recursos/ArticleFaq';
import { FaqStructuredData } from '@/components/recursos/ArticleStructuredData';
import { OrganizationStructuredData } from '@/components/OrganizationStructuredData';
import { PLANES, PLAN_INFO, type Plan } from '@/lib/billing/entitlements';
import { estadoDemo } from '@/lib/demo/interruptor';
import { logosClientesLanding } from '@/lib/landing/logos-clientes-servidor';
import { SI_PASAS_CON_COMPLEMENTOS, CTA_ALTA, GRATIS_CON_LIMITES, TODO_MENOS_SEDES, TOPE_GRATIS } from '@/lib/landing/founding-gratis';
import { paginaDe, urlDe } from '@/lib/seo/paginas';
import { paginaLd } from '@/lib/seo/imagenes-web';
import { Escena } from '@/components/web/home/piezas';
// Las piezas del producto de la home (AgendaDia, PanelCobros…) toman sus colores de
// los tokens `--wh-*`, que cuelgan de `.wh`: por eso la página va dentro de `.wh`.
import '@/components/web/home/home.css';
import '@/components/funcionalidades/funcion.css';
import './solucion.css';

// ─────────────────────────────────────────────────────────────────────────────
// Piezas de las páginas por tipo de estudio (/soluciones/*), 7-oct-2026.
//
// Antes cada solución era una columna de texto de 640 px con una lista y dos
// cajas: se leía como un artículo, no como la página de un producto (≈ 500
// palabras, sin una sola pantalla del producto). Estas piezas montan la página
// como la de un SaaS serio —portada con foto real, la respuesta directa arriba,
// filas con capturas reales del producto, una herramienta útil, planes y
// preguntas—, con la tipografía y la paleta de las demás páginas públicas.
//
// Reglas que no se rompen aquí:
//  · Solo capturas REALES de /public/producto, fotos con crédito (fotos.ts) o las
//    piezas del producto de la home (components/web/home/piezas.tsx, fase 2.3),
//    que dibujan pantallas reales con datos de ejemplo y lo dicen.
//  · Cada frase de producto está en el código o ya publicada en su página de
//    funcionalidad; lo que no hace, no se insinúa.
//  · Un solo h1 por página; el h2 de cada bloque dice de qué trata (lo leen
//    Google y los buscadores con IA).
// ─────────────────────────────────────────────────────────────────────────────

export function SolucionShell({ path, children }: { path: string; children: React.ReactNode }) {
  const pagina = paginaDe(path);
  // Migas: Inicio › Soluciones › esta página (la visible y la del JSON-LD dicen lo mismo).
  const migasLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Inicio', item: urlDe('/') },
      { '@type': 'ListItem', position: 2, name: 'Soluciones', item: urlDe('/soluciones') },
      { '@type': 'ListItem', position: 3, name: pagina?.etiqueta ?? '', item: urlDe(path) },
    ],
  };
  return (
    <PageShell>
      <OrganizationStructuredData />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(migasLd).replace(/</g, '\\u003c') }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(paginaLd(path)).replace(/</g, '\\u003c') }} />
      <HubShell fija="soluciones" piezas>
      {children}
      <Relacionadas path={path} />
      </HubShell>
    </PageShell>
  );
}

/** Portada: texto a la izquierda y la foto de la página (components/funcionalidades/portadas.ts) con dos avisos de ejemplo encima. */
export function HeroSolucion({
  path,
  miga,
  busqueda,
  titular,
  entrada,
  avisos,
  pieFoto,
  demo = false,
}: {
  path: string;
  miga: string;
  /** La búsqueda, en pequeño, delante del titular. Sin ella, el titular es el h1 entero (las páginas cuyo titular YA es la búsqueda). */
  busqueda?: string;
  titular: React.ReactNode;
  entrada: React.ReactNode;
  /** Avisos de ejemplo encima de la foto (decorativos: se describen en `pieFoto`). */
  avisos: { etiqueta: string; estado: string; texto: string }[];
  /** Descripción para lectores de pantalla de lo que muestran los avisos. */
  pieFoto: string;
  /** El segundo botón pide la demo en vez de llevar a los precios (que esa página ya lleva dentro). */
  demo?: boolean;
}) {
  return (
    <header className="ft-hero">
      <div className="ft-hero-in">
        <div className="ft-hero-texto">
          <nav aria-label="Migas de pan" className="hx-miga">
            <Link href="/">Inicio</Link>
            <span aria-hidden>/</span>
            <Link href="/soluciones">Soluciones</Link>
            <span aria-hidden>/</span>
            <span className="hx-miga-aqui">{miga}</span>
          </nav>
          <h1 className="hx-h1">
            {busqueda && <><span className="hx-h1-cat">{busqueda}</span>{' '}</>}
            <span className="hx-h1-promesa">{titular}</span>
          </h1>
          <p className="hx-lead">{entrada}</p>
          <div className="hx-acciones">
            <Boton href="/crear-estudio">{CTA_ALTA}</Boton>
            {demo
              // La demo personalizada si está abierta a todos; si no, el formulario de contacto de la home (igual que en la home y en /comparativa).
              ? <Link href={estadoDemo(process.env.DEMO_PERSONALIZADA).boton ? '/demo' : '/#contacto'} className="hx-boton-linea">Pedir una demo</Link>
              : <Link href="/precios" className="hx-boton-linea">Ver precios</Link>}
          </div>
          <ul className="ft-lista">
            {['Sin tarjeta', 'Sin permanencia', GRATIS_CON_LIMITES].map((t) => <li key={t}><Check size={17} strokeWidth={2.2} aria-hidden />{t}</li>)}
          </ul>
        </div>
        <PortadaFuncion
          path={path}
          imagen={solucionDe(path)?.imagen}
          pieza={{ filas: avisos.map((a) => ({ texto: a.etiqueta, detalle: a.texto, estado: { texto: a.estado, tono: 'ok' as const } })) }}
          descripcion={pieFoto}
        />
      </div>
    </header>
  );
}

/** La respuesta directa (AEO): la pregunta que se busca y su respuesta en un párrafo, arriba del todo. */
export function ResumenSolucion({ pregunta, children, datos }: { pregunta: string; children: React.ReactNode; datos?: { cifra: string; texto: string }[] }) {
  return (
    <section className="sol-zona sol-resumen" aria-label="En resumen">
      <h2 className="sol-h2">{pregunta}</h2>
      <p>{children}</p>
      {datos && datos.length > 0 && (
        <dl className="sol-datos">
          {datos.map((d) => (
            <div key={d.texto}>
              <dt>{d.cifra}</dt>
              <dd>{d.texto}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

/**
 * Los logos de los estudios que dieron su consentimiento (los mismos de la home; sin ninguno, no se pinta). La página que la use exporta
 * `revalidate`, como la home.
 */
export async function LogosEstudios() {
  return <Confianza logos={await logosClientesLanding()} />;
}

/** Tres situaciones del día a día que la página resuelve. */
export function Situaciones({ titulo, items }: { titulo: string; items: { hora: string; titulo: string; texto: React.ReactNode }[] }) {
  return (
    <section className="sol-zona">
      <h2 className="sol-h2">{titulo}</h2>
      <div className="sol-situaciones">
        {items.map((it) => (
          <div key={it.titulo} className="sol-situacion">
            <p className="sol-situacion-hora">{it.hora}</p>
            <h3>{it.titulo}</h3>
            <p>{it.texto}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Una fila de producto: texto y, al lado, la pantalla real del panel, la app en el iPhone o una foto. */
export function FilaProducto({
  titulo,
  children,
  puntos = [],
  enlace,
  pantalla,
  captura,
  pieza,
  invertida = false,
}: {
  titulo: string;
  children: React.ReactNode;
  puntos?: React.ReactNode[];
  enlace?: { href: string; texto: string };
  /** Una pantalla del panel (components/home-nueva/foto.tsx), ampliada para que se lea. */
  pantalla?: { foto: NombreFoto; alt: string };
  /** Una foto… */
  captura?: { src: string; alt: string; ancho: number; alto: number };
  /** …o una pieza de la home (piezas.tsx), con su descripción para lectores de pantalla. */
  pieza?: { descripcion: string; contenido: React.ReactNode };
  invertida?: boolean;
}) {
  return (
    <section className="sol-zona">
      <div className={`sol-fila${invertida ? ' sol-fila-inv' : ''}`}>
        <div className="sol-fila-texto">
          <h2 className="sol-h2">{titulo}</h2>
          <div className="sol-prosa">{children}</div>
          {puntos.length > 0 && (
            <ul className="sol-puntos">
              {puntos.map((p, i) => <li key={i}><Check size={17} strokeWidth={2.2} aria-hidden />{p}</li>)}
            </ul>
          )}
          {enlace && <Link href={enlace.href} className="sol-enlace">{enlace.texto} <ArrowRight size={17} strokeWidth={1.8} aria-hidden /></Link>}
        </div>
        {pantalla ? (
          <div className="sol-visual sol-visual--pantalla"><div><Foto nombre={pantalla.foto} alt={pantalla.alt} sizes="(max-width: 1000px) 160vw, 1080px" /></div></div>
        ) : pieza ? (
          <div className="sol-visual"><Escena descripcion={pieza.descripcion}>{pieza.contenido}</Escena></div>
        ) : captura && (
          <div className="sol-visual sol-visual--foto"><Image src={captura.src} alt={captura.alt} width={captura.ancho} height={captura.alto} sizes="(max-width: 1000px) 94vw, 640px" /></div>
        )}
      </div>
    </section>
  );
}

// La app nueva en el iPhone vive con el resto de piezas (piezas.tsx); se reexporta
// aquí para las páginas de soluciones.
export { AppAlumna } from '@/components/web/home/piezas';

/** Banda oscura con una herramienta (la calculadora) o un bloque destacado. */
export function BandaOscura({ titulo, children, lado }: { titulo: string; children: React.ReactNode; lado: React.ReactNode }) {
  return (
    <section className="sol-oscura">
      <div className="sol-oscura-in">
        <div>
          <h2 className="sol-h2">{titulo}</h2>
          <div className="sol-prosa">{children}</div>
        </div>
        <div>{lado}</div>
      </div>
    </section>
  );
}

/** Tabla sencilla que en el móvil pasa a tarjetas (sin scroll lateral). */
export function TablaSolucion({ titulo, intro, cabeceras, filas }: { titulo: string; intro?: React.ReactNode; cabeceras: [string, string, string]; filas: [string, string, string][] }) {
  return (
    <section className="sol-zona">
      <div className="ft-sec">
        <h2>{titulo}</h2>
        <div className="ft-sec-c">
        {intro && <div className="sol-prosa">{intro}</div>}
        <table className="sol-tabla">
          <thead><tr>{cabeceras.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f[0]}>
                <th scope="row">{f[0]}</th>
                <td data-col={cabeceras[1]}>{f[1]}</td>
                <td data-col={cabeceras[2]}>{f[2]}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>
    </section>
  );
}

// Founding Studio es gratis desde el 15-oct-2026 (lib/landing/founding-gratis.ts):
// su resumen y el de Estudio son los de la home (components/landing/data.ts), no
// los de PLAN_INFO: Estudio no se vende por lo que también tiene Founding Studio.
const RESUMEN_WEB: Partial<Record<Plan, string>> = {
  BASE: `${TODO_MENOS_SEDES}. ${TOPE_GRATIS}; ${SI_PASAS_CON_COMPLEMENTOS}.`,
  ESTUDIO: 'Todo lo de Founding Studio con oportunidades y Autopilot de Rendimiento, sustituciones automáticas y redacción con IA incluidos, y más consultas al asistente.',
};

/** Los tres planes, con el precio de lib/billing (nunca escrito a mano). */
export function PlanesSolucion({ titulo, nota }: { titulo: string; nota?: string }) {
  return (
    <section className="sol-zona">
      <div>
        <h2 className="sol-h2">{titulo}</h2>
        <div className="sol-planes">
          {PLANES.map((p) => (
            <div key={p} className={p === 'BASE' ? 'sol-plan sol-plan-destacado' : 'sol-plan'}>
              <p className="sol-plan-nombre">{PLAN_INFO[p].nombre}</p>
              <p className="sol-plan-precio">{p === 'BASE' ? 'Gratis' : <>{PLAN_INFO[p].precioMes} €<span>/mes con IVA</span></>}</p>
              <p className="sol-plan-resumen">{RESUMEN_WEB[p] ?? PLAN_INFO[p].resumen}</p>
            </div>
          ))}
        </div>
        <p className="sol-planes-nota">{nota ?? 'Sin permanencia y sin comisión de Tentare sobre tus cobros. Se empieza gratis, sin tarjeta.'} <Link href="/precios">Qué incluye cada plan →</Link></p>
      </div>
    </section>
  );
}

export function FaqSolucion({ titulo, items }: { titulo: string; items: { q: string; a: string }[] }) {
  return (
    <section className="sol-zona">
      <FaqStructuredData items={items} />
      <div className="ft-sec">
        <h2>{titulo}</h2>
        <div className="ft-sec-c"><ArticleFaq items={items} /></div>
      </div>
    </section>
  );
}

export function CierreSolucion({ path, titulo, texto }: { path: string; titulo: string; texto: string }) {
  return (
    <div className="sol-zona">
      <CierreCta path={path} titulo={titulo} body={texto} enlace={{ href: '/soluciones/cambiar-de-software', texto: 'Vengo de otro programa' }} />
    </div>
  );
}
