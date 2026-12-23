import { CosteCambio } from './CosteCambio';
import Link from 'next/link';
import { G2_NOTA, G2_RESENAS, G2_URL } from '@/lib/seo/g2';
import { PageShell } from '@/components/recursos/PageShell';
import { IslaWeb } from '@/components/web/IslaWeb';
import { PieWeb } from '@/components/web/PieWeb';
import { CtaBlock } from '@/components/recursos/ArticlePrimitives';
import { ArticleFaq } from '@/components/recursos/ArticleFaq';
import { ComparativaBreadcrumb, FaqStructuredData } from '@/components/recursos/ArticleStructuredData';
import { OrganizationStructuredData } from '@/components/OrganizationStructuredData';
import { LogoTentare } from '@/components/marca/logo-tentare';
import { paginaDe, relacionadasDe } from '@/lib/seo/paginas';
import { ID_ORGANIZACION } from '@/components/OrganizationStructuredData';
import { LEGAL } from '@/lib/legal-info';
import { SI_PASAS, CTA_ALTA, GRATIS_CON_LIMITES, GRATIS_RESERVAS_MES } from '@/lib/landing/founding-gratis';

export type Verdict = 'yes' | 'no' | 'partial';

function Mark({ v, label }: { v: Verdict; label: string }) {
  const color = v === 'yes' ? 'var(--w-exito)' : v === 'no' ? 'var(--w-error)' : 'var(--w-aviso)';
  const symbol = v === 'yes' ? '✓' : v === 'no' ? '✗' : '≈';
  const lectura = v === 'yes' ? 'Sí' : v === 'no' ? 'No' : 'En parte';
  // El símbolo se oculta a los lectores de pantalla y se lee la palabra: un
  // aria-label en un <span> sin rol no lo anuncia casi ningún lector.
  return <><span style={{ color, fontWeight: 600 }} aria-hidden>{symbol}</span><span className="cmp1-oculto">{lectura}:</span> {label}</>;
}

// La nota pública de G2 (lib/seo/g2.ts): se enseña porque cualquiera puede comprobarla.

/**
 * Lo que distingue a Tentare frente a cualquiera de la lista. Solo cosas que el
 * producto hace hoy. «Pilates y yoga», no «solo Pilates»: desde el 6-oct-2026 el
 * producto se presenta para las dos disciplinas (decisión del fundador).
 */
const POR_QUE = [
  { titulo: 'Pensado para Pilates y yoga', texto: 'Plaza por reformer, plazas fijas, bonos y lista de espera pensados para tu estudio, no para un gimnasio.' },
  { titulo: 'Si falta una instructora, Tentare busca quién la sustituya', texto: 'Propone una sustituta y, con tu visto bueno, la contacta y avisa a tus clientes. Sin llamadas ni grupos de WhatsApp.' },
  { titulo: 'Cobras tú, sin comisión', texto: 'La tarjeta, directa a tu cuenta con Stripe; la domiciliación, con la remesa SEPA para tu banco. Tentare no se queda nada de cada cobro.' },
];

/** La columna de Tentare del resumen: la misma en las trece comparativas.
 *  Founding Studio es gratis desde el 15-oct-2026 y ya no hay prueba de 7 días. */
const TENTARE_RESUMEN = {
  queEs: 'Software de gestión para estudios de Pilates y yoga, hecho en España',
  precio: `${GRATIS_CON_LIMITES}; ${SI_PASAS} con IVA`,
  permanencia: 'Sin permanencia: mes a mes',
  prueba: 'Sin prueba: se empieza gratis, sin tarjeta',
};

export type ComparativaRow = { feature: string; tentare: [Verdict, string]; them: [Verdict, string] };

/**
 * El «en resumen» de cada comparativa: lo que alguien que busca «¿merece la pena
 * X?» quiere saber antes de leer nada más. Todo lo del competidor sale de su web
 * pública (la misma revisión que la tabla), nunca de lo que «se dice».
 */
export interface ResumenCompetidor {
  /** Qué es, con sus propias palabras cuando las hay. Una línea. */
  queEs: string;
  precio: string;
  permanencia: string;
  /** Su prueba gratuita. Es la cuarta fila salvo que haya `destacado`. */
  prueba?: string;
  /**
   * La cuarta fila cuando la prueba no es lo que más distingue a Tentare frente a
   * este competidor (p. ej. uno con un mes de prueba, pero sin app con su marca
   * salvo en el plan más caro). Mismo criterio que la tabla: se elige qué se
   * compara, nunca se falsea lo comparado.
   */
  destacado?: { etiqueta: string; suyo: string; nuestro: string };
  /** La respuesta directa a «¿merece la pena X para un estudio de Pilates?». 40-70 palabras. */
  respuesta: React.ReactNode;
}

/** Un bloque de análisis propio de este competidor: su h2 y su texto. */
export interface SeccionAnalisis {
  titulo: string;
  cuerpo: React.ReactNode;
}

// Página 1-vs-1 en /comparativa/tentare-vs-X. Comparte estructura y estilos con
// app/comparativa/page.tsx (la tabla general), pero enfrenta el logo real de
// cada competidor al nuestro — logos descargados de la propia web pública de
// cada proveedor (public/comparativa/logos/), no un placeholder de IA.
//
// Estructura (7-oct-2026): lo que busca quien escribe «bsport precios» o
// «¿merece la pena Momence?» va primero —el resumen con la respuesta y las
// cuatro cifras—, después la tabla y después el análisis propio de cada
// competidor. Antes las trece páginas compartían todo menos una frase y la
// tabla: casi 600 palabras, la mitad idénticas en todas.
export function CompetitorPage({
  name,
  slug,
  logo,
  intro,
  resumen,
  rows,
  analisis = [],
  veredicto,
  footnote,
  faq,
  ctaBody = 'Sin permanencia. Sin sorpresas.',
}: {
  name: string;
  slug: string;
  logo: { src: string; alt: string; height: number; width: number; cardBg?: string };
  intro: React.ReactNode;
  resumen: ResumenCompetidor;
  rows: ComparativaRow[];
  /** Análisis propio de este competidor. Sin plantilla: cada uno tiene su punto débil. */
  analisis?: SeccionAnalisis[];
  /** Párrafo corto del veredicto final. Sintetiza `rows`, no añade datos nuevos del competidor. */
  veredicto: React.ReactNode;
  footnote: string;
  /** Preguntas que la gente hace de VERDAD sobre este competidor («¿cuánto cuesta?», «¿alternativas?»). Opcional: sin ellas no se pinta ni se declara nada. */
  faq?: { q: string; a: string }[];
  ctaBody?: string;
}) {
  const relacionadas = relacionadasDe(`/comparativa/${slug}`);
  const pagina = paginaDe(`/comparativa/${slug}`);
  // Fecha de la última revisión de los datos del competidor (del registro): se ve
  // en pantalla Y se declara en el JSON-LD. Un comparativa sin fecha es una
  // afirmación sin caducidad, y es lo primero que un buscador con IA desconfía.
  const revisada = pagina?.actualizado;
  const revisadaTexto = revisada ? new Date(`${revisada}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : null;
  const webPageLd = pagina ? {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: pagina.titulo,
    description: pagina.descripcion,
    url: `${LEGAL.url}/comparativa/${slug}`,
    inLanguage: 'es-ES',
    ...(revisada ? { dateModified: revisada } : {}),
    isPartOf: { '@id': `${LEGAL.url}/#web` },
    publisher: { '@id': ID_ORGANIZACION },
    about: { '@type': 'SoftwareApplication', name: 'Tentare', url: LEGAL.url },
    mentions: { '@type': 'SoftwareApplication', name },
  } : null;

  const filasResumen: { etiqueta: string; suyo: string; nuestro: string }[] = [
    { etiqueta: 'Qué es', suyo: resumen.queEs, nuestro: TENTARE_RESUMEN.queEs },
    { etiqueta: 'Precio', suyo: resumen.precio, nuestro: TENTARE_RESUMEN.precio },
    { etiqueta: 'Permanencia', suyo: resumen.permanencia, nuestro: TENTARE_RESUMEN.permanencia },
    resumen.destacado ?? { etiqueta: 'Prueba', suyo: resumen.prueba ?? 'No consta en su web pública', nuestro: TENTARE_RESUMEN.prueba },
  ];

  return (
    <PageShell>
      <OrganizationStructuredData />
      <ComparativaBreadcrumb slug={slug} name={`Tentare vs ${name}`} />
      {webPageLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(webPageLd).replace(/</g, '\\u003c') }} />}
      {faq && faq.length > 0 && <FaqStructuredData items={faq} />}
      <IslaWeb />

      <header className="cmp1-heroe">
        <div className="cmp1-heroe-in">
          <nav aria-label="Migas de pan" className="cmp1-miga">
            <Link href="/">Inicio</Link>
            <span aria-hidden>/</span>
            <Link href="/comparativa">Comparativa</Link>
            <span aria-hidden>/</span>
            <span>Tentare vs {name}</span>
          </nav>
          <div className="cmp1-logos">
            <div className="cmp1-logo">
              <LogoTentare formato="horizontal" alto={22} />
            </div>
            <span className="cmp1-vs">vs</span>
            <div className="cmp1-logo" style={logo.cardBg ? { background: logo.cardBg } : undefined}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={logo.src} alt={logo.alt} height={logo.height} width={logo.width} style={{ height: logo.height, width: 'auto', maxWidth: 160, display: 'block' }} />
            </div>
          </div>
          <p className="cmp1-kicker">El software Nº1 para estudios de Pilates</p>
          <h1 className="cmp1-h1">{name}: precios, funciones y la alternativa para tu estudio de Pilates</h1>
          <p className="cmp1-intro">{intro}</p>
          <div className="cmp1-ctas">
            <Link href="/crear-estudio" className="cmp1-btn cmp1-btn--pri">{CTA_ALTA} →</Link>
            <Link href="/precios" className="cmp1-btn cmp1-btn--sec">Ver precios</Link>
            <Link href="/soluciones/cambiar-de-software#ejemplos-migracion" className="cmp1-btn cmp1-btn--sec">Ver cómo migrar</Link>
          </div>
          <p className="cmp1-confianza">
            <a href={G2_URL} target="_blank" rel="noopener noreferrer"><span className="cmp1-estrellas" aria-hidden>★★★★★</span> {G2_NOTA} en G2 ({G2_RESENAS} reseñas)</a>
            <span aria-hidden>·</span> Sin tarjeta <span aria-hidden>·</span> Sin permanencia
          </p>
        </div>
      </header>

      {/* El resumen: la respuesta directa primero (AEO) y las cuatro cifras
          que se comparan antes de cualquier otra cosa. `aria-label="En resumen"`
          es el mismo ancla que usan las guías de /recursos. */}
      <section className="cmp1-zona" aria-label="En resumen">
        <div className="cmp1-resumen">
          <div className="cmp1-resumen-cab">
            <p className="cmp1-etiqueta">En resumen</p>
            <h2 className="cmp1-resumen-h2">¿Merece la pena {name} para un estudio de Pilates?</h2>
            <p className="cmp1-resumen-resp">{resumen.respuesta}</p>
          </div>
          {/* La cabecera va fuera del <dl>: dentro, un <div> solo puede envolver dt/dd. */}
          <div className="cmp1-cifras-cab" aria-hidden>
            <span />
            <span>{name}</span>
            <span className="cmp1-cifras-nuestro">Tentare</span>
          </div>
          <dl className="cmp1-cifras">
            {filasResumen.map((f) => (
              <div key={f.etiqueta} className="cmp1-cifra">
                <dt>{f.etiqueta}</dt>
                <dd><span className="cmp1-cifra-quien">{name}</span>{f.suyo}</dd>
                <dd className="cmp1-cifras-nuestro"><span className="cmp1-cifra-quien">Tentare</span>{f.nuestro}</dd>
              </div>
            ))}
          </dl>
          <p><a href="#coste-cambio" className="cmp1-btn cmp1-btn--sec">Calcular la diferencia con mi factura ↓</a></p>
          {revisadaTexto && <p className="cmp1-revision">Datos de {name} revisados en su web pública el {revisadaTexto}</p>}
        </div>
      </section>

      <CosteCambio competidor={name} limite={GRATIS_RESERVAS_MES} />

      <section className="cmp1-zona">
        <div className="cmp1-porque">
          {POR_QUE.map((p, i) => (
            <div key={p.titulo} className="cmp1-porque-card">
              <span className="cmp1-porque-num" aria-hidden>{String(i + 1).padStart(2, '0')}</span>
              <h2 className="cmp1-porque-titulo">{p.titulo}</h2>
              <p className="cmp1-porque-texto">{p.texto}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="cmp1-zona">
        <div className="cmp1-ancho">
          <h2 className="cmp1-h2">Tentare frente a {name}, punto por punto</h2>
          <div className="cmp1-tabla-marco">
            <table className="cmp1-tabla">
              <thead>
                <tr>
                  <th scope="col">Para tu estudio</th>
                  <th scope="col" className="cmp1-th-nuestro">Tentare</th>
                  <th scope="col">{name}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.feature}>
                    <th scope="row">{r.feature}</th>
                    <td className="cmp1-td-nuestro" data-quien="Tentare"><Mark v={r.tentare[0]} label={r.tentare[1]} /></td>
                    <td data-quien={name}><Mark v={r.them[0]} label={r.them[1]} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="cmp1-nota">{footnote}</p>
          <div className="cmp1-mitad">
            <p>¿Lo ves claro? Compruébalo con tu estudio: empieza gratis, sin tarjeta.</p>
            <Link href="/crear-estudio" className="cmp1-btn cmp1-btn--pri">Empezar gratis →</Link>
          </div>
        </div>
      </section>

      {analisis.length > 0 && (
        <section className="cmp1-zona">
          <article className="cmp1-analisis">
            {analisis.map((s) => (
              <section key={s.titulo}>
                <h2>{s.titulo}</h2>
                {s.cuerpo}
              </section>
            ))}
            <p className="cmp1-metodo">
              <strong>Cómo hacemos esta comparativa.</strong> La escribe el equipo de Tentare. De {name} solo afirmamos lo que
              consta en su web pública, con la fecha de la revisión; cuando un dato no aparece, lo decimos así, sin suponerlo.
              Si ves algo desactualizado, escríbenos a <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a> y lo corregimos.
            </p>
          </article>
        </section>
      )}

      <section style={{ background: 'var(--w-noche)', color: 'var(--w-sobre-noche)', padding: 'clamp(56px,7vw,88px) clamp(20px,4vw,44px)' }}>
        <div style={{ maxWidth: 720, margin: '0 auto', textAlign: 'center' }}>
          <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--w-sand)', margin: '0 0 16px' }}>Nuestro veredicto</p>
          <h2 style={{ fontWeight: 600, fontSize: 'clamp(28px,4.2vw,46px)', lineHeight: 1.08, letterSpacing: 'var(--w-track-h2)', margin: '0 0 18px', color: 'var(--w-sobre-noche)' }}>Tentare, el Nº1 para tu estudio de Pilates.</h2>
          <p style={{ fontSize: 'clamp(16px,1.4vw,18px)', lineHeight: 1.6, color: 'var(--w-sobre-noche-2)', margin: '0 0 28px' }}>{veredicto}</p>
          <Link href="/crear-estudio" className="cmp1-btn cmp1-btn--claro">{CTA_ALTA} →</Link>
        </div>
      </section>

      {relacionadas.length > 0 && (
        <section style={{ padding: 'clamp(48px,6vw,72px) clamp(20px,4vw,44px) 0' }}>
          <div style={{ maxWidth: 900, margin: '0 auto' }}>
            <h2 style={{ fontSize: 14, fontWeight: 600, color: 'var(--w-olive)', margin: '0 0 18px' }}>Sigue por aquí</h2>
            <div className="cmp1-rel">
              {relacionadas.map((r) => (
                <Link key={r.path} href={r.path} className="cmp1-rel-card">
                  <span className="cmp1-rel-nombre">{r.etiqueta}</span>
                  <span className="cmp1-rel-resumen">{r.resumen ?? r.descripcion}</span>
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      {faq && faq.length > 0 && (
        <section style={{ padding: 'clamp(48px,6vw,72px) clamp(20px,4vw,44px) 0' }}>
          <div style={{ maxWidth: 680, margin: '0 auto' }}>
            <h2 className="cmp1-h2" style={{ marginBottom: 12 }}>Lo que se pregunta sobre {name}</h2>
            <ArticleFaq items={faq} />
          </div>
        </section>
      )}

      <section style={{ padding: 'clamp(64px,8vw,110px) clamp(20px,4vw,44px)' }}>
        <div style={{ maxWidth: 640, margin: '0 auto' }}>
          <CtaBlock title="Compruébalo con tu propio estudio." body={ctaBody} />
        </div>
      </section>

      <PieWeb />

      <style>{`
        .cmp1-heroe { position: relative; padding: clamp(28px,4vw,40px) clamp(20px,4vw,44px) clamp(28px,4vw,40px); }
        .cmp1-heroe-in { max-width: 960px; margin: 0 auto; }
        .cmp1-miga { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 0 0 clamp(26px,4vw,40px);
          font-size: var(--w-fs-mini); color: var(--w-texto-3); }
        .cmp1-miga a { color: var(--w-texto-2); text-decoration: none; }
        .cmp1-miga a:hover { color: var(--w-texto); text-decoration: underline; text-underline-offset: 3px; }
        .cmp1-logos { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 16px; margin-bottom: 24px; }
        .cmp1-oculto { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
        .cmp1-logo { display: flex; align-items: center; padding: 6px 0; }
        .cmp1-logo[style] { padding: 8px 12px; border-radius: 6px; }
        .cmp1-vs { font-size: 13px; color: var(--w-texto-2); }
        .cmp1-kicker { margin: 0 0 14px; color: var(--w-olive); font-size: 14px; font-weight: 600; }
        .cmp1-h1 { font-weight: 600; font-size: clamp(32px,4.8vw,54px); line-height: 1.04; letter-spacing: var(--w-track-h1);
          margin: 0 0 20px; text-wrap: balance; }
        .cmp1-intro { font-size: clamp(17px,1.5vw,19.5px); line-height: 1.58; color: var(--w-texto-2); max-width: 640px; margin: 0; }
        .cmp1-ctas { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 24px; margin-top: 24px; }
        .cmp1-btn { display: inline-flex; min-height: 48px; align-items: center; justify-content: center; font-size: 16px; font-weight: 600; padding: 12px 20px; border-radius: 8px; text-decoration: none; }
        .cmp1-btn:focus-visible { outline: 3px solid currentColor; outline-offset: -5px; }
        .cmp1-btn--pri { background: var(--w-olive); color: var(--w-sobre-noche); }
        .cmp1-btn--pri:hover { background: var(--w-olive-hondo); }
        .cmp1-btn--sec { padding: 10px 0; color: var(--w-olive); font-size: 15px; text-decoration: underline; text-underline-offset: 4px; }
        .cmp1-btn--sec:focus-visible { outline-offset: 2px; }
        .cmp1-btn--sec:hover { text-decoration-thickness: 2px; }
        @media (max-width: 520px) {
          .cmp1-ctas { justify-content: center; }
          .cmp1-ctas .cmp1-btn--pri { width: 100%; }
          .cmp1-logos { gap: 8px; margin-bottom: 14px; }
          .cmp1-logo { max-width: 42%; }
          .cmp1-logo img { max-width: 100% !important; height: auto !important; }
        }
        .cmp1-btn--claro { background: var(--w-papel); color: var(--w-olive); }
        .cmp1-confianza { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 16px 0 0; font-size: 13.5px; color: var(--w-texto-2); }
        .cmp1-confianza a { color: var(--w-texto); font-weight: 600; text-decoration: none; }
        .cmp1-confianza a:hover { text-decoration: underline; text-underline-offset: 3px; }
        .cmp1-estrellas { color: var(--w-aviso); letter-spacing: 1px; }

        .cmp1-zona { padding: 0 clamp(16px,4vw,44px) clamp(36px,5vw,60px); }
        .cmp1-ancho { max-width: 960px; margin: 0 auto; }
        .cmp1-h2 { font-weight: 600; font-size: clamp(24px,3vw,32px); line-height: 1.12; letter-spacing: var(--w-track-h2); margin: 0 0 20px; }
        .cmp1-etiqueta { margin: 0 0 12px; font-size: 14px; font-weight: 600; color: var(--w-olive); }

        /* ── El resumen ───────────────────────────────────────────────── */
        .cmp1-resumen { max-width: 960px; margin: 0 auto; border-top: 2px solid var(--w-olive); }
        .cmp1-resumen-cab { padding: 26px 0; }
        .cmp1-resumen-h2 { font-weight: 600; font-size: clamp(22px,2.6vw,28px); line-height: 1.15; letter-spacing: var(--w-track-h2); margin: 0 0 12px; }
        .cmp1-resumen-resp { margin: 0; max-width: 70ch; font-size: 16.5px; line-height: 1.62; color: var(--w-texto); }
        .cmp1-cifras { margin: 0; }
        .cmp1-cifras-cab { border-top: 1px solid var(--w-linea); }
        .cmp1-cifras-cab, .cmp1-cifra { display: grid; grid-template-columns: 150px minmax(0,1fr) minmax(0,1fr); }
        .cmp1-cifras-cab span { padding: 12px clamp(14px,2vw,22px); font-size: 12px; font-weight: 600; color: var(--w-texto-2); background: var(--w-cream); }
        .cmp1-cifras-cab .cmp1-cifras-nuestro { color: var(--w-sobre-noche); background: var(--w-olive); }
        .cmp1-cifra { border-top: 1px solid var(--w-linea); }
        .cmp1-cifra dt { padding: 15px clamp(14px,2vw,22px); font-size: 13px; font-weight: 600; color: var(--w-texto); }
        .cmp1-cifra dd { margin: 0; padding: 15px clamp(14px,2vw,22px); font-size: 14px; line-height: 1.45; color: var(--w-texto-2); }
        .cmp1-cifra dd.cmp1-cifras-nuestro { background: var(--w-sand-claro); color: var(--w-texto); font-weight: 600; }
        .cmp1-cifra-quien { display: none; }
        .cmp1-revision { margin: 0; padding: 14px clamp(22px,3.4vw,40px); font-size: var(--w-fs-mini); color: var(--w-texto-3); border-top: 1px solid var(--w-linea); background: var(--w-cream); }
        @media (max-width: 680px) {
          .cmp1-cifras-cab { display: none; }
          .cmp1-cifra { grid-template-columns: 1fr 1fr; }
          .cmp1-cifra dt { grid-column: 1 / -1; padding-bottom: 4px; font-size: 13px; font-weight: 600; color: var(--w-texto-3); }
          .cmp1-cifra dd { padding-top: 6px; font-size: 13.5px; }
          .cmp1-cifra-quien { display: block; margin-bottom: 3px; font-size: 11.5px; font-weight: 600; color: var(--w-texto); }
        }

        /* ── Por qué ─────────────────────────────────────────────────── */
        .cmp1-porque { max-width: 960px; margin: 0 auto; }
        .cmp1-porque-card { display: grid; grid-template-columns: 36px minmax(0, 1fr) minmax(0, 1.65fr); gap: 8px 24px; border-top: 1px solid var(--w-linea-fuerte); padding: 24px 0; }
        .cmp1-porque-num { color: var(--w-olive); font-size: 16px; font-variant-numeric: tabular-nums; }
        .cmp1-porque-titulo { font-size: 19px; font-weight: 600; letter-spacing: -.02em; line-height: 1.25; margin: 0; color: var(--w-texto); }
        .cmp1-porque-texto { font-size: 16px; line-height: 1.55; color: var(--w-texto-2); margin: 0; }
        @media (max-width: 760px) {
          .cmp1-porque-card { grid-template-columns: 24px minmax(0, 1fr); column-gap: 12px; }
          .cmp1-porque-texto { grid-column: 2; }
        }

        /* ── La tabla: en el móvil cada fila es una tarjeta, sin scroll lateral ── */
        .cmp1-tabla-marco { border-block: 1px solid var(--w-linea-fuerte); }
        .cmp1-tabla { width: 100%; border-collapse: separate; border-spacing: 0; }
        .cmp1-tabla thead th { text-align: left; padding: 16px 18px; font-size: 12.5px; font-weight: 600; color: var(--w-texto-2);
          background: var(--w-cream); border-bottom: 1px solid var(--w-linea); }
        .cmp1-tabla thead th:first-child { font-size: 13px; font-weight: 600; color: var(--w-texto-3); width: 26%; }
        .cmp1-tabla thead .cmp1-th-nuestro { color: var(--w-sobre-noche); background: var(--w-olive); border-bottom-color: var(--w-olive); font-weight: 600; font-size: 13px; }
        .cmp1-tabla tbody th { text-align: left; padding: 15px 18px; font-size: 14px; font-weight: 600; vertical-align: top; }
        .cmp1-tabla td { padding: 15px 16px; font-size: 13px; line-height: 1.5; color: var(--w-texto-2); vertical-align: top; }
        .cmp1-tabla .cmp1-td-nuestro { color: var(--w-texto); background: var(--w-sand-claro); }
        .cmp1-tabla tbody tr + tr > * { border-top: 1px solid var(--w-linea); }
        @media (max-width: 680px) {
          .cmp1-tabla, .cmp1-tabla tbody, .cmp1-tabla tr, .cmp1-tabla th, .cmp1-tabla td { display: block; width: auto; }
          .cmp1-tabla thead { display: none; }
          .cmp1-tabla tbody tr { padding: 16px 18px; }
          .cmp1-tabla tbody tr + tr > * { border-top: 0; }
          .cmp1-tabla tbody tr + tr { border-top: 1px solid var(--w-linea); }
          .cmp1-tabla tbody th { padding: 0 0 10px; font-size: 15px; }
          .cmp1-tabla td { padding: 10px 12px; border-radius: 12px; background: var(--w-cream); }
          .cmp1-tabla .cmp1-td-nuestro { background: var(--w-sand-claro); box-shadow: inset 3px 0 0 var(--w-olive); }
          .cmp1-tabla td::before { content: attr(data-quien); display: block; margin-bottom: 2px; font-size: 11.5px; font-weight: 600; color: var(--w-texto); }
          .cmp1-tabla td + td { margin-top: 6px; }
        }
        .cmp1-nota { font-size: var(--w-fs-mini); color: var(--w-texto-3); margin: 16px 4px 0; line-height: 1.6; }
        .cmp1-mitad { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 14px;
          margin: 28px 0 0; padding: 20px 24px; border-radius: var(--w-r-tarjeta); background: var(--w-sand-claro); border: 1px solid var(--w-linea); }
        .cmp1-mitad p { margin: 0; font-size: 16px; font-weight: 600; color: var(--w-texto); }

        /* ── Análisis: columna de lectura ────────────────────────────── */
        .cmp1-analisis { max-width: 700px; margin: 0 auto; }
        .cmp1-analisis > section { margin: 0 0 clamp(36px,5vw,52px); }
        .cmp1-analisis h2 { font-weight: 600; font-size: clamp(24px,3vw,31px); line-height: 1.14; letter-spacing: var(--w-track-h2); margin: 0 0 14px; }
        .cmp1-analisis h3 { font-size: 18px; font-weight: 750; letter-spacing: -.01em; margin: 22px 0 6px; }
        .cmp1-analisis p, .cmp1-analisis li { font-size: 17px; line-height: 1.68; color: var(--w-texto); }
        .cmp1-analisis p { margin: 0 0 14px; }
        .cmp1-analisis ul { margin: 0 0 14px; padding-left: 20px; }
        .cmp1-analisis li { margin: 0 0 6px; }
        .cmp1-analisis a { color: var(--w-olive); font-weight: 600; text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 3px; }
        .cmp1-metodo { margin: 0; padding: 14px 0 0 16px; border-left: 2px solid var(--w-linea-fuerte); font-size: 14.5px !important; line-height: 1.6 !important; color: var(--w-texto-2) !important; }

        @media (prefers-reduced-motion: reduce) { .cmp1-btn { transition: none; } }
        .cmp1-rel { display: grid; grid-template-columns: repeat(3,1fr); gap: 16px; }
        .cmp1-rel-card { display: block; padding: 18px 0; border-top: 1px solid var(--w-linea-fuerte); text-decoration: none; }
        .cmp1-rel-card:hover .cmp1-rel-nombre { text-decoration: underline; text-underline-offset: 4px; }
        .cmp1-rel-nombre { display: block; font-size: 15.5px; font-weight: 600; color: var(--w-texto); margin-bottom: 6px; }
        .cmp1-rel-resumen { display: block; font-size: 13px; line-height: 1.5; color: var(--w-texto-2); }
        @media (max-width: 760px) { .cmp1-rel { grid-template-columns: 1fr; } }
        @media (prefers-reduced-motion: reduce) { .cmp1-rel-card { transition: none; } }
      `}</style>
    </PageShell>
  );
}
