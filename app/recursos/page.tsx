import { Suspense } from 'react';
import Link from 'next/link';
import { OrganizationStructuredData } from '@/components/OrganizationStructuredData';
import { RecursosBlogStructuredData, RecursosBreadcrumb } from '@/components/recursos/ArticleStructuredData';
import { BarraBlog } from '@/components/recursos/BarraBlog';
import { DescargaAlLlegar } from '@/components/recursos/DescargaAlLlegar';
import { FotoBlog } from '@/components/recursos/FotoBlog';
import { PageShell } from '@/components/recursos/PageShell';
import { ResultadosBlog, type GuiaBuscable } from '@/components/recursos/ResultadosBlog';
import { TarjetaGuia } from '@/components/recursos/TarjetaGuia';
import { IslaWeb } from '@/components/web/IslaWeb';
import { PieWeb } from '@/components/web/PieWeb';
import { captchaDeServidorListo } from '@/lib/auth/captcha-servidor';
import { CTA_ALTA, GRATIS_CON_LIMITES } from '@/lib/landing/founding-gratis';
import { RECURSOS_DESCARGABLES } from '@/lib/recursos/descargas';
import { CATEGORIAS_RECURSOS, DESTACADA, fechaCorta } from '@/lib/recursos/guias';
import { portadaDeGuia } from '@/lib/recursos/imagenes';
import { FIRMA_GUIAS } from '@/lib/recursos/schema';
import { AL_LADO_DE_LA_DESTACADA, TARJETAS, recientes, tarjeta, tarjetasDeCategoria } from '@/lib/recursos/tarjetas';
import '@/components/recursos/blog.css';

// La portada del blog (rediseño del 26-dic-2026, a la manera del blog de Shopify; las medidas, en components/recursos/blog.css).
// Página de servidor: todas las guías van enlazadas en el HTML. Solo es de cliente el buscador (ResultadosBlog).
//
// Qué guía va en cada sitio lo dice lib/recursos/tarjetas.ts; qué foto lleva, lib/recursos/imagenes.ts.

/** Las secciones de la portada, en orden. Las claras y las blancas se alternan. */
const SECCIONES = ['abrir', 'rentabilidad', 'operacion', 'software', 'sustituciones', 'espana'] as const;
const EN_FILA = 4;
const nombre = (key: string) => CATEGORIAS_RECURSOS.find((c) => c.key === key)!.label;

const buscables: GuiaBuscable[] = TARJETAS.map((t) => ({
  slug: t.slug,
  categoria: t.categoria,
  // Con las palabras de su dirección: «ocupación» encuentra la guía de las clases valle aunque su título no lo diga.
  texto: `${t.titulo} ${t.resumen} ${t.seccion} ${t.slug.replaceAll('-', ' ')}`,
  tarjeta: <TarjetaGuia guia={t} />,
}));

export default function RecursosPage() {
  const principal = tarjeta(DESTACADA);
  const descarga = RECURSOS_DESCARGABLES['checklist-mensual-estudio-de-pilates'];

  return (
    <PageShell>
      <RecursosBreadcrumb />
      <RecursosBlogStructuredData />
      <div className="blg">
        <OrganizationStructuredData />
        <IslaWeb />
        <BarraBlog />

        <main>
          <Suspense fallback={null}>
            <ResultadosBlog guias={buscables} categorias={CATEGORIAS_RECURSOS} />
          </Suspense>

          <div className="blg-frente">
            <div className="blg-ancho">
              <h1 className="blg-ojo">El blog de Tentare: guías para gestionar un estudio de Pilates, yoga y barre</h1>
              <div className="blg-portada">
                <article className="blg-tarjeta blg-tarjeta--grande">
                  <FotoBlog foto={portadaDeGuia(principal.slug)!} sizes="(max-width: 760px) calc(100vw - 32px), (max-width: 1420px) 48vw, 662px" prioritaria />
                  <p className="blg-seccion">{principal.seccion}</p>
                  <h2><Link href={`/recursos/${principal.slug}`}>{principal.titulo}</Link></h2>
                  <p className="blg-resumen">{principal.resumen}</p>
                  <p className="blg-fecha">Por {FIRMA_GUIAS} · <time dateTime={principal.fecha}>{fechaCorta(principal.fecha)}</time></p>
                </article>
                <div>
                  <div className="blg-alta">
                    <h2>Gestiona tu estudio hoy mismo. Gratis para empezar.</h2>
                    <p>Reservas, bonos, cuotas y la app de tu estudio con tu marca, todo en un solo sitio.</p>
                    <Link href="/crear-estudio" className="blg-boton blg-boton--menta">{CTA_ALTA}</Link>
                    <p className="blg-letra-chica">{GRATIS_CON_LIMITES}</p>
                  </div>
                  {AL_LADO_DE_LA_DESTACADA.map(tarjeta).map((t) => (
                    <article key={t.slug} className="blg-fila">
                      <div>
                        <p className="blg-seccion">{t.seccion}</p>
                        <h2><Link href={`/recursos/${t.slug}`}>{t.titulo}</Link></h2>
                        <p className="blg-fecha">Por {FIRMA_GUIAS} · <time dateTime={t.fecha}>{fechaCorta(t.fecha)}</time></p>
                      </div>
                      <FotoBlog foto={portadaDeGuia(t.slug)!} sizes="160px" />
                    </article>
                  ))}
                </div>
              </div>
            </div>

            <section className="blg-banda blg-banda--clara" aria-labelledby="recientes">
              <div className="blg-ancho">
                <div className="blg-cabecera">
                  <h2 id="recientes" className="blg-t2">Más recientes</h2>
                  <Link href="/recursos?todas" className="blg-vermas">Ver todas las guías</Link>
                </div>
                <div className="blg-tarjetas">
                  {recientes(EN_FILA, [DESTACADA, ...AL_LADO_DE_LA_DESTACADA]).map((t) => <TarjetaGuia key={t.slug} guia={t} foto={false} />)}
                </div>
              </div>
            </section>

            {SECCIONES.map((clave, i) => {
              const guias = tarjetasDeCategoria(clave);
              const enFila = Math.min(guias.length, EN_FILA) as 2 | 3 | 4;
              return (
                <section key={clave} className={i % 2 ? 'blg-banda blg-banda--clara' : 'blg-banda'} aria-labelledby={clave}>
                  <div className="blg-ancho">
                    <div className="blg-cabecera">
                      <h2 id={clave} className="blg-t2">{nombre(clave)}</h2>
                      {guias.length > EN_FILA && (
                        <Link href={`/recursos?categoria=${clave}`} className="blg-vermas" aria-label={`Ver todas las guías de ${nombre(clave)}`}>Ver las {guias.length}</Link>
                      )}
                    </div>
                    <div className="blg-tarjetas" data-guias={enFila}>
                      {guias.slice(0, EN_FILA).map((t) => <TarjetaGuia key={t.slug} guia={t} enFila={enFila} />)}
                    </div>
                  </div>
                </section>
              );
            })}

            {/* Sin captcha de servidor, la ruta de descargas responde 503 a todo: mejor no enseñar un formulario que siempre falla. */}
            {captchaDeServidorListo() && (
              <div className="blg-ancho">
                <div className="blg-recibir">
                  <DescargaAlLlegar recurso="checklist-mensual-estudio-de-pilates" formato={descarga.formato} llamada={descarga.llamada} promesa={descarga.promesa} />
                </div>
              </div>
            )}

            <section className="blg-banda" aria-labelledby="todas">
              <div className="blg-ancho">
                <div className="blg-cabecera">
                  <h2 id="todas" className="blg-t2">Todas las guías</h2>
                  <Link href="/comparativa" className="blg-vermas">Comparativas entre programas</Link>
                </div>
                <ul className="blg-todas">
                  {SECCIONES.map((clave) => (
                    <li key={clave}>
                      <h3>{nombre(clave)}</h3>
                      <ul>{tarjetasDeCategoria(clave).map((t) => <li key={t.slug}><Link href={`/recursos/${t.slug}`}>{t.titulo}</Link></li>)}</ul>
                    </li>
                  ))}
                </ul>
              </div>
            </section>

            <section className="blg-cierre" aria-labelledby="empieza">
              <h2 id="empieza" className="blg-t1">Gestiona tu estudio desde un solo sitio</h2>
              <p>Reservas, bonos, cuotas y la app de tu estudio con tu marca.</p>
              <Link href="/crear-estudio" className="blg-boton blg-boton--grande">{CTA_ALTA}</Link>
              <p className="blg-letra-chica">{GRATIS_CON_LIMITES}, sin permanencia.</p>
            </section>
          </div>
        </main>

        <PieWeb />
      </div>
    </PageShell>
  );
}
