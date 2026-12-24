import type { Metadata } from 'next';
import Link from 'next/link';
import { FeatureShell } from '@/components/funcionalidades/FeatureShell';
import { CierreCta, Entradilla, FeatureFaq, Limite, Seccion } from '@/components/funcionalidades/bloques';
import { paginaDe, urlDe } from '@/lib/seo/paginas';

const PATH = '/funcionalidades/clase-de-prueba';
const pagina = paginaDe(PATH)!;

export const metadata: Metadata = {
  title: pagina.titulo,
  description: pagina.descripcion,
  alternates: { canonical: urlDe(PATH) },
  openGraph: { siteName: 'Tentare', type: 'website', locale: 'es_ES', title: pagina.titulo, description: pagina.descripcion, url: urlDe(PATH) },
};

const FAQ = [
  {
    q: '¿Quién puede reservar una clase de prueba?',
    a: 'Quien llega nueva al estudio: sin suscripciones en ningún estado, sin reservas vivas y sin recibos cobrados. Se puede usar una sola vez y siempre junto a una clase concreta.',
  },
  {
    q: '¿Puede ser gratis?',
    a: 'Sí. Si el plan de prueba tiene precio cero no pasa por Stripe: se concede al reservar. También puede ser de pago, y entonces se cobra como cualquier otra compra.',
  },
  {
    q: '¿Se puede repetir con otro correo?',
    a: 'La garantía es por ficha y por correo, no por identidad: alguien con otro correo es, para Tentare, otra persona. El respaldo es humano: la app de la instructora marca la «Primera clase».',
  },
  {
    q: '¿Y si cobro la prueba en el mostrador, sin ficha?',
    a: 'Se cobra desde la Caja y, desde Ventas, se asigna a la ficha cuando exista, ese mismo día o semanas después.',
  },
  {
    q: '¿Puedo ofrecerla desde mi web?',
    a: 'Sí: el widget de reservas tiene un bloque «Tu clase de prueba», pensado para quien todavía no te conoce.',
  },
  {
    q: '¿Veo cuántas pruebas acaban comprando?',
    a: 'Sí, en «Interesadas y pruebas», dentro de Clientes: cuántas de las pruebas de un mes acabaron comprando algo. Solo se muestra un mes cuando hay al menos cinco pruebas, porque con menos una proporción no dice nada.',
  },
];

export default function ClaseDePruebaPage() {
  return (
    <FeatureShell
      path={PATH}
      busqueda="Clase de prueba para estudios de Pilates y yoga"
      h1={<>Una clase de prueba por persona, sin que se la quede quien ya es cliente.</>}
      intro={<>Marcas un plan como clase de prueba, gratis o de pago, y solo puede estrenarlo quien llega nueva, una vez y con una clase concreta. Después ves cuántas pruebas acabaron comprando.</>}
      chips={['Una por persona nueva', 'Gratis o de pago', 'Conversión a cliente']}
    >
      <Seccion id="problema" titulo="La prueba que regala una clase a quien ya viene">
        <Entradilla>
          Una clase de prueba sirve para traer gente nueva. Si la puede usar cualquiera, acaba regalada a quien ya pagaba.
        </Entradilla>
        <p>
          En Tentare la clase de prueba es un plan marcado como tal. Solo puede estrenarla quien nunca ha comprado ni ha
          venido a ese estudio: sin suscripciones en ningún estado, sin reservas vivas y sin recibos cobrados. Una ficha
          creada al reservar no cuenta como haber venido.
        </p>
      </Seccion>

      <Seccion id="reglas" titulo="Las reglas, una a una">
        <ul style={{ paddingLeft: 20, lineHeight: 1.7 }}>
          <li>Se usa <strong>una sola vez</strong> por persona nueva y siempre junto a una clase concreta.</li>
          <li>Puede ser <strong>gratis</strong>, sin pasar por Stripe, o de pago, con el mismo checkout que una clase suelta.</li>
          <li>Se comprueba antes de cobrar y al conceder la prueba gratis, para que no se pueda estrenar dos veces.</li>
          <li>Si hay duda sobre quién es la persona, la respuesta es que no puede estrenarla: no se regala por error.</li>
        </ul>
      </Seccion>

      <Seccion id="web" titulo="Desde tu web y desde el mostrador">
        <p>
          El widget de reservas tiene un bloque de clase de prueba para quien todavía no te conoce. Y si cobras la prueba de pie,
          en <Link href="/funcionalidades/tpv-y-caja">la Caja</Link>, sin ficha todavía, la asignas después desde Ventas y el recibo
          pasa a su ficha. Cómo se instala el widget está en <Link href="/ayuda/widget/que-es-el-widget">la ayuda del widget</Link>.
        </p>
      </Seccion>

      <Seccion id="conversion" titulo="Cuántas pruebas acaban comprando">
        <p>
          La prueba de cada cliente es su primera suscripción de un plan de prueba y cuenta en el mes en que se le dio.
          «Compró» significa que tiene alguna suscripción que no es de prueba, empezada el mismo día o después. Un mes solo se
          muestra cuando hay al menos cinco pruebas.
        </p>
      </Seccion>

      <Seccion id="limites" titulo="Un límite que conviene saber">
        <Limite titulo="No identifica a la persona, solo su ficha y su correo">
          Alguien con otro correo es, para Tentare, otra persona. Por eso la app de la instructora tiene una marca de
          «Primera clase»: el respaldo es humano. La parte de bonos, cuotas y clases sueltas está en{' '}
          <Link href="/funcionalidades/bonos-y-membresias">bonos y cuotas</Link>.
        </Limite>
      </Seccion>

      <Seccion id="faq" titulo="Preguntas frecuentes">
        <FeatureFaq items={FAQ} />
      </Seccion>

      <CierreCta
        path={PATH}
        titulo="Crea tu plan de prueba"
        body="Marca un plan como clase de prueba, ponle precio cero o el que quieras y mira el mes siguiente cuántas acaban comprando."
      />
    </FeatureShell>
  );
}
