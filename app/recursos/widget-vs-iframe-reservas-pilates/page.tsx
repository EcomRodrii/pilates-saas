import type { Metadata } from 'next';
import Link from 'next/link';
import { ArticleShell, CajaEmpieza, FotosDeSeccion } from '@/components/recursos/ArticleShell';
import { imagenesOpenGraph } from '@/lib/recursos/imagenes';
import { guia } from '@/lib/recursos/guias';
import { openGraphGuia } from '@/lib/recursos/schema';
import { ArticleFaq } from '@/components/recursos/ArticleFaq';
import { PageShell } from '@/components/recursos/PageShell';
import { Callout, Checklist } from '@/components/recursos/ArticlePrimitives';
import { ArticleStructuredData, FaqStructuredData } from '@/components/recursos/ArticleStructuredData';
import { urlDe, paginaDe } from '@/lib/seo/paginas';

// Guía de INSTALACIÓN (cómo se monta, en qué CMS, qué configurar y el checklist). La de
// DECISIÓN —por qué no redirigir y qué opciones hay— es /recursos/reservas-en-tu-web.
// Hasta el 23-sep las dos se titulaban «Cómo integrar reservas … en tu web».
const TITLE = 'Cómo instalar reservas en tu web: WordPress, Wix y Squarespace paso a paso';
const SLUG = 'widget-vs-iframe-reservas-pilates';

const GUIA = guia('widget-vs-iframe-reservas-pilates');

// Título y descripción, del registro (lib/recursos/guias.ts → lib/seo/paginas.ts):
// los mismos del sitemap, las migas y llms.txt.
const SEO = paginaDe('/recursos/widget-vs-iframe-reservas-pilates')!;

export const metadata: Metadata = {
  title: SEO.titulo,
  description: SEO.descripcion,
  alternates: { canonical: urlDe(`/recursos/${SLUG}`) },
  openGraph: {
    siteName: 'Tentare',
    type: 'article',
    title: TITLE,
    description: 'El método que elijas determina cuántos clientes potenciales llegan al final del proceso sin abandonar.',
    url: urlDe(`/recursos/${SLUG}`),
    ...openGraphGuia(GUIA.slug),
  },
  twitter: { card: 'summary_large_image', images: imagenesOpenGraph(GUIA.slug) },
};

const TOC = [
  { id: 's1', label: 'Las tres formas, comparadas' },
  { id: 's2', label: 'Paso a paso: WordPress, Wix, Squarespace' },
  { id: 's3', label: 'Qué configurar después' },
  { id: 's4', label: 'Lo que exige la ley en España' },
  { id: 's5', label: 'Checklist antes de publicar' },
  { id: 'preguntas-frecuentes', label: 'Preguntas frecuentes' },
];

// Visibles en la página y en su FAQPage: la misma lista. Cada respuesta resume lo que ya cuenta la guía.
const FAQ = [
  {
    q: '¿Qué diferencia hay entre un widget y un iframe?',
    a: 'El iframe mete la web del proveedor en un recuadro dentro de tu página: parece integrado, pero el cliente sigue en una web de terceros, y en el móvil suele dar problemas de tamaño. El widget se pinta en tu propia página y puede tomar tus colores y tu tipografía.',
  },
  {
    q: '¿Cómo pongo un sistema de reservas en WordPress?',
    a: 'Instala el plugin de tu proveedor desde Plugins, Añadir nuevo; configura clases, horarios y plazas; e inserta el calendario en la página con su bloque o con un shortcode. Si solo te dan un fragmento de código, pégalo en un bloque de HTML personalizado.',
  },
  {
    q: '¿Se pueden poner reservas en Wix o en Squarespace?',
    a: 'Sí. No admiten los plugins de WordPress, pero sí un bloque de código: pegas ahí el código del widget que te da tu proveedor y ajustas el alto para que se vea bien en el móvil.',
  },
  {
    q: '¿Qué hay que probar antes de publicarlo?',
    a: 'Haz una reserva completa desde un móvil real, con su pago, y comprueba que llega el correo de confirmación con el nombre de tu estudio. Mira también que la política de cancelación se vea antes de confirmar.',
  },
  {
    q: '¿Necesito firmar algo con el proveedor del programa de reservas?',
    a: 'Sí. Si guarda datos de tus clientes, es encargado del tratamiento y el RGPD pide un contrato de encargo. Casi todos lo tienen listo para firmar en su panel, pero firmarlo es responsabilidad tuya.',
  },
];

export default function WidgetVsIframePage() {
  return (
    <PageShell>
      <ArticleStructuredData
        title={TITLE}
        description="Las tres formas reales de integrar reservas web para Pilates, cómo instalarlas en WordPress, Wix y Squarespace, qué configurar después y el checklist legal y técnico antes de publicar."
        slug={SLUG}
      />
      <FaqStructuredData items={FAQ} />
      <ArticleShell
        slug={GUIA.slug}
        title={TITLE}
        intro="¿Tu botón de «Reserva aquí» lleva a los clientes fuera de tu web justo cuando están a punto de confirmar la clase? El método que elijas determina directamente cuántas de esos clientes potenciales llegan al final del proceso sin abandonar."
        readTime={`${GUIA.lectura} min de lectura`}
        toc={TOC}
        cta={{ titulo: 'El widget nativo, sin montarlo tú a mano', texto: 'Tentare gestiona pagos, bonos, cancelaciones, lista de espera y recordatorios desde el mismo widget — sin iframe y con tu marca en todo momento.' }}
      >
        <section aria-label="En resumen">
          <p className="art-lead">Hay tres formas de poner las reservas en tu web: un enlace que lleva a otra plataforma (lo más rápido y lo que más clientes pierde), un iframe y un widget. Para la mayoría de los estudios conviene el widget: en WordPress se instala con un plugin o un bloque, y en Wix, Squarespace o Webflow se pega el código del proveedor.</p>
        </section>
        <p>No es un detalle técnico secundario: es la diferencia entre llenar tus clases y tener plazas vacías. En este artículo encontrarás las tres opciones reales para integrar un sistema de reservas para pilates en tu web, cómo instalar cada una en las plataformas más habituales, qué configurar una vez el sistema está en marcha y qué revisar antes de publicarlo.</p>

        <p>Si todavía no tienes claro si merece la pena integrarlo, empieza por <Link href="/recursos/reservas-en-tu-web">por qué mandar al cliente a otra web te cuesta reservas</Link>; esta guía es la de instalación.</p>

        <FotosDeSeccion slug={GUIA.slug} seccion="inicio" />
        <CajaEmpieza />

        <h2 id="s1">Las tres formas de integrar reservas web para pilates (y en qué se diferencian de verdad)</h2>
        <p>Antes de tocar ningún código, conviene entender qué opciones tienes y qué impacto tiene cada una sobre la experiencia de tus clientes. No todas las integraciones son iguales, y elegir mal tiene consecuencias directas en conversión.</p>

        <div className="art-tabla-marco" style={{ margin: '32px 0 40px' }}>
          <table className="art-tabla">
            <thead><tr><th scope="col">Método</th><th scope="col">Qué supone</th></tr></thead>
            <tbody>
              <tr><td>Redirección externa</td><td>La que más conversión pierde</td></tr>
              <tr><td>Iframe</td><td>Solución intermedia</td></tr>
              <tr><td>Widget nativo</td><td>La mejor experiencia para el cliente</td></tr>
            </tbody>
          </table>
        </div>

        <h3>Redirección externa: lo más rápido, lo que más conversión cuesta</h3>
        <p>Con la redirección externa, el botón de reserva lleva al cliente a la plataforma del proveedor en una página completamente diferente. Es la opción más extendida porque no requiere configuración técnica: pegas un enlace y listo. El problema es que el cliente abandona tu web, pierde el contexto de tu marca y el sistema del proveedor no siempre la devuelve a tu página al terminar.</p>

        <h3>Iframe: solución intermedia con sus propias limitaciones</h3>
        <p>El iframe incrusta el sistema del proveedor dentro de un recuadro en tu propia página. Visualmente parece integrado, pero técnicamente no lo está: el cliente sigue interactuando con una web de terceros dentro de un marco. Los problemas más habituales en móvil son el diseño que no se adapta bien a pantallas pequeñas, el desplazamiento horizontal y los <a href="https://help.reservio.com/es/articles/10656312-como-solucionar-los-problemas-del-boton-de-reserva-en-iframe-en-safari-iphone-y-ipad" target="_blank" rel="noopener noreferrer nofollow">fallos en Safari para iPhone</a>, donde la protección contra el seguimiento entre sitios puede bloquear las cookies de terceros dentro del iframe y romper el flujo de reserva. Úsalo solo como solución temporal o cuando el proveedor no ofrezca una alternativa mejor.</p>

        <h3>Widget nativo: la integración que sí cuida la experiencia de usuario</h3>
        <p>Un widget nativo es un fragmento de código que se muestra directamente en tu página, puede adaptarse a tus colores y tipografía, y el proceso de reserva ocurre sin que el cliente salga en ningún momento de tu dominio. El cliente permanece en tu web, con tu marca, desde que aterriza hasta que confirma la clase. El <Link href="/funcionalidades/reservas-online">software de gestión</Link> para <Link href="/">estudios de pilates</Link> de Tentare ofrece un widget de reservas configurado con los colores y la imagen de tu estudio: con la sesión iniciada, el cliente reserva dentro de tu web; la primera vez, la reserva se termina en la página de tu estudio en Tentare.</p>

        <Callout title="¿Por qué la redirección cuesta tanto?">
          Si quieres entender la fuga de confianza que provoca la redirección externa, y por qué el widget embebido es la opción más rentable para la mayoría, lee <Link href="/recursos/reservas-en-tu-web">cómo integrar reservas de Pilates en tu propia web</Link>.
        </Callout>

        <h2 id="s2">Cómo integrar reservas web paso a paso: WordPress, Wix y Squarespace</h2>
        <p>El método de instalación varía según la plataforma con la que hayas construido tu web. Si tu plataforma no aparece en la lista, consulta si admite la inserción de código personalizado: en ese caso, el proceso es equivalente al de Wix o Squarespace. Aquí tienes el flujo concreto para las plataformas más habituales.</p>

        <h3>En WordPress: plugin, shortcode o HTML personalizado</h3>
        <p>WordPress es la plataforma que más opciones ofrece para instalar un sistema de reservas para pilates. El proceso básico es siempre el mismo, aunque varía ligeramente según el maquetador que uses.</p>
        <ol>
          <li>Ve a <em>Plugins &gt; Añadir nuevo</em> en tu panel de WordPress, busca el <a href="https://www.booknetic.com/es/blog/mejores-plugins-wordpress-reservas-gimnasios-fitness" target="_blank" rel="noopener noreferrer nofollow">plugin de reservas para pilates</a> de tu proveedor e instálalo.</li>
          <li>Configura el plugin con tus clases, horarios, capacidad de plazas y notificaciones básicas.</li>
          <li>Crea o edita la página donde quieres mostrar el calendario de reservas online.</li>
          <li>Inserta el widget según tu maquetador: con el editor de bloques nativo puedes usar el bloque específico del plugin o un bloque de shortcode; con Elementor, arrastra el widget del plugin al lienzo o usa el widget de shortcode con el código del proveedor; si el proveedor facilita un fragmento de código HTML, pégalo en un bloque de HTML personalizado.</li>
          <li>Publica la página y haz una reserva de prueba completa antes de comunicarlo a tus clientes.</li>
        </ol>

        <h3>En Wix, Squarespace y Webflow: insertar el código del proveedor</h3>
        <p>Estas plataformas no admiten plugins de WordPress. El método en los tres casos es pegar el <a href="https://schedulingkit.com/hub/scheduling/embed-booking-widget-complete-guide" target="_blank" rel="noopener noreferrer nofollow">código del widget de reservas</a> que te facilite tu proveedor. En Wix, añade un elemento de HTML personalizado desde el editor, pega el código y ajusta las dimensiones del contenedor para que se vea bien en móvil. En Squarespace, añade un bloque de tipo &quot;Code&quot; o &quot;Embed&quot;, pega el fragmento de código y comprueba que no queda cortado por los márgenes del tema. En Webflow el proceso es equivalente: añade un componente de incrustación en el diseñador y pega el código.</p>
        <p>Un punto que se pasa por alto con frecuencia: si el widget de reservas no es adaptable a móvil por defecto, ajusta manualmente la altura mínima del contenedor. Muchos problemas de visualización vienen de aquí, no del código en sí. Antes de dar nada por publicado, haz la reserva completa en el móvil, comprueba que no hay errores en la consola del navegador y verifica que el correo de confirmación llega correctamente.</p>

        <h2 id="s3">Qué configurar una vez el widget de reservas ya está en tu web</h2>
        <p>Instalar el widget es solo el primer paso. Si lo publicas sin configurar pagos, bonos y recordatorios, tendrás un formulario con buen aspecto que no funciona como debería. Esto es lo que necesitas tener listo desde el primer día.</p>

        <h3>Pagos y tipos de bono</h3>
        <p>Configura los productos de pago antes de publicar: clase suelta, bono de sesiones con fecha de caducidad y cuota mensual recurrente. En España, los métodos más habituales en este sector son tarjeta a través de Redsys para pagos online y Bizum, que gana terreno cada año; para cuotas periódicas, la domiciliación SEPA sigue siendo la opción más robusta. Comprueba que tu proveedor los soporta todos y que el cobro automático funciona antes de lanzar. La automatización real llega cuando el pago y la reserva van juntos: si permites reservar sin pagar, perderás una parte importante del control sobre tu agenda.</p>

        <h3>Políticas de cancelación y lista de espera</h3>
        <p>Define un plazo de cancelación gratuita, por ejemplo, hasta 12 o 24 horas antes de la clase, y decide qué ocurre si el cliente cancela fuera de plazo: pérdida de la sesión del bono, ninguna acción o algún tipo de penalización. No hay una respuesta única; depende del modelo de cada estudio. Lo que sí es imprescindible es activar la lista de espera automática: si alguien cancela dentro del plazo, la plaza se ofrece a la siguiente cliente sin que tengas que intervenir. Tentare gestiona este proceso de forma completamente automática, incluido el aviso al cliente en lista de espera.</p>

        <h3>Recordatorios automáticos que reducen el absentismo</h3>
        <p>Configura avisos por correo electrónico, notificación de aplicación o WhatsApp 24 horas y 1 hora antes de la clase. Los recordatorios bien configurados son una de las acciones con mayor retorno inmediato: reducen las ausencias sin que tengas que hacer nada. Es una configuración que se completa en cinco minutos y que te ahorra llamadas y mensajes a lo largo de toda la semana.</p>

        <h2 id="s4">Lo que la ley exige si gestionas reservas online en España</h2>
        <p>Gestionar reservas online implica recoger datos personales de tus clientes. Estos son los puntos mínimos que debes tener cubiertos para <a href="https://cardeseo.com/cumplimiento-legal/sector/gimnasios" target="_blank" rel="noopener noreferrer nofollow">cumplir con el RGPD</a> antes de publicar el calendario de reservas online de tu estudio.</p>

        <h3>Avisos de privacidad en el formulario de reserva</h3>
        <p>Al recoger nombre, correo electrónico y teléfono, el formulario debe informar sobre quién trata los datos, con qué finalidad y cuánto tiempo se conservan. Si el sistema recoge información sobre lesiones o patologías para adaptar las clases, esos datos son de categoría especial según el RGPD y requieren una base jurídica reforzada, normalmente consentimiento explícito con casilla desmarcada por defecto. Nunca mezcles el consentimiento de reserva con el de marketing: deben ser dos opciones completamente separadas.</p>

        <h3>El contrato con tu proveedor de software</h3>
        <p>Si el software de reservas almacena datos de tus clientes en la nube, actúa legalmente como encargado del tratamiento. Debes tener firmado un contrato de encargo de tratamiento con ese proveedor. La mayoría de los sistemas SaaS modernos tienen este documento disponible en su panel o lo facilitan a petición, pero la responsabilidad de firmarlo es tuya. Comprueba también que tu proveedor cumple con <Link href="/recursos/facturacion-electronica-verifactu">VERIFACTU</Link> si emite facturas automáticas: desde 2026 es obligatorio para los nuevos sistemas de facturación en España.</p>

        <h2 id="s5">Checklist antes de publicar el sistema de reservas para pilates en tu web</h2>
        <p><Link href="/recursos/checklist-elegir-software-estudio">Usa esta lista</Link> justo antes de comunicar el nuevo sistema a tus clientes. Es la diferencia entre un lanzamiento limpio y una tarde de incidencias.</p>

        <Checklist
          eyebrow="Comprobaciones técnicas"
          items={[
            'El widget de reservas se ve correctamente en móvil y en escritorio, sin barras de desplazamiento horizontal ni desbordamientos.',
            'El flujo de reserva completo funciona en producción, no solo en previsualización.',
            'El correo de confirmación llega nada más reservar y aparece con el nombre de tu estudio como remitente, no el del proveedor.',
            'Los recordatorios automáticos están activados para 24 horas y 1 hora antes de la clase.',
            'Los métodos de pago están configurados y probados con una transacción real.',
            'El calendario de reservas online está completo y actualizado con capacidad, horarios y nombre del instructor.',
          ]}
        />

        <Checklist
          eyebrow="Comprobaciones legales y de configuración"
          items={[
            'El formulario incluye el aviso de privacidad y el enlace a la política de privacidad de tu estudio.',
            'El consentimiento de marketing está separado del proceso de reserva.',
            'Tienes firmado el contrato de encargo de tratamiento con tu proveedor de software.',
            'Las políticas de cancelación son visibles para el cliente antes de confirmar la reserva, no solo en las condiciones generales al final de la página.',
          ]}
        />

        <h2 id="conclusion">La decisión de cómo integrar reservas web para pilates importa más de lo que parece</h2>
        <p>La forma en que integras las reservas online determina cuántos clientes potenciales llegan al final del proceso sin abandonar. La redirección externa es la opción más rápida de implementar, pero la que más conversión pierde. El widget nativo, bien configurado y adaptado a tu marca, es el que mejor cuida la experiencia del cliente y la imagen de tu estudio desde el primer clic hasta la confirmación.</p>
        <p>Integrar un sistema de reservas para pilates en tu web no es solo pegar el código de incrustación: los pagos, las cancelaciones, los recordatorios y el cumplimiento legal son parte del mismo proceso, no añadidos opcionales. Un sistema que funciona a medias genera desconfianza en el momento más crítico.</p>
        <p>Revisa ahora con qué opción trabaja tu estudio. Si hay fricción en el proceso de reserva o el widget que tienes no refleja tu marca, es el mejor momento para cambiarlo. Tentare está diseñado específicamente para estudios de pilates y ofrece este tipo de integración gratis hasta 150 reservas en los últimos 30 días, sin permanencia, con el widget de reservas en tu propia web y con tus colores.</p>

        <section className="art-faq" aria-labelledby="preguntas-frecuentes">
          <h2 id="preguntas-frecuentes">Preguntas frecuentes</h2>
          <ArticleFaq items={FAQ} abiertas />
        </section>
      </ArticleShell>
    </PageShell>
  );
}
