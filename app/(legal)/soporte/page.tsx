import type { Metadata } from 'next';
import Link from 'next/link';
import { LEGAL } from '@/lib/legal-info';
import { ArticleFaq } from '@/components/recursos/ArticleFaq';
import { FaqStructuredData, PageBreadcrumb, PaginaStructuredData } from '@/components/recursos/ArticleStructuredData';
import { IMAGEN_COMPARTIR } from '@/lib/seo/compartir';
import { FAQ_SOPORTE } from '@/lib/seo/faq-hubs';
import { paginaDe, urlDe } from '@/lib/seo/paginas';

// La URL de soporte que pide el App Store (y que cualquiera puede abrir sin cuenta).
// Dice la verdad sobre quién resuelve qué: las reservas, los bonos y los cobros
// los gestiona cada estudio; la app y la cuenta, Tentare.
const PATH = '/soporte';
const pagina = paginaDe(PATH)!;

export const metadata: Metadata = {
  title: pagina.titulo,
  description: pagina.descripcion,
  alternates: { canonical: urlDe(PATH) },
  openGraph: { siteName: 'Tentare', type: 'website', title: pagina.titulo, description: pagina.descripcion, url: urlDe(PATH), images: [IMAGEN_COMPARTIR] },
};

export default function Soporte() {
  return (
    <>
      <PageBreadcrumb path={PATH} name="Soporte" />
      <PaginaStructuredData path={PATH} tipo="ContactPage" sobre="empresa" />
      <h1>Soporte</h1>
      <p className="lead">Te ayudamos a encontrar a la persona adecuada y a resolver el problema con los datos necesarios.</p>

      <section aria-labelledby="soporte-alumna">
        <h2 id="soporte-alumna">Si vas a clase en un estudio</h2>
        <p>
          Tus reservas, bonos, cuotas y pagos los gestiona tu estudio. Para cambiar una reserva, pedir una devolución
          o consultar una clase, escríbele desde <strong>Ayuda</strong> en la app: allí encontrarás sus datos de contacto.
        </p>
      </section>

      <section aria-labelledby="soporte-cuenta">
        <h2 id="soporte-cuenta">Problemas con la app o con tu cuenta</h2>
        <p>
          Si no puedes entrar, la app falla o algo no se muestra bien, escríbenos a{' '}
          <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a>. Incluye el correo de tu cuenta, el nombre del estudio,
          qué estabas intentando hacer, el modelo de teléfono y la hora aproximada. Una captura también puede ayudar.
          No envíes contraseñas ni códigos de acceso.
        </p>
      </section>

      <h2>Borrar tu cuenta</h2>
      <p>
        Desde la app: <strong>Perfil → Privacidad y datos → Borrar mi cuenta de Tentare</strong>. Se borra al
        momento y ya no podrás entrar con ella en ningún estudio. Cada estudio conserva tu ficha y lo que la ley le
        obliga a guardar, como facturas y pagos. Si alguna vez entraste con Apple, quita también {LEGAL.marca} en
        los Ajustes del iPhone, en tu cuenta de Apple → Iniciar sesión con Apple.
      </p>

      <p>
        Si trabajas en un estudio, desde Tentare Manager: <strong>Más → Ajustes → Borrar mi cuenta</strong>. Se
        borra en un mes como máximo y te avisamos por correo. Si llevas el estudio, antes te escribimos para decidir qué
        pasa con él. Las clases y los registros del estudio se quedan en el estudio.
      </p>

      <h2>Que un estudio borre tus datos</h2>
      <p>
        Si además quieres que tu estudio borre los datos que tiene de ti, pídeselo desde la app:{' '}
        <strong>Perfil → Privacidad y datos → Solicitar la eliminación de mis datos</strong>. La solicitud le llega a
        tu estudio, que es el responsable de tus datos y la gestiona en un plazo máximo de 30 días. También puedes
        escribir a <a href={`mailto:${LEGAL.emailPrivacidad}`}>{LEGAL.emailPrivacidad}</a>. Más detalle en la{' '}
        <a href="/privacidad">política de privacidad</a>.
      </p>

      <h2>Si tienes un estudio</h2>
      <p>
        Busca instrucciones paso a paso en el <Link href="/ayuda">Centro de Ayuda</Link> y las últimas novedades en{' '}
        <Link href="/ayuda/novedades">Novedades</Link>. Desde el panel puedes abrir soporte directamente; también
        puedes escribir a <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a>. Para poder investigarlo, indica el
        nombre del estudio, el correo de acceso y los pasos que reprodujeron el problema.
      </p>

      <h2 id="preguntas-frecuentes">Preguntas frecuentes</h2>
      <FaqStructuredData items={FAQ_SOPORTE} />
      <ArticleFaq items={FAQ_SOPORTE} abiertas />
    </>
  );
}
