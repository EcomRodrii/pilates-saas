import { Fragment } from 'react';
import Link from 'next/link';
import { ArticleShell, CajaEmpieza, FotosDeSeccion } from '@/components/recursos/ArticleShell';
import type { TocItem } from '@/components/recursos/IndiceArticulo';
import { PageShell } from '@/components/recursos/PageShell';
import { ArticleFaq } from '@/components/recursos/ArticleFaq';
import { Callout, StatBlock } from '@/components/recursos/ArticlePrimitives';
import { TextoMarcado } from '@/components/recursos/TextoMarcado';
import { CalculadoraRentabilidad } from '@/components/recursos/CalculadoraRentabilidad';
import { CalculadoraBonos } from '@/components/recursos/CalculadoraBonos';
import { PreparadorPruebaSoftware } from '@/components/recursos/PreparadorPruebaSoftware';
import { DescargaRecurso } from '@/components/recursos/DescargaRecurso';
import { RECURSOS_DESCARGABLES } from '@/lib/recursos/descargas';
import { captchaDeServidorListo } from '@/lib/auth/captcha-servidor';
import { minutosLectura } from '@/lib/recursos/articulos';
import { articuloLd, faqLd, migasLd, textoPlano } from '@/lib/recursos/articulos/schema';
import { contarPalabras } from '@/lib/recursos/articulos/validar';
import { recursoIntermedio, seccionDeLaLlamada } from '@/lib/recursos/articulos/recursos-intermedios';
import { urlDe } from '@/lib/seo/paginas';
import type { Articulo, Bloque } from '@/lib/recursos/articulos/tipos';
import { CTA_ALTA } from '@/lib/landing/founding-gratis';

// Pinta un artículo de /recursos escrito como datos (lib/recursos/articulos).
// Todo lo que no es contenido —JSON-LD, índice, «En resumen», fotos, FAQ,
// fuentes y llamada a la acción— sale de aquí y de ArticleShell, igual en todos.

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const fechaLarga = (f: string) => { const [a, m, d] = f.split('-'); return `${Number(d)} de ${MESES[Number(m) - 1]} de ${a}`; };

function Ld({ data }: { data: object }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }} />;
}

function BloqueArticulo({ b }: { b: Bloque }) {
  switch (b.t) {
    case 'p':
      return <p><TextoMarcado texto={b.texto} /></p>;
    case 'lista': {
      const Lista = b.ordenada ? 'ol' : 'ul';
      return (
        <Lista>
          {b.items.map((it, i) => <li key={i}><TextoMarcado texto={it} /></li>)}
        </Lista>
      );
    }
    case 'pasos':
      return (
        <ol>
          {b.items.map((it, i) => (
            <li key={i}>
              <strong>{it.titulo}.</strong> <TextoMarcado texto={it.texto} />
            </li>
          ))}
        </ol>
      );
    case 'tabla': {
      // Con más de tres columnas, en el móvil cada fila pasa a ser una tarjeta con la etiqueta de su columna (blog.css,
      // `.art-tabla--ancha`): una tabla que se desliza de lado no se lee en un teléfono. Los `role` explícitos conservan la
      // tabla para un lector de pantalla aunque el CSS cambie su `display`.
      return (
        <figure>
          <div className="art-tabla-marco">
            <table role="table" className={b.cabecera.length > 3 ? 'art-tabla art-tabla--ancha' : 'art-tabla'}>
              <thead role="rowgroup">
                <tr role="row">{b.cabecera.map((c) => <th key={c} role="columnheader" scope="col">{c}</th>)}</tr>
              </thead>
              <tbody role="rowgroup">
                {b.filas.map((f, i) => (
                  <tr key={i} role="row">
                    {f.map((c, j) => <td key={j} role="cell" data-columna={b.cabecera[j] || undefined}><TextoMarcado texto={c} /></td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {b.nota && <figcaption><TextoMarcado texto={b.nota} /></figcaption>}
        </figure>
      );
    }
    case 'nota':
      return <Callout title={b.titulo}><TextoMarcado texto={b.texto} /></Callout>;
    case 'producto':
      return (
        <div className="blg-caja">
          <h3>{b.titulo}</h3>
          <p>{textoPlano(b.texto)}</p>
          <Link href="/crear-estudio" className="blg-boton">{CTA_ALTA}</Link>
        </div>
      );
    case 'llamada':
      return (
        <aside className="art-recurso">
          <p>
            <TextoMarcado texto={b.texto} />{' '}
            <Link href="/crear-estudio">Empieza gratis con Tentare</Link> o <Link href="/precios">mira los precios</Link>.
          </p>
        </aside>
      );
    case 'cifras':
      return <StatBlock eyebrow={b.titulo} stats={b.cifras.map((c) => ({ value: c.valor, label: c.etiqueta }))} note={textoPlano(b.nota)} />;
    case 'herramienta':
      if (b.id === 'prueba-software' || b.id === 'limite-gratis') return <PreparadorPruebaSoftware conLimite={b.id === 'limite-gratis'} origenCanonico={urlDe('/')} />;
      return b.id === 'calculadora-bonos' ? <CalculadoraBonos /> : <CalculadoraRentabilidad />;
    case 'descarga': {
      // Sin captcha de servidor la ruta responde 503 a todo: mejor no enseñar un
      // formulario que siempre falla. Aparece solo en el primer despliegue que
      // tenga `TURNSTILE_SECRET_KEY` (la página es estática: se decide al construir).
      if (!captchaDeServidorListo()) return null;
      // Al cliente le llegan los textos del recuadro; el archivo va por correo
      // (su ruta no es secreta, ver lib/recursos/descargas.ts).
      const r = RECURSOS_DESCARGABLES[b.recurso];
      return <DescargaRecurso recurso={b.recurso} formato={r.formato} llamada={r.llamada} promesa={r.promesa} />;
    }
  }
}

export function ArticuloDatos({ a }: { a: Articulo }) {
  const toc: TocItem[] = [
    ...a.secciones.map((s) => ({ id: s.id, label: s.titulo })),
    { id: 'preguntas-frecuentes', label: 'Preguntas frecuentes' },
    ...(a.fuentes.length ? [{ id: 'fuentes', label: 'Fuentes' }] : []),
  ];
  // La llamada a mitad de texto, solo donde hay un recurso relevante (recursos-intermedios.ts).
  const recurso = recursoIntermedio(a.slug);
  const trasSeccion = recurso ? seccionDeLaLlamada(a) : -1;

  return (
    <PageShell>
      <Ld data={migasLd(a)} />
      <Ld data={articuloLd(a)} />
      <Ld data={faqLd(a)} />
      <ArticleShell
        slug={a.slug}
        title={a.titulo}
        intro={textoPlano(a.entradilla)}
        readTime={`${minutosLectura(contarPalabras(a))} min de lectura`}
        toc={toc}
        cta={{ ...a.cta, texto: textoPlano(a.cta.texto) }}
        descargas={a.secciones.flatMap((s) => s.bloques).flatMap((b) => (b.t === 'descarga' ? [b.recurso] : []))}
      >
        {/* La respuesta directa, arriba del todo: es lo que citan los fragmentos
            destacados y las IA. Sin caja ni etiqueta: un primer párrafo. */}
        <section aria-label="En resumen">
          <p className="art-lead"><TextoMarcado texto={a.respuesta} /></p>
        </section>
        <FotosDeSeccion slug={a.slug} seccion="inicio" />
        <CajaEmpieza />

        {a.secciones.map((s, n) => (
          <Fragment key={s.id}>
            <section aria-labelledby={s.id}>
              <h2 id={s.id}>{s.titulo}</h2>
              {/* La foto de una sección va detrás de su primer bloque: junto al texto del que habla. */}
              {s.bloques.map((b, i) => (
                <Fragment key={i}>
                  <BloqueArticulo b={b} />
                  {i === 0 && <FotosDeSeccion slug={a.slug} seccion={s.id} />}
                </Fragment>
              ))}
            </section>
            {recurso && n === trasSeccion && (
              <aside className="art-recurso">
                <p>
                  {recurso.texto}{' '}
                  <Link href={recurso.href}>{recurso.enlace}</Link>.
                </p>
              </aside>
            )}
          </Fragment>
        ))}

        <section className="art-faq" aria-labelledby="preguntas-frecuentes">
          <h2 id="preguntas-frecuentes">Preguntas frecuentes</h2>
          <ArticleFaq items={a.faq.map((f) => ({ q: textoPlano(f.q), a: textoPlano(f.a) }))} abiertas />
        </section>

        {a.fuentes.length > 0 && (
          <section className="art-fuentes" aria-labelledby="fuentes">
            <h2 id="fuentes">Fuentes</h2>
            <ol>
              {a.fuentes.map((f) => (
                <li key={f.url}><a href={f.url} target="_blank" rel="noopener noreferrer">{f.titulo}</a> · consultada el {fechaLarga(f.consultada)}</li>
              ))}
            </ol>
          </section>
        )}
      </ArticleShell>
    </PageShell>
  );
}
