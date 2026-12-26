import type { Metadata } from 'next';
import * as Sentry from '@sentry/nextjs';
import { variablesEstudios } from '@/app/_fuentes/fuentes-estudios';
import { MarcoEstudios } from '@/components/web/estudios/MarcoEstudios';
import { ANCHO, DesdeLaApp, EstudiosEnTuCiudad, H2, Heroe, LaApp, ProbarAlgoNuevo, PublicaTuEstudio, QuePuedesHacer, Resultados, TodosLosEstudios } from '@/components/web/estudios/PortalEstudios';
import { OrganizationStructuredData } from '@/components/OrganizationStructuredData';
import { ArticleFaq } from '@/components/recursos/ArticleFaq';
import { FaqStructuredData, PageBreadcrumb, PaginaStructuredData } from '@/components/recursos/ArticleStructuredData';
import { FAQ_ESTUDIOS } from '@/lib/seo/faq-hubs';
import { directorioDeEstudios, type EstudioEnDirectorio } from '@/lib/descubrir/servidor';
import { disciplinasQueSeDan, filtrarDirectorio, hayFiltro, leerFiltro } from '@/lib/descubrir/portal';
import { PROVINCIAS } from '@/lib/geo/provincias';
import { BASE_URL, paginaDe, urlDe } from '@/lib/seo/paginas';
import { directorioJsonLd, ordenDirectorio } from '@/lib/seo/recomendados-jsonld';

export const dynamic = 'force-dynamic';
const pagina = paginaDe('/estudios')!;

// El canonical es siempre /estudios: las búsquedas (?donde=…) no son páginas aparte.
export const metadata: Metadata = {
  title: pagina.titulo,
  description: pagina.descripcion,
  alternates: { canonical: urlDe('/estudios') },
  openGraph: { siteName: 'Tentare', type: 'website', locale: 'es_ES', title: pagina.titulo, description: pagina.descripcion, url: urlDe('/estudios') },
};

const SIN_PROVINCIA = 'Otros';

export default async function PaginaEstudios({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const consulta = await searchParams;
  const filtro = leerFiltro(consulta);
  // Mandar un buscador en blanco (lleva `donde` vacío) también es pedir la lista entera.
  const verTodos = !hayFiltro(filtro) && (consulta.ver === 'todos' || consulta.donde !== undefined);
  const estudios = await directorioDeEstudios().catch((e) => {
    Sentry.captureException(e);
    return [] as EstudioEnDirectorio[];
  });
  const grupos = new Map<string, EstudioEnDirectorio[]>();
  for (const e of estudios) {
    const provincia = (e.provincia && PROVINCIAS[e.provincia]?.nombre) || SIN_PROVINCIA;
    grupos.set(provincia, [...(grupos.get(provincia) ?? []), e]);
  }
  // Primero los que pagan Tentare («Recomendado»), tanto en la fila de la portada (y su `ItemList`) como en cada provincia.
  const ordenados = [...grupos].sort(([a], [b]) => Number(a === SIN_PROVINCIA) - Number(b === SIN_PROVINCIA) || a.localeCompare(b, 'es'))
    .map(([provincia, suyos]) => [provincia, ordenDirectorio(suyos)] as const);
  const todos = ordenados.flatMap(([, suyos]) => suyos);
  const destacados = ordenDirectorio(todos);
  const encontrados = hayFiltro(filtro) ? filtrarDirectorio(destacados, filtro) : null;
  // El `ItemList` solo describe la portada, la de /estudios sin parámetros.
  const lista = encontrados || verTodos ? null : directorioJsonLd(destacados, BASE_URL);

  const disciplinas = disciplinasQueSeDan(todos);
  const lugares = ordenados.map(([p]) => p).filter((p) => p !== SIN_PROVINCIA);
  // Para las dos secciones de abajo que llevan fotos: solo de estudios, y sin repetir mientras haya.
  const fotos = destacados.filter((e) => e.foto);
  const enTuCiudad = <EstudiosEnTuCiudad estudios={destacados} provincias={lugares} />;

  return (
    <div className={`${variablesEstudios} [--font-titular:var(--fe-bricolage-latin),var(--fe-bricolage-ext),var(--font-figtree)]`}>
      <MarcoEstudios portada busqueda={{ donde: filtro.donde, que: filtro.que || disciplinas.find((c) => c.id === filtro.disciplina)?.nombre }}>
        <OrganizationStructuredData />
        <PageBreadcrumb path="/estudios" name="Estudios" />
        <PaginaStructuredData path="/estudios" tipo="CollectionPage" />
        {lista && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(lista).replace(/</g, '\\u003c') }} />}
        <Heroe filtro={filtro} disciplinas={disciplinas} lugares={lugares} />
        {/* El ancla está siempre: «Buscar» con los campos vacíos también baja a la lista. */}
        <div id="resultados" className="scroll-mt-16">
          {!estudios.length && <p className={`${ANCHO} py-14 text-[var(--w-texto-2)]`}>Ahora mismo no podemos enseñar la lista. Vuelve en un rato.</p>}
          {encontrados && estudios.length > 0 && <Resultados filtro={filtro} estudios={encontrados} sinClases={Boolean(filtro.disciplina || filtro.que) && estudios.some((e) => e.sinClasesLeidas)} />}
          {encontrados && !encontrados.length && estudios.length > 0 && enTuCiudad}
          {verTodos && estudios.length > 0 && <TodosLosEstudios grupos={ordenados} />}
        </div>
        {(encontrados || verTodos) && <PublicaTuEstudio />}
        {!encontrados && !verTodos && (
          <>
            <QuePuedesHacer />
            {estudios.length > 0 && enTuCiudad}
            <PublicaTuEstudio />
            <ProbarAlgoNuevo disciplinas={disciplinas} lugares={lugares} conFoto={fotos.slice(0, 2)} />
            <DesdeLaApp />
            <LaApp estudio={fotos[2] ?? fotos[0]} />
            <section className={`${ANCHO} py-[60px]`} aria-labelledby="preguntas-frecuentes">
              <h2 id="preguntas-frecuentes" className={H2}>Preguntas frecuentes</h2>
              <FaqStructuredData items={FAQ_ESTUDIOS} />
              <div className="max-w-[820px] pt-4"><ArticleFaq items={FAQ_ESTUDIOS} /></div>
            </section>
          </>
        )}
      </MarcoEstudios>
    </div>
  );
}
