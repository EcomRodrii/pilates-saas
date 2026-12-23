import type { Metadata } from 'next';
import Link from 'next/link';
import {
  CierreSolucion,
  FaqSolucion,
  FilaProducto,
  HeroSolucion,
  PlanesSolucion,
  ResumenSolucion,
  Situaciones,
  SolucionShell,
  TablaSolucion,
} from '@/components/soluciones/LandingSolucion';
import { paginaDe, urlDe } from '@/lib/seo/paginas';
import { AgendaDia, PanelCobros, PanelInformes } from '@/components/web/home/piezas';

// Página de la búsqueda «programa de gestión para un estudio de pilates en
// España» (11-oct-2026, auditoría SEO): la que no tenía ninguna página propia.
// La home responde a «software para estudios de Pilates»; esta, a quien busca el
// PROGRAMA que lleva el negocio entero y quiere saber qué debe incluir.
//
// ⚠️ Cada afirmación sale de lo que ya dice el producto y sus páginas:
// /funcionalidades/*, /precios y public/llms.txt. En particular, de la
// facturación solo se promete la numeración legal: sin Veri*Factu la factura
// sale sin huella ni QR, y Veri*Factu no está activo en ningún estudio (21-oct-2026).
// Sin cifras de clientes ni testimonios: no los hay.

const PATH = '/soluciones/programa-de-gestion-para-estudio-de-pilates';
const pagina = paginaDe(PATH)!;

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
    q: '¿Puedo combinar plazas fijas y reservas libres en una clase de Pilates Reformer?',
    a: 'Sí. Por ejemplo, si tienes seis reformers y dos clientes con plaza fija en la clase del martes, quedan cuatro plazas para reservas libres antes de que se apunte nadie más. Cada cliente con plaza fija necesita una cuota que incluya esa clase.',
  },
  {
    q: '¿Las 150 reservas gratuitas se cuentan por mes natural?',
    a: 'No. Tentare cuenta las reservas de los últimos 30 días. El contador no vuelve a cero el día 1. Puedes consultar los planes y sus condiciones en la página de precios.',
  },
  {
    q: '¿Qué es un programa de gestión para un estudio de Pilates?',
    a: 'Es el software con el que se lleva el estudio entero: el calendario de clases y salas, las reservas de los clientes, los bonos y las cuotas, los cobros, las facturas y el equipo de instructores. La diferencia con una agenda de citas es que entiende el aforo por sala o por reformer, las listas de espera y los bonos de sesiones.',
  },
  {
    q: '¿Cuánto cuesta un programa de gestión para un estudio de Pilates en España?',
    a: 'En Tentare, Founding Studio es gratis hasta 150 reservas en los últimos 30 días, con todas las funcionalidades menos varias sedes, también la app con tu marca; si pasas de ahí, 29 €/mes, y con ese plan las oportunidades y el Autopilot de Rendimiento, las sustituciones automáticas y la redacción con IA van aparte. Estudio, 79 €/mes con IVA, los incluye, y Cadena, 249 €/mes, es para varias sedes. Sin permanencia y sin tarjeta para empezar.',
  },
  {
    q: '¿Sirve para cobrar y facturar en España?',
    a: 'Sí. Cobra con tarjeta a través de tu cuenta de Stripe, sin comisión de Tentare, y reintenta solo los cobros con tarjeta que fallan; si cobras por domiciliación, te prepara la remesa SEPA para que la presentes en tu banco. Las facturas salen con numeración legal correlativa. Veri*Factu (la huella, el QR y el envío a la AEAT) todavía no está activo en ningún estudio: en la página de facturación está el detalle.',
  },
  {
    q: '¿Mis clientes tienen que descargarse una app?',
    a: 'No hace falta. Reservan desde el navegador del móvil con el enlace de tu estudio, y si quieren la añaden a su pantalla de inicio y se comporta como una app, con tu nombre, tu icono y tus colores.',
  },
  {
    q: '¿Puedo pasar mis datos desde otro programa?',
    a: 'Sí. El importador lee archivos CSV o Excel de cualquier programa; te enseña lo que va a traer antes de guardarlo y puedes deshacerlo con un botón. La migración no se cobra aparte.',
  },
  {
    q: '¿Sirve también para un estudio de yoga o uno que combine las dos cosas?',
    a: 'Sí. Cada disciplina es su propio tipo de clase, con su horario, su sala, su aforo, su precio y sus reglas de reserva, dentro del mismo estudio.',
  },
];

export default function ProgramaDeGestionPage() {
  return (
    <SolucionShell path={PATH}>
      <HeroSolucion
        miga="Programa de gestión"
        busqueda="Programa de gestión para un estudio de Pilates en España"
        titular={<>Gestiona las plazas de Reformer, los bonos y las cuotas.</>}
        entrada={<>Define cuántas personas caben en cada sala, quién tiene plaza fija y qué clases incluye cada cuota. Desde el mismo panel puedes revisar cobros, emitir facturas y organizar sustituciones.</>}
        foto={{
          src: '/landing/fotos/sala-pilates-espejos-arco-anoche-movil-1170.webp',
          srcAvif: '/landing/fotos/sala-pilates-espejos-arco-anoche-movil-1170.avif',
          alt: 'Sala de un estudio de Pilates con espejos y un arco iluminado por la noche',
          ancho: 1170,
          alto: 1463,
        }}
        avisos={[
          { etiqueta: 'Reserva · Sala 1', estado: 'Confirmada', texto: 'Lucía reservó el jueves a las 10:00' },
          { etiqueta: 'Cuota mensual', estado: 'Cobrada', texto: 'Carmen · tarjeta guardada' },
        ]}
        pieFoto="Sala de un estudio de Pilates con dos avisos de ejemplo de Tentare: una reserva confirmada en la sala 1 y una cuota mensual cobrada con tarjeta guardada."
      />

      <ResumenSolucion
        pregunta="¿Qué debe hacer un programa de gestión para un estudio de Pilates en España?"
        datos={[
          { cifra: 'Gratis', texto: 'Tentare Founding Studio, hasta 150 reservas en los últimos 30 días' },
          { cifra: 'UE', texto: 'Base de datos en la Unión Europea, con soporte en español' },
        ]}
      >
        Imagina que tienes seis reformers y una sala de suelo para doce personas. En Tentare defines el aforo de
        cada sala en el <Link href="/funcionalidades/calendario-y-salas">calendario</Link> y eliges qué clases admite
        cada <Link href="/funcionalidades/bonos-y-membresias">bono o cuota</Link>. Si se ocupan los seis reformers y
        alguien cancela, la <Link href="/funcionalidades/lista-de-espera">lista de espera</Link> permite ofrecer
        esa plaza a la siguiente persona. El aforo de suelo sigue siendo de doce.
      </ResumenSolucion>

      <Situaciones
        titulo="Cómo gestionas las reservas, las sustituciones y el cobro mensual"
        items={[
          { hora: 'Lunes · 7:30', titulo: 'Los clientes reservan desde el móvil', texto: 'Al reservar desde el enlace del estudio, cada cliente ve las plazas disponibles. Cuando se completa el aforo, puede apuntarse a la lista de espera.' },
          { hora: 'Miércoles · 9:00', titulo: 'Un instructor no puede venir', texto: 'Tentare busca quién puede cubrirla según su disponibilidad, la contacta con tu visto bueno y avisa a los clientes del cambio.' },
          { hora: 'Día 1 · 8:00', titulo: 'Se cobra la cuota del mes', texto: 'Se cobra con la tarjeta guardada, y si un cobro falla se reintenta solo en vez de dejarte una lista de impagos. Si cobras por domiciliación, tienes lista la remesa SEPA para tu banco.' },
        ]}
      />

      <FilaProducto
        eyebrow="Calendario y reservas"
        titulo="El calendario, las salas y las reservas en un mismo sitio"
        pieza={{ descripcion: 'Ejemplo del día en el calendario de Tentare: tres clases con su ocupación y una llena con dos clientes en lista de espera.', contenido: <AgendaDia /> }}
        puntos={[
          'Series de clases recurrentes y varias salas, cada una con su aforo',
          'Reservas y cancelaciones desde el móvil, con las reglas que pongas por tipo de clase',
          'Lista de espera que ofrece sola la plaza que se libera',
        ]}
        enlace={{ href: '/funcionalidades/reservas-online', texto: 'Reservas y pagos online' }}
      >
        <p>Es lo primero que se nota: dejas de contestar mensajes para reservar y cancelar. Las <Link href="/funcionalidades/plazas-fijas">plazas fijas</Link> reservan solas cada semana el sitio de tus clientes de siempre.</p>
      </FilaProducto>

      <FilaProducto
        invertida
        eyebrow="Bonos, cuotas y cobros"
        titulo="Cobros que no dependen de que alguien se acuerde"
        pieza={{ descripcion: 'Ejemplo del resumen de cobros de Tentare: quién ha pagado, quién se reintenta solo y las próximas cuotas.', contenido: <PanelCobros completo /> }}
        puntos={[
          'Bonos de sesiones con caducidad y cuotas mensuales con renovación automática',
          'Cobro con tarjeta, directo a tu cuenta de Stripe, y remesa SEPA para tu banco',
          'Tentare no añade comisión sobre lo que cobras',
        ]}
        enlace={{ href: '/funcionalidades/cobros-recurrentes', texto: 'Cobros automáticos y SEPA' }}
      >
        <p>Los <Link href="/funcionalidades/bonos-y-membresias">bonos y las cuotas</Link> pueden ser de un tipo de clase concreto, así que el reformer y el mat tienen cada uno su precio. Las facturas se emiten automáticamente, con <Link href="/funcionalidades/facturacion">numeración legal correlativa</Link>.</p>
      </FilaProducto>

      <FilaProducto
        eyebrow="Equipo e informes"
        titulo="Instructores, sustituciones y números del estudio"
        pieza={{ descripcion: 'Ejemplo de los informes de Tentare: lo que deja cada clase y la ocupación por tipo.', contenido: <PanelInformes completo /> }}
        puntos={[
          'Disponibilidad, vacaciones y tarifa por hora de cada instructor',
          'Ocupación por tipo de clase y retención de tus clientes',
          'Sustituciones con tu visto bueno, o solas en el plan gratis, Estudio y Cadena',
        ]}
        enlace={{ href: '/funcionalidades/gestion-de-instructoras', texto: 'Gestión de instructores' }}
      >
        <p>El informe te dice qué clases te dan dinero y cuáles no, con el coste real del instructor que las da. Así decides qué franjas merece la pena mantener.</p>
      </FilaProducto>

      <TablaSolucion
        titulo="Qué mirar al elegir un programa para tu estudio"
        intro={<p>Diez minutos con esta lista evitan el error más caro: contratar algo pensado para otro tipo de negocio. Hay una versión más larga en la <Link href="/recursos/checklist-elegir-software-estudio">checklist para elegir software</Link>.</p>}
        cabeceras={['Qué comprobar', 'Por qué importa', 'En Tentare']}
        filas={[
          ['Aforo por sala o por reformer', 'Un estudio vende plazas, no citas sueltas', 'Aforo propio por sala y plazas por reformer'],
          ['Bonos, cuotas y lista de espera', 'Es como se vende y se llena una clase', 'Los tres, con reglas por tipo de clase'],
          ['Cobro con tarjeta y SEPA', 'La mayoría de cuotas se cobran así en España', 'Tarjeta con Stripe y remesa SEPA para tu banco, sin comisión de Tentare'],
          ['Facturas con numeración legal', 'Se exige a quien emite facturas', 'Numeración legal correlativa; Veri*Factu, todavía no activo'],
          ['Sustitución de instructores', 'Una baja no debería cancelar la clase', 'Propone candidatas, contacta y avisa'],
          ['Precio público y permanencia', 'Para comparar sin pedir demo', 'Gratis hasta 150 reservas en los últimos 30 días; si pasas de ahí, 29 €/mes con IVA. Sin permanencia'],
          ['Importar tus datos', 'Cambiar de programa no debe costar el histórico', 'Importador con acta y botón de deshacer'],
        ]}
      />

      <TablaSolucion
        titulo="¿Cuándo pasarías del plan gratuito al de pago?"
        intro={<p>Suma las reservas de todas tus clases en los últimos 30 días. Estos ejemplos suponen seis reservas por clase. Consulta los <Link href="/precios">precios y condiciones</Link>.</p>}
        cabeceras={['Clases en 30 días', 'Reservas totales', 'Founding Studio']}
        filas={[
          ['24 clases', '144 reservas', 'Gratis'],
          ['25 clases', '150 reservas', 'Gratis'],
          ['26 clases', '156 reservas', '29 €/mes con IVA'],
        ]}
      />

      <PlanesSolucion titulo="Lo que cuesta el programa" />

      <FaqSolucion titulo="Preguntas sobre el programa de gestión" items={FAQ} />

      <CierreSolucion
        titulo="Tu estudio, funcionando solo."
        texto="Monta tu horario y tu página de reservas en tu primera sesión. Empieza gratis, sin tarjeta y sin permanencia."
      />
    </SolucionShell>
  );
}
