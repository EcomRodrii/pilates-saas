import type { Metadata } from 'next';
import Link from 'next/link';
import {
  AppAlumna,
  CierreSolucion,
  FaqSolucion,
  FilaProducto,
  LogosEstudios,
  PlanesSolucion,
  ResumenSolucion,
  SolucionShell,
  TablaSolucion,
} from '@/components/soluciones/LandingSolucion';
import { Foto } from '@/components/home-nueva/foto';
import { AccionesDisciplina, CondicionesDisciplina, EnClaro, FotoDisciplina, MigasDisciplina } from '@/components/soluciones/disciplinas/piezas';
import { SalaReformer } from '@/components/soluciones/disciplinas/SalaReformer';
import { paginaDe, urlDe } from '@/lib/seo/paginas';

// LA página de Pilates (25-dic-2026: una página principal por disciplina —Pilates,
// yoga y barre—, decisión del fundador). Responde a «programa / software para un
// centro de Pilates»; nació el 11-oct-2026 para «programa de gestión para un estudio
// de Pilates en España» y conserva su URL.
//
// Reparto con las demás, para que no compitan entre sí:
//  · la home es la marca y la categoría entera (Pilates, yoga y barre);
//  · /soluciones/estudio-de-pilates-reformer entra al detalle de las máquinas
//    (puestos, reglas por disciplina, plazas vacías) y esta la enlaza;
//  · esta cuenta el centro completo: del horario al cobro y la app.
//
// ⚠️ Cada afirmación sale de lo que ya dice el producto y sus páginas:
// /funcionalidades/*, /ayuda, /precios y public/llms.txt. En particular: la plaza fija
// va con cuota (no con bono); elegir máquina exige tener los puestos definidos; y de la
// facturación solo se promete la numeración legal: sin Veri*Factu la factura sale sin
// huella ni QR, y Veri*Factu no está activo en ningún estudio (21-oct-2026).
// Sin cifras de clientes ni testimonios: no los hay.

const PATH = '/soluciones/programa-de-gestion-para-estudio-de-pilates';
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
    q: '¿Qué es un programa de gestión para un centro de Pilates?',
    a: 'Es el software con el que se lleva el centro entero: el calendario de clases y salas, las reservas, las plazas fijas, los bonos y las mensualidades, los cobros, las facturas y el equipo de instructores. La diferencia con una agenda de citas es que entiende el aforo por sala o por reformer, las listas de espera y las recuperaciones.',
  },
  {
    q: '¿Qué software permite gestionar plazas fijas y recuperaciones?',
    a: 'Tentare lo hace. El cliente con una cuota tiene su clase de cada semana reservada sin pedirla. Si avisa a tiempo de que no puede ir y su cuota tiene límite semanal, se le guarda una recuperación con la caducidad que tú decidas. Con un bono no hay recuperación: se le devuelve la sesión.',
  },
  {
    q: '¿Cómo puede un cliente reservar un reformer concreto?',
    a: 'Defines los puestos de la sala y, al reservar desde la app, el cliente ve cuáles quedan libres y elige el suyo. Si prefieres no bajar a ese detalle, la clase se reserva por aforo y listo.',
  },
  {
    q: '¿Puedo combinar plazas fijas y reservas libres en una clase de Pilates Reformer?',
    a: 'Sí. Por ejemplo, si tienes seis reformers y dos clientes con plaza fija en la clase del martes, quedan cuatro plazas para reservas libres antes de que se apunte nadie más. Cada cliente con plaza fija necesita una cuota que incluya esa clase.',
  },
  {
    q: '¿Mis clientes tienen una app con la marca de mi centro?',
    a: 'Sí, en todos los planes, también en el gratuito. La instalan desde el navegador del móvil, con tu nombre, tu icono y tus colores; en iPhone pueden usar además la app de Tentare del App Store, que dentro enseña tu centro. Lo que no hay es una app publicada en las tiendas con tu nombre. Quien no quiera instalar nada reserva desde el enlace de tu centro.',
  },
  {
    q: '¿Sirve para cobrar y facturar en España?',
    a: 'Sí. Cobra con tarjeta a través de tu cuenta de Stripe, sin comisión de Tentare, y reintenta solo los cobros con tarjeta que fallan; si cobras por domiciliación, te prepara la remesa SEPA para que la presentes en tu banco. Las facturas salen con numeración legal correlativa. Veri*Factu (la huella, el QR y el envío a la AEAT) todavía no está activo en ningún estudio: en la página de facturación está el detalle.',
  },
  {
    q: '¿Cuánto cuesta un programa de gestión para un centro de Pilates en España?',
    a: 'En Tentare, Founding Studio es gratis hasta 150 reservas en los últimos 30 días, con todas las funcionalidades menos varias sedes, también la app con tu marca; si pasas de ahí, 29 €/mes, y con ese plan las oportunidades y el Autopilot de Rendimiento, las sustituciones automáticas y la redacción con IA van aparte. Estudio, 79 €/mes con IVA, los incluye, y Cadena, 249 €/mes, es para varias sedes. Sin permanencia y sin tarjeta para empezar.',
  },
  {
    q: '¿Las 150 reservas gratuitas se cuentan por mes natural?',
    a: 'No. Tentare cuenta las reservas de los últimos 30 días. El contador no vuelve a cero el día 1. Puedes consultar los planes y sus condiciones en la página de precios.',
  },
  {
    q: '¿Puedo pasar mis datos desde otro programa?',
    a: 'Sí. El importador lee archivos CSV o Excel de cualquier programa: clientes, bonos, clases y reservas. Te enseña lo que va a traer antes de guardarlo y puedes deshacerlo con un botón. La migración no se cobra aparte. Las tarjetas guardadas no se pueden pasar: cada cliente introduce la suya una vez.',
  },
  {
    q: '¿Sirve para un centro que da Pilates, yoga y barre a la vez?',
    a: 'Sí. Cada disciplina es su propio tipo de clase, con su horario, su sala, su aforo, su precio y sus reglas de reserva, dentro del mismo estudio y la misma cuenta.',
  },
];

export default function ProgramaParaCentrosDePilatesPage() {
  return (
    <SolucionShell path={PATH}>
      <header className="pl-hero">
        <div className="pl-hero-in">
          <div className="pl-hero-texto">
            <MigasDisciplina aqui="Centro de Pilates" />
            <h1 className="di-h1">El programa de gestión para tu centro de Pilates</h1>
            <p className="hx-lead">Gestiona las reservas de cada reformer, las plazas fijas, las recuperaciones, las mensualidades y los cobros desde una sola plataforma. Y ofrece a tus clientes una app con la identidad de tu centro.</p>
            <AccionesDisciplina />
            <CondicionesDisciplina />
          </div>
        </div>
        <figure className="pl-hero-foto">
          <FotoDisciplina disciplina="pilates" sizes="(max-width: 1000px) 86vw, 640px" />
          <figcaption>
            <span className="pl-nota pl-nota--maquina"><b>Reformer 4</b>Plaza fija de Lucía, martes a las 19:00</span>
            <span className="pl-nota pl-nota--recupera"><b>¿Hoy no puede venir?</b>Avisa a tiempo y se le guarda la recuperación</span>
          </figcaption>
        </figure>
      </header>

      <ResumenSolucion pregunta="Gestión de un estudio de Pilates: qué programa necesitas">
        Uno que lleve el centro entero y no solo la agenda: reservas por clase o por reformer, plazas fijas con sus
        recuperaciones, lista de espera, bonos y mensualidades, cobros, facturas y equipo. Tentare es una plataforma
        española de gestión integral para centros y estudios boutique de Pilates, yoga y barre, y reúne todo eso en un
        panel, con una app con tu marca para tus clientes.
      </ResumenSolucion>

      <LogosEstudios />

      <SalaReformer />

      <section className="sol-zona pl-calendario" aria-labelledby="pl-calendario-t">
        <div className="pl-calendario-cab">
          <h2 id="pl-calendario-t" className="sol-h2">Plazas fijas y recuperaciones, sin una libreta aparte</h2>
          <div className="sol-prosa">
            <p>Quien viene todos los martes a las 19:00 tiene su sitio reservado cada semana con su cuota. La plaza la das tú desde el calendario, o el cliente la pide en su app y tú la apruebas. En vacaciones se pausa con fechas y vuelve sola.</p>
            <p>Las <Link href="/ayuda/bonos/recuperaciones">recuperaciones</Link> viven en la ficha de cada cliente, no en tu memoria: se ve cuántas tiene y hasta cuándo. <Link href="/funcionalidades/plazas-fijas">Cómo funcionan las plazas fijas</Link>.</p>
          </div>
        </div>
        <div className="pl-calendario-foto">
          <Foto nombre="productoCalendario" alt="Calendario semanal del programa de gestión Tentare para un centro de Pilates, con datos de ejemplo: las clases de cada día con su instructor y sus plazas" sizes="(max-width: 1240px) 94vw, 1200px" />
        </div>
      </section>

      <section className="sol-zona pl-dos" aria-labelledby="pl-dos-t">
        <h2 id="pl-dos-t" className="sol-h2">Reformer y suelo en el mismo centro, cada uno con sus reglas</h2>
        <div className="pl-dos-in">
          <div>
            <h3>Pilates Reformer</h3>
            <ul>
              <li><b>Una máquina, una plaza.</b> Con los puestos definidos, el cliente elige la suya al reservar.</li>
              <li><b>Si una se avería,</b> baja la capacidad de todas las clases afectadas.</li>
              <li><b>Su propia tarifa:</b> un bono o una cuota que solo valga para reformer.</li>
            </ul>
            <Link href="/soluciones/estudio-de-pilates-reformer" className="sol-enlace">Tentare para estudios de Pilates reformer</Link>
          </div>
          <div>
            <h3>Pilates Mat o suelo</h3>
            <ul>
              <li><b>El aforo es el de la sala,</b> sin asignar sitio: doce esterillas, doce reservas.</li>
              <li><b>Otros plazos,</b> si quieres: antelación y cancelación distintas de las de reformer.</li>
              <li><b>Compartir cuota</b> con el reformer o no: lo decides en cada plan.</li>
            </ul>
            <Link href="/funcionalidades/calendario-y-salas" className="sol-enlace">El calendario y las salas</Link>
          </div>
        </div>
      </section>

      <FilaProducto
        titulo="Mensualidades y bonos que se cobran sin que nadie se acuerde"
        pantalla={{ foto: 'productoCobros', alt: 'Pantalla de cobros del panel de Tentare con datos de ejemplo: lo cobrado este mes, lo pendiente y las próximas cuotas' }}
        puntos={[
          'Cuotas que se renuevan solas y bonos de sesiones con caducidad',
          'Cobro con tarjeta, directo a tu cuenta de Stripe, y remesa SEPA para tu banco',
          'Tentare no añade comisión sobre lo que cobras',
        ]}
        enlace={{ href: '/funcionalidades/cobros-recurrentes', texto: 'Cobros automáticos y SEPA' }}
      >
        <p>El día 1 se cobran las cuotas con la tarjeta guardada y, si un cobro falla, se reintenta solo. Los <Link href="/funcionalidades/bonos-y-membresias">bonos y las cuotas</Link> pueden ser de un tipo de clase concreto, así que el reformer y el suelo tienen cada uno su precio. Las facturas se emiten automáticamente, con <Link href="/funcionalidades/facturacion">numeración legal correlativa</Link>.</p>
      </FilaProducto>

      <FilaProducto
        invertida
        titulo="Una app con la identidad de tu centro"
        pieza={{ descripcion: 'La app de un cliente con la marca de su estudio, en un iPhone: su próxima clase, el botón para escribir al estudio, las clases que ha completado y accesos a su actividad y su bono.', contenido: <AppAlumna /> }}
        puntos={[
          'Tu logo, tus colores y tus tipografías, en todos los planes',
          'Reservar, cancelar, ver su bono y pagar desde el móvil',
          'Avisos de sus clases y de la lista de espera',
        ]}
        enlace={{ href: '/funcionalidades/app-para-alumnas', texto: 'Cómo es la app de tus clientes' }}
      >
        <p>Tus clientes la instalan desde el navegador con tu nombre y tu icono, y en iPhone tienen además la app de Tentare en el App Store. Decides qué se ve en su pantalla de inicio y lo previsualizas antes de publicarlo.</p>
      </FilaProducto>

      <TablaSolucion
        titulo="De la reserva a la factura: qué hace Tentare y qué decides tú"
        intro={<p>Automatizar no es perder el control. Las reglas son tuyas; repetirlas cada día, no.</p>}
        cabeceras={['Momento', 'Lo hace Tentare', 'Lo decides tú']}
        filas={[
          ['Publicar el horario', 'Crea las clases de cada semana a partir de la serie', 'Salas, aforo, instructor y precio'],
          ['Reservar', 'Comprueba la plaza, el bono o la cuota y tus reglas antes de confirmar', 'Con cuánta antelación y qué clases incluye cada plan'],
          ['Cancelar', 'Devuelve la sesión del bono o guarda la recuperación, y ofrece la plaza a la lista de espera', 'El plazo de cancelación y si hay penalización'],
          ['Cobrar', 'Cobra la tarjeta guardada, reintenta si falla y prepara la remesa SEPA', 'Precios, periodicidad y forma de pago'],
          ['Facturar', 'Emite la factura con numeración correlativa', 'Si la emite Tentare o tu gestoría'],
          ['Avisar', 'Recuerda la clase y avisa de la plaza que se libera', 'Las reglas que enciendes y el texto de los correos'],
        ]}
      />

      <FilaProducto
        titulo="El equipo y los números del centro"
        pantalla={{ foto: 'productoInformes', alt: 'Informes del panel de Tentare con datos de ejemplo: lo cobrado en el mes, la ocupación y el desglose por cuotas y bonos' }}
        puntos={[
          'Ocupación por tipo de clase y retención de tus clientes',
          'Disponibilidad, vacaciones y tarifa por hora de cada instructor',
          'Si alguien no puede dar su clase, propone quién la cubre',
        ]}
        enlace={{ href: '/funcionalidades/informes-y-rentabilidad', texto: 'Informes y rentabilidad' }}
      >
        <p>El informe te dice qué clases te dan dinero y cuáles no, con el coste real del instructor que las da. Así decides qué franjas merece la pena mantener. El equipo se lleva desde el mismo panel: <Link href="/funcionalidades/gestion-de-instructoras">gestión de instructores</Link>.</p>
      </FilaProducto>

      <TablaSolucion
        titulo="Qué mirar al elegir un programa para tu centro"
        intro={<p>Diez minutos con esta lista evitan el error más caro: contratar algo pensado para otro tipo de negocio. Hay una versión más larga en la <Link href="/recursos/checklist-elegir-software-estudio">checklist para elegir software</Link>, y la <Link href="/comparativa">comparativa</Link> pone a Tentare frente a otros 13 programas.</p>}
        cabeceras={['Qué comprobar', 'Por qué importa', 'En Tentare']}
        filas={[
          ['Aforo por sala o por reformer', 'Un estudio vende plazas, no citas sueltas', 'Aforo propio por sala y plazas por reformer'],
          ['Plazas fijas y recuperaciones', 'Quien viene cada semana espera tener su sitio', 'Las dos, con cuota y con tus plazos'],
          ['Bonos, cuotas y lista de espera', 'Es como se vende y se llena una clase', 'Los tres, con reglas por tipo de clase'],
          ['Cobro con tarjeta y SEPA', 'La mayoría de cuotas se cobran así en España', 'Tarjeta con Stripe y remesa SEPA para tu banco, sin comisión de Tentare'],
          ['Facturas con numeración legal', 'Se exige a quien emite facturas', 'Numeración legal correlativa; Veri*Factu, todavía no activo'],
          ['Precio público y permanencia', 'Para comparar sin pedir demo', 'Gratis hasta 150 reservas en los últimos 30 días; si pasas de ahí, 29 €/mes con IVA. Sin permanencia'],
          ['Importar tus datos', 'Cambiar de programa no debe costar el histórico', 'Importador con acta y botón de deshacer'],
          ['Sustitución de instructores', 'Una baja no debería cancelar la clase', 'Propone quién puede cubrirla, contacta y avisa'],
        ]}
      />

      <FilaProducto
        invertida
        titulo="¿Vienes de otro programa?"
        captura={{ src: '/landing-nueva/importar-clientes-excel-software-estudio-pilates-1200.webp', alt: 'Pantalla «Traer mis datos» del panel de Tentare: se arrastran los archivos, se revisa el plan, se confirma y se puede deshacer', ancho: 1200, alto: 1062 }}
        puntos={[
          'Archivos CSV o Excel, tal como los exporta tu programa',
          'Un acta con lo que entró y lo que no',
          'Un clic para deshacerlo si algo no cuadra',
        ]}
        enlace={{ href: '/soluciones/cambiar-de-software', texto: 'Cómo es el cambio, paso a paso' }}
      >
        <p>Arrastras lo que exportes y Tentare reconoce qué es cada archivo. No se guarda nada hasta que lo revisas y lo confirmas.</p>
      </FilaProducto>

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

      <EnClaro
        titulo="Tentare para centros de Pilates, en claro"
        frases={[
          { texto: 'Tentare permite reservar por clase o eligiendo un reformer concreto.', href: '/soluciones/estudio-de-pilates-reformer', enlace: 'Reservas por reformer' },
          { texto: 'Tentare reserva sola la plaza fija de cada semana y guarda las recuperaciones con su caducidad.', href: '/funcionalidades/plazas-fijas', enlace: 'Plazas fijas' },
          { texto: 'Tentare cobra cuotas y bonos con tarjeta en la cuenta de Stripe del centro, sin añadir comisión.', href: '/funcionalidades/cobros-recurrentes', enlace: 'Cobros recurrentes' },
          { texto: 'Tentare prepara la remesa SEPA para que el centro la presente en su banco.', href: '/funcionalidades/cobros-recurrentes', enlace: 'Domiciliaciones' },
          { texto: 'Tentare da a cada centro una app con su logo y sus colores en todos los planes.', href: '/funcionalidades/app-para-alumnas', enlace: 'La app de los clientes' },
          { texto: 'Tentare es gratis hasta 150 reservas en los últimos 30 días; a partir de ahí, 29 €/mes con IVA y sin permanencia.', href: '/precios', enlace: 'Precios' },
        ]}
      />

      <FaqSolucion titulo="Preguntas sobre el programa para centros de Pilates" items={FAQ} />

      <CierreSolucion
        path={PATH}
        titulo="Tu centro, funcionando solo."
        texto="Monta tu horario y tu página de reservas en tu primera sesión. Empieza gratis, sin tarjeta y sin permanencia."
      />
    </SolucionShell>
  );
}
