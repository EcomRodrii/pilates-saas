import type { Metadata } from 'next';
import Link from 'next/link';
import { Check } from 'lucide-react';
import { HubShell } from '@/components/web/hub/Hub';
import { PageBreadcrumb, PaginaStructuredData } from '@/components/recursos/ArticleStructuredData';
import { OrganizationStructuredData } from '@/components/OrganizationStructuredData';
import { CierreCta, FeatureFaq } from '@/components/funcionalidades/bloques';
import { MiniaturaFuncion } from '@/components/funcionalidades/PortadaFuncion';
import { ComparativaPlanes } from '@/components/planes/comparativa-planes';
import { PLAN_INFO } from '@/lib/billing/entitlements';
import { anualDisponible } from '@/lib/billing/billing';
import { TarjetasPrecios } from '@/components/precios/tarjetas-precios';
import { COMPLEMENTOS_DE_PAGO, GRATIS_CON_LIMITES, GRATIS_MARGEN_DIAS, GRATIS_RESERVAS_MES, LIMITES_GRATIS, PRECIO_FOUNDING_PAGO, SI_PASAS } from '@/lib/landing/founding-gratis';
import { funcionalidades, paginaDe, urlDe } from '@/lib/seo/paginas';
import { softwareApplicationLd } from '@/lib/seo/software-application';
import '@/components/funcionalidades/funcion.css';
import '@/components/web/pagina.css';
import { TEXTO_BAJAR_DE_PLAN } from '@/lib/billing/texto-bajada-de-plan';

const PATH = '/precios';
const pagina = paginaDe(PATH)!;

export const metadata: Metadata = {
  title: pagina.titulo,
  description: pagina.descripcion,
  alternates: { canonical: urlDe(PATH) },
  openGraph: { siteName: 'Tentare', type: 'website', locale: 'es_ES', title: pagina.titulo, description: pagina.descripcion, url: urlDe(PATH), images: [{ url: '/precios/opengraph-image' }] },
};

// Precios, topes y features salen de lib/billing/entitlements.ts — la MISMA
// fuente que gobierna lo que el producto deja hacer de verdad. Escribirlos a
// mano aquí sería la vía rápida a una página de precios que promete un límite
// distinto del que aplica el servidor.
//
// ⚠️ Nada de «el más elegido» ni de «más popular» sin datos que lo respalden
// (retirado el 23-sep con OK del fundador: no había ningún estudio de pago). El
// texto del botón es el mismo que en la home (`CTA_ALTA`): desde el 15-oct-2026
// no hay prueba de 7 días, se empieza en Founding Studio gratis, con todo.
// La comparativa por categorías vive en lib/billing/catalogo-planes.ts y la
// pinta <ComparativaPlanes>. Esta página tenía su propia lista de 11 filas
// escrita a mano, y /suscripcion otra distinta de 4 bullets por plan: dos
// promesas del mismo producto que ya habían empezado a separarse. Qué entra y
// qué no (p. ej. marketing, apagado otra vez desde el 2026-08-19) se decide
// allí, no aquí.

// Las dos preguntas de la prueba de 7 días se fueron con ella (15-oct-2026):
// ya no hay prueba, se empieza en Founding Studio gratis.
const FAQ = [
  {
    q: '¿Hay permanencia?',
    a: 'No. Puedes pagar mes a mes o por años, y cancelar cuando quieras. Tus datos son tuyos: puedes exportar clientes, historial y facturas en cualquier momento, también al irte.',
  },
  {
    q: '¿Os lleváis una comisión de lo que cobro a mis clientes?',
    a: 'No. Tentare no añade ninguna comisión sobre tus cobros ni tiene un marketplace donde competir por tus clientes. Lo que sí pagas es la comisión de Stripe por procesar cada pago, que es de Stripe y la ves en su propio panel.',
  },
  {
    q: `¿Qué pasa si supero las ${GRATIS_RESERVAS_MES} reservas del plan gratuito en los últimos 30 días?`,
    a: `Sigues en ${PLAN_INFO.BASE.nombre} por ${PRECIO_FOUNDING_PAGO} € al mes, con IVA incluido y sin tope de clientes ni de reservas; con ese plan, ${COMPLEMENTOS_DE_PAGO} van aparte, como complementos. Tienes ${GRATIS_MARGEN_DIAS} días para pasarte; si no, se cierra el panel y la app de tus clientes sigue funcionando. Las reservas se cuentan sobre los últimos 30 días, y si tienes varios estudios en el plan gratis, se suman. En el plan gratis, la redacción con IA tiene además un tope de 40 usos al día.`,
  },
  {
    q: '¿Y si un mes falla el cobro de mi suscripción?',
    a: 'No se corta el servicio a la primera. Mientras el pago está en reintento el estudio sigue funcionando, para que un problema puntual de tarjeta no deje a tus clientes sin poder reservar.',
  },
  {
    q: '¿La migración desde otra plataforma cuesta aparte?',
    a: 'No se cobra aparte. Traes tus datos con los asistentes de importación; tu sistema actual puede seguir funcionando mientras tanto.',
  },
  {
    q: '¿Puedo cambiar de plan más adelante?',
    a: 'Sí, en los dos sentidos. ' + TEXTO_BAJAR_DE_PLAN + ' Si bajas de plan, las funciones exclusivas del plan superior dejan de estar disponibles: por ejemplo, las varias sedes al dejar el plan Cadena.',
  },
];

export default function PreciosPage() {
  // SoftwareApplication + Offer: el MISMO nodo (`/#software`) que pinta la home,
  // construido en lib/seo/software-application.ts (con las ofertas de Founding
  // Studio gratis). Una sola entidad, un solo objeto: repetirlo con datos
  // distintos en cada página la hace contradecirse.
  const ofertaLd = softwareApplicationLd();

  return (
    <HubShell fija="precios">
      <OrganizationStructuredData />
      <PageBreadcrumb path={PATH} name="Precios" />
      <PaginaStructuredData path={PATH} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ofertaLd).replace(/</g, '\\u003c') }} />

      <header className="hx-hero pre-cab">
        <div className="hx-hero-in">
          <h1 className="hx-h1">
            <span className="hx-h1-cat">Precios del software para estudios de Pilates</span>{' '}
            <span className="hx-h1-promesa">Precio público.<br />Sin permanencia.</span>
          </h1>
          <p className="hx-lead">
            Tres planes, publicados. Sin «solicita una demo para saber el precio», sin comisión sobre tus cobros y sin
            permanencia (también si pagas por años).
          </p>
          <ul className="ft-lista">
            {['Empieza gratis', 'Sin tarjeta de crédito'].map((t) => <li key={t}><Check size={17} strokeWidth={2.2} aria-hidden />{t}</li>)}
          </ul>
        </div>
      </header>

      <div className="pg-zona pre-planes">
        <h2 className="hx-oculto">Los tres planes</h2>
        <TarjetasPrecios anualDisponible={anualDisponible()} />
      </div>

      <div className="pg-zona">
        {/* Respuesta directa a la pregunta que se hace quien compara: pasaje
            autocontenido de ~130 palabras, con las cifras de entitlements.ts
            (nunca escritas a mano). Lo lee igual una persona que un buscador. */}
        <section className="ft-sec">
          <h2>¿Cuánto cuesta un software de gestión para un estudio de Pilates?</h2>
          <div className="ft-sec-c">
            <p className="ft-entradilla">
              Tentare es gratis en el plan {PLAN_INFO.BASE.nombre} (todas las funcionalidades menos varias sedes,{' '}
              {LIMITES_GRATIS}; {SI_PASAS}, y con ese plan {COMPLEMENTOS_DE_PAGO} van aparte), cuesta {PLAN_INFO.ESTUDIO.precioMes} € al mes en el plan{' '}
              {PLAN_INFO.ESTUDIO.nombre}, que los incluye, y{' '}
              {PLAN_INFO.CADENA.precioMes} € en el plan {PLAN_INFO.CADENA.nombre} (dos o más centros bajo la misma marca).
            </p>
            <p>
              Los precios son públicos, con IVA incluido y sin permanencia. Tentare no añade ninguna comisión sobre lo que
              cobras a tus clientes: solo pagas la de Stripe por procesar cada cobro con tarjeta, que es de Stripe. Traer
              tus datos desde otra plataforma no se cobra aparte.
            </p>
          </div>
        </section>

        <section className="pg-bloque">
          <h2 className="pg-h2">Todo lo que incluye Tentare</h2>
          <p className="pg-intro">
            Lo esencial (reservas, cobros, facturación y fichas) está en los tres. Lo que cambia es cuánto se automatiza y se
            controla (las oportunidades y el Autopilot de Rendimiento, sustituciones autónomas, IA) y las sedes; y en {PLAN_INFO.BASE.nombre} de pago, {COMPLEMENTOS_DE_PAGO} van aparte.
          </p>
          {/* La cabecera va pegada arriba: la de la tabla se queda justo debajo (`--cmp-tope`). */}
          <div className="pre-tabla">
            <ComparativaPlanes todoAbierto destacado="ESTUDIO" foundingGratis />
          </div>
          <p className="pg-nota">
            Cada funcionalidad tiene su página con el detalle: <Link href="/funcionalidades">ver todas</Link>
          </p>
        </section>

        <section className="ft-sec">
          <h2>Qué se paga aparte y qué no</h2>
          <div className="ft-sec-c">
            <p className="ft-entradilla">Dicho antes de que lo preguntes, porque es donde el sector suele esconder cosas.</p>
            <div className="pg-dos">
              <div>
                <h3>Incluido en la cuota</h3>
                <ul className="pg-lista">
                  {['Todas las funcionalidades de tu plan', 'Actualizaciones y funciones nuevas', 'Importación de tus datos desde otra plataforma', 'Soporte en español', 'Facturas con numeración legal correlativa', 'Exportación de tus datos cuando quieras'].map((t) => (
                    <li key={t}><Check size={17} strokeWidth={2.2} aria-hidden />{t}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h3>No lo cobramos nosotros</h3>
                <ul className="pg-lista">
                  <li>
                    <span><strong>La comisión de Stripe</strong> por procesar cada cobro con tarjeta. Es de Stripe, la ves en su
                    panel y Tentare no añade nada encima.</span>
                  </li>
                  <li>
                    <span><strong>Tu número de WhatsApp Business</strong>, si quieres enviar por ese canal: se conecta tu propia
                    cuenta de Meta, no una compartida.</span>
                  </li>
                  <li>
                    <span><strong>Lo que te cobre tu banco</strong> por presentar remesas SEPA, si cobras por domiciliación.</span>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        <section className="ft-sec">
          <h2>Preguntas sobre el precio</h2>
          <div className="ft-sec-c"><FeatureFaq items={FAQ} /></div>
        </section>

        <section className="pg-bloque">
          <h2 className="pg-h2">Antes de decidir</h2>
          <p className="pg-intro">
            Mira en detalle lo que vas a usar cada día. Y si vienes de otra plataforma, la <Link href="/comparativa">comparativa</Link> va punto
            por punto.
          </p>
          <div className="st-datos">
            {funcionalidades().slice(0, 6).map((f) => (
              <Link key={f.path} href={f.path} className="hx-rel-card">
                <MiniaturaFuncion path={f.path} />
                <b>{f.etiqueta}</b>
                <span>{f.resumen ?? f.descripcion}</span>
              </Link>
            ))}
          </div>
        </section>

        <CierreCta path={PATH} titulo="Empieza sin poner la tarjeta." body={`${GRATIS_CON_LIMITES}, sin permanencia.`} enlace={{ href: '/soluciones/cambiar-de-software', texto: 'Vengo de otro programa' }} />
      </div>
    </HubShell>
  );
}
