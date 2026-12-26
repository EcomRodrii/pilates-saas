import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Check, CircleHelp, CircleDollarSign, Layers, Percent, Store } from 'lucide-react';
import { MiniaturaFuncion } from '@/components/funcionalidades/PortadaFuncion';
import { PageBreadcrumb, PaginaStructuredData } from '@/components/recursos/ArticleStructuredData';
import { OrganizationStructuredData } from '@/components/OrganizationStructuredData';
import { CierreHub, Etiqueta, FaqHub, HeroHub, HubShell } from '@/components/web/hub/Hub';
import { DISCIPLINAS, disciplinaDe, type Disciplina } from '@/components/soluciones/disciplinas/fotos';
import { FotoDisciplina } from '@/components/soluciones/disciplinas/piezas';
import { GRATIS_CON_LIMITES, LIMITES_GRATIS } from '@/lib/landing/founding-gratis';
import { paginaDe, relacionadasDe, urlDe } from '@/lib/seo/paginas';
import { FAQ_SOLUCIONES } from '@/lib/seo/faq-hubs';
import '@/components/funcionalidades/funcion.css';

// Índice de /soluciones (fase 5 del rediseño, 23-sep). Hasta entonces la URL daba 404 aunque colgaran de ella tres páginas: un hueco
// en las migas de pan y en el árbol que Google recorre. Las tarjetas salen del registro (`relacionadas` de esta página en
// lib/seo/paginas.ts), no de una lista aquí.
//
// 25-dic-2026: arriba, las tres disciplinas (Pilates, yoga y barre) con la foto de su página; debajo, lo demás. Antes abría una tarjeta
// del centro de Pilates que llevaba a la home.
// 16-nov-2026: al idioma de la home nueva (components/web/hub/Hub.tsx). Cada tarjeta dice PARA QUIÉN es («Si tienes…») con tres cosas
// concretas de esa solución, y la que no tiene foto (cambiarse de programa) enseña lo que se revisa antes de tocar nada.
//
// ⚠️ Las frases de «Si…» y las pastillas salen de lo que ya dicen las páginas de cada solución y el registro; no añaden funciones. Y la
// sección «Lo que no cambia» repite solo lo que ya consta en /precios (sin comisión de Tentare, el mismo precio público) y en las
// páginas de solución (es la misma plataforma para yoga y Pilates).

const PATH = '/soluciones';
const pagina = paginaDe(PATH)!;

export const metadata: Metadata = {
  title: pagina.titulo,
  description: pagina.descripcion,
  alternates: { canonical: urlDe(PATH) },
  openGraph: { siteName: 'Tentare', type: 'website', locale: 'es_ES', title: pagina.titulo, description: pagina.descripcion, url: urlDe(PATH) },
};

/** Para quién es cada una y qué trae de concreto. */
const PARA: Record<string, { si: string; trae: string[] }> = {
  '/soluciones/programa-de-gestion-para-estudio-de-pilates': { si: 'Quieres llevar tu centro de Pilates entero, de la reserva a la factura, en un solo programa.', trae: ['Plazas fijas y recuperaciones', 'Mensualidades y bonos', 'Cobros y facturas'] },
  '/soluciones/estudio-de-pilates-reformer': { si: 'Tus reformers son las plazas y cada una se reserva por separado.', trae: ['Aforo por sala', 'Plazas fijas', 'Lista de espera'] },
  '/soluciones/estudio-de-yoga': { si: 'Das yoga, solo o junto al Pilates, y vendes clase suelta, bono y mensualidad.', trae: ['Cada estilo, un tipo de clase', 'Talleres con precio propio', 'Mensualidades'] },
  '/soluciones/estudio-de-barre': { si: 'Das barre, con su propio aforo, solo o junto al Pilates y al yoga.', trae: ['Aforo por clase', 'Lista de espera', 'Membresías'] },
  '/soluciones/abrir-un-estudio': { si: 'Estás montando tu estudio y quieres empezar con todo listo.', trae: ['Tu horario', 'Tu página de reservas', 'Tu app'] },
  '/funcionalidades/multi-centro': { si: 'Tienes dos o más centros y no quieres mezclar sus datos.', trae: ['Un solo acceso', 'Datos separados', 'Instructores en varios centros'] },
  '/soluciones/cambiar-de-software': { si: 'Vienes de otro programa y no quieres perder tus datos.', trae: ['Clientes y bonos', 'Reservas y pagos', 'Reversible con un clic'] },
};

const IGUAL = [
  { titulo: 'El mismo producto', texto: 'Reservas, bonos, cobros, app y equipo son los mismos en todos los tipos de estudio. Cambia cómo los configuras: tus clases, tus bonos y tus reglas.' },
  { titulo: 'El mismo precio público', texto: `Empiezas gratis, con ${LIMITES_GRATIS}, y los planes de pago están en `, enlace: { href: '/precios', texto: 'Precios' }, cola: '. Sin permanencia.' },
  { titulo: 'Sin comisión sobre tus cobros', texto: 'Tentare no añade ninguna comisión a lo que cobras a tus clientes. Solo pagas la de Stripe por procesar cada pago.' },
] as const;

/** Las tres principales, arriba y con su foto (25-dic-2026). El resto sale del registro. */
const TRES: Disciplina[] = ['pilates', 'yoga', 'barre'];

export default function SolucionesPage() {
  const soluciones = relacionadasDe(PATH).filter(s => !disciplinaDe(s.path));
  return (
    <HubShell fija="soluciones">
      <OrganizationStructuredData />
      <PageBreadcrumb path={PATH} name="Soluciones" />
      <PaginaStructuredData path={PATH} tipo="CollectionPage" />

      <HeroHub
        etiqueta={<Etiqueta icono={<Store size={16} strokeWidth={1.6} />}>Soluciones</Etiqueta>}
        categoria="Software para cada tipo de estudio"
        titulo={<>Tentare, según tu estudio.</>}
        texto="Es el mismo producto y el mismo precio para todos. Lo que cambia es por dónde empezar: un centro de Pilates (Reformer, Mat o suelo), uno de yoga, uno de barre, varias sedes o venir de otro programa."
      />

      <div className="hx-sol">
        <div className="hx-tres">
          {TRES.map(d => {
            const s = paginaDe(DISCIPLINAS[d].path)!;
            const para = PARA[s.path];
            return (
              <Link key={s.path} href={s.path} className={`hx-sol-card hx-tres-card hx-tres-card--${d}`}>
                <div className="hx-tres-foto"><FotoDisciplina disciplina={d} sizes="(max-width: 1000px) 80vw, 400px" perezosa={d !== 'pilates'} /></div>
                <div className="hx-sol-cuerpo">
                  <h2>{s.etiqueta}</h2>
                  <p>{para.si}</p>
                  <ul className="lf-chips">{para.trae.map(t => <li key={t}>{t}</li>)}</ul>
                  <span className="hx-sol-ir">Ver el programa <ArrowRight size={16} strokeWidth={1.8} aria-hidden /></span>
                </div>
              </Link>
            );
          })}
        </div>

        <h2 className="hx-tres-mas">Y según el momento de tu estudio</h2>
        <div className="hx-sol-malla">
          {soluciones.map(s => {
            const para = PARA[s.path];
            return (
              <Link key={s.path} href={s.path} className="hx-sol-card">
                <div className="hx-sol-visual">
                  {/* La de cambiarse de programa enseña lo que se revisa antes de tocar nada; las demás, la foto de su página. */}
                  <MiniaturaFuncion path={s.path} sizes="(max-width: 1000px) 94vw, 640px" />
                </div>
                <div className="hx-sol-cuerpo">
                  <h3>{s.etiqueta}</h3>
                  <p>{para?.si ?? s.resumen ?? s.descripcion}</p>
                  {para && <ul className="lf-chips">{para.trae.map(t => <li key={t}>{t}</li>)}</ul>}
                  <span className="hx-sol-ir">Ver la solución <ArrowRight size={16} strokeWidth={1.8} aria-hidden /></span>
                </div>
              </Link>
            );
          })}
        </div>
      </div>

      <section id="barre" className="hx-igual" aria-labelledby="barre-titulo">
        <div className="hx-igual-izq">
          <Etiqueta icono={<Layers size={15} strokeWidth={1.6} />}>Estudio de barre</Etiqueta>
          <h2 id="barre-titulo">Software para gestionar clases de barre, bonos y reservas.</h2>
          <p>En Tentare, barre es un tipo de clase: le das un nombre, una sala y un aforo. Puede compartir calendario con Pilates y yoga, con bonos y reglas de reserva por tipo de clase. Es el mismo motor de reservas; no hay una versión específica de barre.</p>
          <p>Mira el <Link href="/soluciones/estudio-de-barre">programa para estudios de barre</Link>, consulta los <Link href="/precios">planes y límites vigentes</Link> y prueba tu operativa antes de elegir.</p>
        </div>
        <ul>
          <li><div><h3>Define cuántas personas caben</h3><p>Configura la sala y el horario de barre. La capacidad es la que defines para esa sala. Revisa <Link href="/funcionalidades/calendario-y-salas">el calendario y los aforos</Link>.</p></div></li>
          <li><div><h3>Elige bono o cuota</h3><p>Un bono descuenta sesiones. Para reservar un hueco fijo cada semana hace falta una cuota que incluya esa clase. Lee <Link href="/ayuda/bonos/plazas-fijas">los requisitos de las clases fijas</Link>.</p></div></li>
          <li><div><h3>Comprueba una cancelación y el cobro</h3><p>Prueba una clase llena y su <Link href="/funcionalidades/lista-de-espera">lista de espera</Link>. Para vender bonos online necesitas conectar Stripe; también puedes registrar pagos manuales. Consulta <Link href="/funcionalidades/bonos-y-membresias">bonos y cuotas</Link>.</p></div></li>
        </ul>
      </section>

      <section className="hx-igual" aria-labelledby="hx-igual-t">
        <div className="hx-igual-izq">
          <Etiqueta icono={<CircleDollarSign size={15} strokeWidth={1.6} />}>Lo que no cambia</Etiqueta>
          <h2 id="hx-igual-t">Elijas la que elijas, esto es igual.</h2>
          <p>No hay una versión «para yoga» ni otra «para reformer»: hay una plataforma, y estas son las tres cosas que no dependen de tu tipo de estudio.</p>
        </div>
        <ul>
          {IGUAL.map(i => (
            <li key={i.titulo}>
              <span className="hx-igual-check" aria-hidden="true">{i.titulo.includes('comisión') ? <Percent size={16} strokeWidth={1.8} /> : <Check size={16} strokeWidth={2} />}</span>
              <div>
                <h3>{i.titulo}</h3>
                <p>
                  {i.texto}
                  {'enlace' in i && <><Link href={i.enlace.href}>{i.enlace.texto}</Link>{i.cola}</>}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* Las preguntas del índice (Ronda 1, 19-oct-2026): las soluciones tienen las suyas; esta es la de quien aún no sabe cuál es la suya. Marcado y texto, del mismo array. */}
      <FaqHub
        id="preguntas"
        icono={<CircleHelp size={15} strokeWidth={1.6} />}
        etiqueta="Preguntas"
        titulo="Antes de elegir tu caso."
        texto="Si no sabes cuál es el tuyo, casi seguro es una de estas."
        items={FAQ_SOLUCIONES}
      />

      <CierreHub titulo="Pruébalo con tu estudio de verdad." texto={`${GRATIS_CON_LIMITES}, sin tarjeta y sin permanencia.`} />
    </HubShell>
  );
}
