import type { Metadata } from 'next';
import Link from 'next/link';
import {
  AppAlumna,
  CierreSolucion,
  FaqSolucion,
  FilaProducto,
  LogosEstudios,
  PlanesSolucion,
  SolucionShell,
} from '@/components/soluciones/LandingSolucion';
import { AccionesDisciplina, CondicionesDisciplina, EnClaro, FotoDisciplina, MigasDisciplina } from '@/components/soluciones/disciplinas/piezas';
import { SemanaYoga } from '@/components/soluciones/disciplinas/SemanaYoga';
import { paginaDe, urlDe } from '@/lib/seo/paginas';

// LA página de yoga (25-dic-2026: una página principal por disciplina —Pilates, yoga y
// barre—; título y h1, los del fundador). Su texto habla de «clases y talleres», no de
// «eventos»: Tentare no tiene un módulo de eventos (un evento es una publicación de la
// comunidad), y no se promete.
//
// Tentare para estudios de YOGA (rehecha el 7-oct-2026: desde el 6-oct el
// producto se presenta para Pilates y yoga, decisión del fundador). Ya no se
// disculpa de «haber nacido para Pilates»: habla el idioma de un estudio de
// yoga —estilos, mensualidades, bonos, talleres, profesoras— con el mismo motor.
//
// ⚠️ Nada de esto es específico de yoga en el código: es el motor genérico
// (`tipos_clase`, reservas, bonos, cobros). Por eso no se promete nada «solo
// para yoga». En particular: un taller es una clase con su propio precio
// (`sesiones.precio_puntual`), que NO se vende online (se apunta en el estudio,
// lib/reservar/opciones-de-clase.ts), así que aquí no se dice que se venda desde
// la app; y la clase fija semanal va con mensualidad, no con bono.

const PATH = '/soluciones/estudio-de-yoga';
const pagina = paginaDe(PATH)!;

// La franja de logos se lee en servidor (solo con consentimiento), como en la home.
export const revalidate = 3600;

export const metadata: Metadata = {
  title: pagina.titulo,
  description: pagina.descripcion,
  alternates: { canonical: urlDe(PATH) },
  openGraph: {
    siteName: 'Tentare',
    type: 'website',
    locale: 'es_ES',
    title: pagina.titulo,
    description: pagina.descripcion,
    url: urlDe(PATH),
  },
};

const FAQ = [
  {
    q: '¿Tentare sirve para un estudio de yoga?',
    a: 'Sí. Las reservas, los bonos, las mensualidades, la lista de espera, los cobros y la app con tu marca funcionan igual para el yoga que para el Pilates o el barre: cada estilo es un tipo de clase con su nombre, su horario, su aforo y su precio.',
  },
  {
    q: '¿Sirve para un centro que combina yoga, Pilates y barre?',
    a: 'Sí, es de lo más habitual. Cada disciplina es su propio tipo de clase, con su horario, su sala, su aforo y su precio, dentro del mismo estudio y la misma cuenta.',
  },
  {
    q: '¿Puedo tener talleres y clases semanales a la vez?',
    a: 'Sí. Las clases semanales se programan una vez como una serie, y un taller puede ser una clase con su propio precio y su propio aforo, en el mismo calendario. La plaza del taller la apuntas y la cobras tú; de momento no se vende sola desde la app.',
  },
  {
    q: '¿Puede un cliente tener su clase fija de cada semana?',
    a: 'Sí, con una mensualidad que incluya esa clase: su sitio se reserva solo. Si avisa a tiempo de que no puede ir y su mensualidad tiene límite semanal, se le guarda una recuperación. Con un bono se reserva clase a clase.',
  },
  {
    q: '¿Mis clientes tienen una app con la marca de mi centro?',
    a: 'Sí, en todos los planes, también en el gratuito. La instalan desde el navegador del móvil, con tu nombre, tu icono y tus colores; en iPhone pueden usar además la app de Tentare del App Store. No hay una app publicada en las tiendas con el nombre de tu centro.',
  },
  {
    q: '¿Hay funciones pensadas solo para yoga?',
    a: 'No: es la misma plataforma para yoga, Pilates y barre. Lo que cambia es cómo la configuras tú: los nombres de tus clases, tus bonos, tus mensualidades y tus reglas de reserva.',
  },
  {
    q: '¿Puedo traer mis clientes y mis bonos desde otro programa o desde Excel?',
    a: 'Sí. El importador lee archivos CSV o Excel de cualquier programa, te enseña lo que va a traer antes de guardarlo y se puede deshacer con un botón. La migración no se cobra aparte. Las tarjetas guardadas no se pueden pasar de un programa a otro.',
  },
  {
    q: '¿Cuánto cuesta Tentare para un estudio de yoga?',
    a: 'Founding Studio es gratis hasta 150 reservas en los últimos 30 días, con todas las funcionalidades menos varias sedes, también la app con tu marca; si pasas de ahí, 29 €/mes, y con ese plan las oportunidades y el Autopilot de Rendimiento, las sustituciones automáticas y la redacción con IA van aparte. Estudio, 79 €/mes con IVA, los incluye, y Cadena, 249 €/mes, es para varias sedes. Sin permanencia y sin tarjeta para empezar.',
  },
];

export default function EstudioDeYogaPage() {
  return (
    <SolucionShell path={PATH}>
      <header className="yg-hero">
        <div className="yg-hero-in">
          <MigasDisciplina aqui="Centro de yoga" />
          <h1 className="di-h1"><span>El programa de gestión</span>{' '}<span>para tu centro de yoga</span></h1>
          <div className="yg-hero-izq">
            <p className="hx-lead">Organiza tus clases y tus talleres. Gestiona bonos, membresías, reservas y pagos automáticos mientras tus clientes disfrutan de una experiencia con la marca de tu centro desde el móvil.</p>
          </div>
          <figure>
            <FotoDisciplina disciplina="yoga" sizes="(max-width: 1000px) 70vw, 372px" />
          </figure>
          <div className="yg-hero-der">
            <AccionesDisciplina />
            <CondicionesDisciplina />
          </div>
        </div>
      </header>

      <LogosEstudios />

      <section className="yg-respuesta" aria-label="En resumen">
        <h2 className="sol-h2">Gestión de un estudio de yoga: qué programa necesitas</h2>
        <p>
          Uno que te quite el trabajo de mostrador: reservas online con lista de espera, bonos y mensualidades que se
          cobran solos, y un sitio donde ver quién viene. Tentare es una plataforma española de gestión integral para
          centros y estudios boutique de yoga, Pilates y barre que hace todo eso, con una app con la marca de tu centro.
        </p>
      </section>

      <SemanaYoga />

      <section className="yg-venta" aria-labelledby="yg-venta-t">
        <h2 id="yg-venta-t" className="sol-h2">Clase suelta, bono y mensualidad, a la vez</h2>
        <dl>
          <div>
            <dt>Clase suelta</dt>
            <dd>Para quien viene de paso o a probar. Es una tarifa que gasta una sesión, y la puede pagar al reservar.</dd>
          </div>
          <div>
            <dt>Bono de 10 clases</dt>
            <dd>Para quien viene a ratos. Con caducidad, de un estilo o de todos, y se puede ampliar a todos a la vez si cierras en agosto. <Link href="/funcionalidades/bonos-y-membresias">Cómo funcionan los bonos</Link>.</dd>
          </div>
          <div>
            <dt>Mensualidad</dt>
            <dd>Para los de siempre, con o sin límite de clases a la semana. Se cobra cada mes con la tarjeta guardada y, si un cobro falla, <Link href="/funcionalidades/cobros-recurrentes">se vuelve a intentar</Link> antes de avisarte.</dd>
          </div>
          <div>
            <dt>Clase fija</dt>
            <dd>Para quien quiere su sitio de los martes. Va con mensualidad y se reserva sola cada semana.</dd>
          </div>
          <div>
            <dt>Taller</dt>
            <dd>Un sábado con un tema propio: una clase con su precio y su aforo. La plaza la apuntas y la cobras tú.</dd>
          </div>
        </dl>
      </section>

      <section className="yg-app" aria-labelledby="yg-app-t">
        <h2 id="yg-app-t" className="sol-h2">Una app de yoga con el nombre de tu centro</h2>
        <div className="yg-app-in">
          <ul>
            <li><b>Reservan solos</b>Ven el horario, las plazas que quedan y quién da la clase.</li>
            <li><b>Saben qué les queda</b>Las sesiones del bono, hasta cuándo valen y sus recibos.</li>
          </ul>
          <div className="yg-app-movil"><AppAlumna captura="miPlan" escala={0.68} /></div>
          <ul>
            <li><b>Se enteran a tiempo</b>Avisos de sus reservas y de la plaza que se libera en la lista de espera.</li>
            <li><b>Con tu marca, en todos los planes</b>La instalan desde el navegador con tu nombre y tu icono. En iPhone tienen también la app de Tentare. <Link href="/funcionalidades/app-para-alumnas">Cómo es la app</Link>.</li>
          </ul>
        </div>
      </section>

      <FilaProducto
        invertida
        titulo="Saber quién viene y qué necesita"
        pantalla={{ foto: 'productoClientes', alt: 'Listado de clientes de un centro de yoga en el programa de gestión Tentare, con datos de ejemplo: el plan de cada persona, lo que le queda, su última clase y la próxima' }}
        puntos={[
          'Asistencia, bono e historial de cada cliente',
          'Ficha de salud con lesiones y adaptaciones, visible solo para quien debe verla',
          'Una regla, si la enciendes, que pregunta por quien lleva tiempo sin venir',
        ]}
        enlace={{ href: '/funcionalidades/ficha-de-clienta', texto: 'La ficha de cada cliente' }}
      >
        <p>En una clase prenatal, o con alguien que vuelve de una lesión, importa saber lo que necesita cada persona. La ficha lo reúne, y la parte de salud solo la ve quien la tiene que ver.</p>
      </FilaProducto>

      <EnClaro
        titulo="Tentare para centros de yoga, en claro"
        frases={[
          { texto: 'Tentare trata cada estilo de yoga como un tipo de clase, con su horario, su aforo, su precio y sus reglas.', href: '/funcionalidades/calendario-y-salas', enlace: 'Calendario y salas' },
          { texto: 'Tentare permite que un mismo cliente tenga a la vez una mensualidad y un bono.', href: '/funcionalidades/bonos-y-membresias', enlace: 'Bonos y membresías' },
          { texto: 'Tentare programa una clase semanal una sola vez y la repite todas las semanas.', href: '/funcionalidades/clases-recurrentes', enlace: 'Clases recurrentes' },
          { texto: 'Tentare admite talleres dentro del calendario, cada uno con su propio precio y su propio aforo.', href: '/ayuda/reservas/crear-una-clase', enlace: 'Crear una clase o un taller' },
          { texto: 'Tentare no cobra comisión por reserva ni por venta: el dinero va a la cuenta de Stripe del centro.', href: '/funcionalidades/cobros-recurrentes', enlace: 'Cómo se cobra' },
          { texto: 'Tentare es gratis hasta 150 reservas en los últimos 30 días; a partir de ahí, 29 €/mes con IVA y sin permanencia.', href: '/precios', enlace: 'Precios' },
        ]}
      />

      <PlanesSolucion titulo="Lo que cuesta Tentare para un estudio de yoga" />

      <FaqSolucion titulo="Preguntas sobre Tentare para estudios de yoga" items={FAQ} />

      <CierreSolucion
        path={PATH}
        titulo="Pruébalo con tu estudio de yoga."
        texto="Monta tu horario, tus bonos y tu app en tu primera sesión. Empieza gratis, sin tarjeta y sin permanencia."
      />
    </SolucionShell>
  );
}
