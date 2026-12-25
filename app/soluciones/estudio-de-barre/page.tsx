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
  TablaSolucion,
} from '@/components/soluciones/LandingSolucion';
import { AccionesDisciplina, CondicionesDisciplina, EnClaro, FotoDisciplina, MigasDisciplina } from '@/components/soluciones/disciplinas/piezas';
import { PlazasBarra } from '@/components/soluciones/disciplinas/PlazasBarra';
import { paginaDe, urlDe } from '@/lib/seo/paginas';

// LA página de barre (25-dic-2026, decisión del fundador: una página principal por
// disciplina —Pilates, yoga y barre—). Hasta entonces barre solo era un apartado de
// /soluciones, que sigue ahí y enlaza esta.
//
// Lo propio de una clase de barre, y de lo que habla la página: el tope es la barra
// (cuántas personas caben de verdad), los niveles y convivir con Mat y yoga.
//
// ⚠️ Nada de esto es específico de barre en el código: es el motor genérico
// (`tipos_clase`, reservas, bonos, cobros), y la página lo dice. El aforo es el de la
// sala, y cada tipo de clase o cada serie puede llevar el suyo
// (`tipos_clase.aforo_por_defecto`). La clase fija semanal va con cuota, no con bono.

const PATH = '/soluciones/estudio-de-barre';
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
    q: '¿Qué programa puedo usar para gestionar un estudio de barre?',
    a: 'Tentare: una plataforma española de gestión integral para centros y estudios boutique de Pilates, yoga y barre. Lleva las reservas online con el aforo de cada clase, la lista de espera, las membresías y los bonos, los cobros, las facturas y el equipo, y da a tus clientes una app con tu marca.',
  },
  {
    q: '¿Hay una versión específica de Tentare para barre?',
    a: 'No. Es el mismo motor de reservas que usan los estudios de Pilates y de yoga: barre es un tipo de clase con su nombre, su sala, su aforo, su precio y sus reglas. No hay funciones exclusivas de barre.',
  },
  {
    q: '¿Cómo limito las plazas a las que caben en la barra?',
    a: 'Pones el aforo en la sala o en el propio tipo de clase, y la reserva lo respeta: cuando se ocupa la última plaza, la siguiente persona pasa a la lista de espera si la tienes activada. Si una clase concreta admite menos gente, le cambias el aforo solo a esa.',
  },
  {
    q: '¿Puedo dar barre, Pilates y yoga en el mismo centro?',
    a: 'Sí. Las tres conviven en el mismo calendario y en la misma cuenta. Una cuota puede servir para todas las clases o solo para barre, y un cliente puede tener a la vez una cuota y un bono de otra disciplina.',
  },
  {
    q: '¿Puedo ofrecer una clase de prueba a quien no me conoce?',
    a: 'Sí. Marcas un plan como clase de prueba, gratis o de pago, y solo puede usarlo una vez quien llega por primera vez, con una clase concreta. Se puede reservar desde el widget de tu web.',
  },
  {
    q: '¿Mis clientes tienen una app con la marca de mi estudio?',
    a: 'Sí, en todos los planes, también en el gratuito. La instalan desde el navegador del móvil, con tu nombre, tu icono y tus colores; en iPhone pueden usar además la app de Tentare del App Store. No hay una app publicada en las tiendas con el nombre de tu estudio.',
  },
  {
    q: '¿Puedo traer mis datos desde otro programa o desde Excel?',
    a: 'Sí. El importador lee archivos CSV o Excel, te enseña lo que va a traer antes de guardarlo y se puede deshacer con un botón. La migración no se cobra aparte. Las tarjetas guardadas no se pueden pasar de un programa a otro.',
  },
  {
    q: '¿Cuánto cuesta Tentare para un estudio de barre?',
    a: 'Founding Studio es gratis hasta 150 reservas en los últimos 30 días, con todas las funcionalidades menos varias sedes, también la app con tu marca; si pasas de ahí, 29 €/mes, y con ese plan las oportunidades y el Autopilot de Rendimiento, las sustituciones automáticas y la redacción con IA van aparte. Estudio, 79 €/mes con IVA, los incluye, y Cadena, 249 €/mes, es para varias sedes. Sin permanencia y sin tarjeta para empezar.',
  },
];

export default function EstudioDeBarrePage() {
  return (
    <SolucionShell path={PATH}>
      <header className="br-hero">
        <div className="br-hero-in">
          <div className="br-hero-texto">
            <MigasDisciplina aqui="Estudio de barre" />
            <h1 className="di-h1">El programa de gestión para tu estudio de barre</h1>
            <p className="hx-lead">Controla la capacidad de cada clase, las listas de espera, las membresías y las reservas online. Gestiona tu equipo y ofrece una experiencia de marca desde la primera reserva.</p>
            <AccionesDisciplina />
            <CondicionesDisciplina />
          </div>
          <figure>
            <FotoDisciplina disciplina="barre" sizes="(max-width: 1000px) 94vw, 574px" />
          </figure>
        </div>
        <PlazasBarra />
      </header>

      <section className="br-respuesta" aria-label="En resumen">
        <h2>Gestión de un estudio de barre: qué programa necesitas</h2>
        <p>
          Uno que cierre la reserva cuando la barra está completa, lleve la lista de espera y cobre las membresías solo.
          Tentare es una plataforma española de gestión integral para centros y estudios boutique de Pilates, yoga y
          barre que hace todo eso, con una app con tu marca.
        </p>
      </section>

      <section className="br-linea" aria-labelledby="br-linea-t">
        <h2 id="br-linea-t" className="sol-h2">Una clase de barre, de la reserva al cobro</h2>
        <ol>
          <li>
            <span className="br-cuando">El domingo</span>
            <h3>Se abre la reserva</h3>
            <p>Con la antelación que pongas tú. Tus clientes reservan desde la app o desde tu web.</p>
          </li>
          <li>
            <span className="br-cuando">El martes</span>
            <h3>La barra se llena</h3>
            <p>Con la plaza doce, la reserva se cierra. Quien llega después entra en la <Link href="/funcionalidades/lista-de-espera">lista de espera</Link>.</p>
          </li>
          <li>
            <span className="br-cuando">Tres horas antes</span>
            <h3>Alguien cancela tarde</h3>
            <p>Se aplican <Link href="/funcionalidades/cancelaciones-y-politicas">tus reglas de cancelación</Link>, sin que tengas que recordárselas a nadie.</p>
          </li>
          <li>
            <span className="br-cuando">Un minuto después</span>
            <h3>La plaza vuelve a estar ocupada</h3>
            <p>Se ofrece sola a la primera persona de la lista, al instante o con un plazo para aceptarla.</p>
          </li>
          <li>
            <span className="br-cuando">El día 1</span>
            <h3>Se cobran las membresías</h3>
            <p>Con la tarjeta guardada y en tu cuenta de Stripe. Si un cobro falla, <Link href="/funcionalidades/cobros-recurrentes">se reintenta</Link>.</p>
          </li>
        </ol>
      </section>

      <LogosEstudios />

      <section className="br-aforo" aria-labelledby="br-aforo-t">
        <div className="br-aforo-in">
          <h2 id="br-aforo-t" className="sol-h2">Cada clase, con el aforo que admite de verdad</h2>
          <ol>
            <li><b>12</b><h3>Barre</h3><p>Las personas que caben en la barra con sitio para estirar la pierna.</p></li>
            <li><b>16</b><h3>Mat o yoga</h3><p>Las esterillas que entran en la misma sala por la tarde.</p></li>
            <li><b>8</b><h3>Barre iniciación</h3><p>Menos gente, para corregir a cada persona. El mismo sitio, otro tope.</p></li>
          </ol>
          <p className="br-aforo-pie">Son números de ejemplo: el aforo lo pones en la sala, en el tipo de clase o en una clase concreta, y la reserva lo respeta. <Link href="/funcionalidades/calendario-y-salas">Cómo funcionan el calendario y las salas</Link>.</p>
        </div>
      </section>

      <FilaProducto
        invertida
        titulo="Membresías, bonos y clases sueltas, con tus reglas"
        pantalla={{ foto: 'productoPlanes', alt: 'Membresías de un estudio de barre en el programa de gestión Tentare, con datos de ejemplo: cada cuota, bono y clase suelta con sus sesiones, su precio y cuántos clientes la tienen' }}
        puntos={[
          'Membresías con o sin límite de clases a la semana',
          'Bonos con caducidad, solo para barre o para todas tus clases',
          'Una clase de prueba por persona, gratis o al precio que quieras',
        ]}
        enlace={{ href: '/funcionalidades/bonos-y-membresias', texto: 'Bonos y membresías' }}
      >
        <p>Decides qué clases incluye cada tarifa y Tentare lo comprueba en cada reserva. Las membresías se <Link href="/funcionalidades/cobros-recurrentes">cobran solas con la tarjeta guardada</Link>, directamente a tu cuenta de Stripe, y si un cobro falla se vuelve a intentar.</p>
      </FilaProducto>

      <TablaSolucion
        titulo="Barre junto a Pilates y yoga, sin duplicar nada"
        intro={<p>Muchos estudios no dan solo barre. En Tentare cada disciplina es un tipo de clase con sus propias reglas; lo que no cambias, lo hereda del estudio. Un ejemplo:</p>}
        cabeceras={['Regla', 'Barre (ejemplo)', 'Mat o yoga (ejemplo)']}
        filas={[
          ['Aforo', '12 plazas, las de la barra', '16 plazas, las de la sala'],
          ['Cancelar sin perder la sesión', 'Hasta 12 h antes', 'Hasta 4 h antes'],
          ['Lista de espera', 'Con 30 minutos para aceptar', 'Plaza al instante'],
          ['Qué hace falta para reservar', 'Una membresía o un bono que incluya barre', 'Cualquier membresía o bono del estudio'],
          ['Clase fija de cada semana', 'Con membresía', 'Con membresía'],
        ]}
      />

      <FilaProducto
        titulo="Tu marca, desde la primera reserva"
        pieza={{ descripcion: 'La pantalla de reservar de la app de un estudio, en un iPhone, con datos de ejemplo: las clases del día con su hora, su instructor y las plazas que quedan.', contenido: <AppAlumna captura="reservar" /> }}
        puntos={[
          'Tu logo, tus colores y tus tipografías, en todos los planes',
          'Avisos de sus clases y de la lista de espera',
          'Reservas también desde tu web, con el widget de Tentare',
        ]}
        enlace={{ href: '/funcionalidades/app-para-alumnas', texto: 'Cómo es la app de tus clientes' }}
      >
        <p>Tus clientes ven la app de tu estudio: el horario, las plazas que quedan y su membresía. La instalan desde el navegador con tu nombre y tu icono, y en iPhone tienen además la app de Tentare en el App Store.</p>
      </FilaProducto>

      <FilaProducto
        invertida
        titulo="Un equipo pequeño, bien organizado"
        pantalla={{ foto: 'productoEquipo', alt: 'Equipo de un estudio de barre en el programa de gestión Tentare, con datos de ejemplo: cuántas clases da cada instructor esta semana, el coste del mes y quién está en clase' }}
        puntos={[
          'Las clases y las horas de cada instructor, contadas',
          'Cada persona ve solo lo que le toca de tu panel',
          'Si alguien no puede dar su clase, Tentare propone quién la cubre',
        ]}
        enlace={{ href: '/funcionalidades/gestion-de-instructoras', texto: 'Gestión de instructores' }}
      >
        <p>En un estudio de barre el equipo suele repartirse entre varias disciplinas. Aquí ves quién da qué esta semana, cuánto cuesta y dónde te falta alguien, sin una hoja de cálculo al lado.</p>
      </FilaProducto>

      <EnClaro
        titulo="Tentare para estudios de barre, en claro"
        frases={[
          { texto: 'Tentare cierra la reserva de una clase de barre cuando se ocupa la última plaza y abre la lista de espera.', href: '/funcionalidades/lista-de-espera', enlace: 'Lista de espera' },
          { texto: 'Tentare permite un aforo distinto por sala, por tipo de clase y por clase concreta.', href: '/funcionalidades/calendario-y-salas', enlace: 'Calendario y salas' },
          { texto: 'Tentare limita una membresía a las clases por semana que incluye.', href: '/funcionalidades/bonos-y-membresias', enlace: 'Bonos y membresías' },
          { texto: 'Tentare reúne barre, Pilates y yoga en un mismo calendario y una misma cuenta.', href: '/soluciones', enlace: 'Todas las soluciones' },
          { texto: 'Tentare admite clase de prueba, gratis o de pago, una sola vez por persona.', href: '/funcionalidades/clase-de-prueba', enlace: 'Clase de prueba' },
          { texto: 'Tentare es gratis hasta 150 reservas en los últimos 30 días; a partir de ahí, 29 €/mes con IVA y sin permanencia.', href: '/precios', enlace: 'Precios' },
        ]}
      />

      <PlanesSolucion titulo="Lo que cuesta Tentare para un estudio de barre" />

      <FaqSolucion titulo="Preguntas sobre Tentare para estudios de barre" items={FAQ} />

      <CierreSolucion
        path={PATH}
        titulo="Monta tu horario de barre hoy."
        texto="Tus clases, tus membresías y tu página de reservas, listas en tu primera sesión. Empieza gratis, sin tarjeta y sin permanencia."
      />
    </SolucionShell>
  );
}
