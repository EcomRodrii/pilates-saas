import type { Metadata } from 'next';
import Link from 'next/link';
import { FeatureShell } from '@/components/funcionalidades/FeatureShell';
import { CierreCta, Entradilla, FeatureFaq, Limite, Rejilla, Seccion } from '@/components/funcionalidades/bloques';
import { AjustesDelPlan, CuatroModelos, PlazaFijaYRecuperacion } from '@/components/funcionalidades/visuales/bonos';
import { paginaDe, urlDe } from '@/lib/seo/paginas';

const PATH = '/funcionalidades/bonos-y-membresias';
const pagina = paginaDe(PATH)!;

export const metadata: Metadata = {
  title: pagina.titulo,
  description: pagina.descripcion,
  alternates: { canonical: urlDe(PATH) },
  openGraph: { siteName: 'Tentare', type: 'website', locale: 'es_ES', title: pagina.titulo, description: pagina.descripcion, url: urlDe(PATH) },
};

const FAQ = [
  {
    q: '¿Puede un cliente tener un bono y una cuota a la vez?',
    a: 'Sí, y es más común de lo que parece: la cuota mensual para el mat y un bono suelto para el reformer, por ejemplo. Cada plan cubre los tipos de clase que le digas, y al reservar se usa el que corresponda.',
  },
  {
    q: '¿Los bonos caducan?',
    a: 'Tú decides. Puedes fijar una validez en días desde la compra o dejarlos sin caducidad. Si la fijas, la fecha se calcula al comprar, no al empezar a usarlo.',
  },
  {
    q: '¿Qué es exactamente una plaza fija?',
    a: 'Un hueco reservado a nombre de un cliente en un día, hora y sala concretos — y en un reformer concreto si trabajas con mapa de puestos. Sus reservas se crean solas cada semana, sin que tenga que entrar a reservar.',
  },
  {
    q: '¿Y si un cliente con plaza fija no puede venir un día?',
    a: 'Si cancela a tiempo una clase fija y su cuota tiene límite semanal, puede generarse una recuperación. Con el reparto al cerrar la semana activado, se concede al cerrarla si no utilizó ese hueco. Una cancelación normal con bono devuelve la sesión al bono; no crea una recuperación. El máximo mensual de la cuota sigue aplicándose al reservar con recuperación.',
  },
  {
    q: '¿Puedo congelar la cuota de alguien que se va un mes?',
    a: 'Sí. La congelación empuja la fecha de fin en lugar de comerse los días, así que al volver conserva lo que le quedaba. Es lo que evita la conversación incómoda de agosto.',
  },
  {
    q: '¿Puedo limitar las clases de una cuota por mes?',
    a: 'Sí. En una cuota mensual puedes fijar un máximo de clases por mes natural y combinarlo con el límite semanal. El tope se aplica en las reservas de la app y del portal, también al aceptar una plaza de la lista de espera. De serie, las plazas fijas quedan fuera; si la cuota elige «Se para en su máximo», se reservan solo hasta llegar a él.',
  },
];

export default function BonosPage() {
  return (
    <FeatureShell
      path={PATH}
      busqueda="Gestión de bonos y cuotas para estudios de Pilates"
      h1={<>Bonos, cuotas y clases sueltas. Cada uno con sus reglas.</>}
      intro={<>Tres tipos de plan que puedes combinar, con caducidades, límites por semana o mes y tipos de clase distintos. La plaza fija se asigna sobre una cuota: reserva el hueco semanal, no es un cuarto plan de cobro.</>}
      chips={['Planes por tipo de clase', 'Máximo mensual y semanal', 'Plaza fija y recuperaciones']}
      visual={<AjustesDelPlan />}
    >
      <Seccion id="modelos" titulo="Un estudio de Pilates no vende una sola cosa">
        <Entradilla>
          El software genérico de fitness asume que hay socios con una cuota. Un estudio de Pilates tiene, a la vez, gente
          con bono, gente con mensualidad, gente que viene suelta y gente que lleva tres años en el mismo hueco de los
          martes.
        </Entradilla>
        <CuatroModelos />
        <p>
          Que convivan importa porque la alternativa —forzar a todo el mundo al mismo modelo— es la vía rápida a perder a
          quien no encaja. El cliente que solo puede venir cada quince días no quiere una mensualidad, y si se la impones se
          va.
        </p>
      </Seccion>

      <Seccion id="plan" titulo="Lo que puedes definir en un plan">
        <p>
          Un plan no es solo un precio. Es un precio con reglas, y las reglas son las que hacen que el mismo catálogo sirva
          para un estudio de barrio y para uno con lista de espera.
        </p>
        <Rejilla
          columnas={2}
          items={[
            { titulo: 'Validez en días', body: 'Un bono de 10 que caduca a los 90 días desde la compra. O sin caducidad, si prefieres.' },
            { titulo: 'Topes semanal y mensual', body: 'Limita cuántas clases reserva un cliente por semana y, en las cuotas mensuales, por mes natural. Puedes activar ambos límites.' },
            { titulo: 'Tipos de clase que cubre', body: 'El «Bono 10 Reformer» que no sirve para mat. Si no acotas nada, cubre todo.' },
            { titulo: 'Pausa de membresía', body: 'Sin cobrar o con una cuota de mantenimiento. La fecha de fin se alarga para que los días parados no se pierdan.' },
          ]}
        />
        <p>
          Al reservar, el sistema comprueba estas reglas antes de dar la plaza. No es una etiqueta informativa: si el bono no
          cubre ese tipo de clase, la reserva no entra. Cómo se aplica cada regla está en{' '}
          <Link href="/funcionalidades/reservas-online">reservas online</Link>.
        </p>
        <p>
          El máximo mensual de una cuota también se aplica al reservar desde la app o el portal y al aceptar una oferta de
          la lista de espera. Cuenta el mes natural en hora de Madrid; de serie, una clase fija no consume ese tope; con «Se para en su máximo» se reserva solo hasta llegar a él.{' '}
          <Link href="/ayuda/bonos/limite-mensual-de-clases">Ver cómo configurarlo</Link>.
        </p>
      </Seccion>

      <Seccion id="plaza-fija" titulo="La plaza fija: su hueco semanal sobre una cuota">
        <p>
          Un cliente con cuota puede tener <strong>su sitio cada semana</strong>, sin reservarlo cada vez. La clase fija
          requiere una cuota activa que incluya esa clase. Con bono, cada reserva consume una sesión y se hace clase a clase.
        </p>
        <PlazaFijaYRecuperacion />
        <p>Consulta <Link href="/ayuda/bonos/tipos-de-bono">los tres tipos de plan</Link>, <Link href="/ayuda/bonos/plazas-fijas">cómo asignar una clase fija</Link> y <Link href="/ayuda/bonos/recuperaciones">cuándo nace una recuperación</Link>.</p>
        <p>
          La plaza se ancla a un hueco —día de la semana, hora local y sala— y sus reservas se materializan solas con
          antelación. Si trabajas con mapa de puestos, puede ser incluso «su reformer», el número cuatro, el de la ventana.
        </p>
        <Limite titulo="Una recuperación no es dinero, y por eso caduca">
          Se concede como crédito con fecha de caducidad, no como sesión devuelta al bono. La diferencia es práctica: sin
          caducidad se acumulan durante años y acabas con clientes que tienen derecho a doce clases que nadie recuerda haber
          concedido.
        </Limite>
      </Seccion>

      <Seccion id="caducidades" titulo="Vacaciones, festivos y el cierre de agosto">
        <p>
          Cierras una semana y de repente tienes un problema administrativo: nadie debería perder días de bono por un cierre
          tuyo, pero tampoco vas a entrar en cincuenta fichas de una en una. Seleccionas a los clientes y amplías la
          caducidad de todas a la vez, los días que decidas.
        </p>
        <Rejilla
          items={[
            { titulo: 'Bonos y recuperaciones', body: 'Se amplían los bonos en vigor y las clases que les debes, en la misma operación.' },
            { titulo: 'Las mensualidades no se tocan', body: 'Ahí esa fecha es la del próximo cobro: moverla no regala días, cambia cuándo se cobra.' },
            { titulo: 'Te dice qué movió', body: 'Cuántos bonos y cuántas recuperaciones, no un «hecho» a secas.' },
            { titulo: 'Hazlo antes de cerrar', body: 'Lo que ya caducó no vuelve. Ampliar el día 8 no resucita el bono que venció el 3.' },
          ]}
        />
        <p>
          Para el caso de una sola cliente que se va de viaje o se lesiona hay algo mejor que ampliar: <strong>pausar su
          membresía</strong>. Eliges cuándo vuelve y si le cobras una cuota de mantenimiento; mientras dura no puede
          reservar y su plan se congela, con el máximo de días que tú marques.{' '}
          <Link href="/ayuda/bonos/pausar-la-membresia">Cómo funciona la pausa</Link>.
        </p>
      </Seccion>

      <Seccion id="cobro" titulo="Y todo esto, ¿cómo se cobra?">
        <p>
          Definir el plan es la mitad; la otra es que el dinero entre sin que persigas a nadie. Las cuotas se renuevan y se
          cobran solas con la tarjeta guardada, los bonos se pueden comprar desde el portal del cliente, y todo lo que se
          cobra —salvo el efectivo— genera su factura: la facturación viene encendida.
        </p>
        <p>
          El detalle de cómo se cobra, qué pasa cuando una tarjeta falla y cómo se generan las remesas SEPA está en{' '}
          <Link href="/funcionalidades/cobros-recurrentes">cobros recurrentes</Link>. La parte fiscal, en{' '}
          <Link href="/funcionalidades/facturacion">facturación</Link>.
        </p>
      </Seccion>

      <Seccion id="faq" titulo="Preguntas frecuentes">
        <FeatureFaq items={FAQ} />
      </Seccion>

      <CierreCta
        path={PATH}
        titulo="Monta tu catálogo como vendes de verdad"
        body="Cuotas, bonos, sueltas y plazas fijas conviviendo, con las reglas de cada una."
      />
    </FeatureShell>
  );
}
