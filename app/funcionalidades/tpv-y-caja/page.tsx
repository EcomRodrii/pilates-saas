import type { Metadata } from 'next';
import Link from 'next/link';
import { FeatureShell } from '@/components/funcionalidades/FeatureShell';
import { CierreCta, Entradilla, FeatureFaq, Limite, Seccion, Tabla } from '@/components/funcionalidades/bloques';
import { paginaDe, urlDe } from '@/lib/seo/paginas';

const PATH = '/funcionalidades/tpv-y-caja';
const pagina = paginaDe(PATH)!;

export const metadata: Metadata = {
  title: pagina.titulo,
  description: pagina.descripcion,
  alternates: { canonical: urlDe(PATH) },
  openGraph: { siteName: 'Tentare', type: 'website', locale: 'es_ES', title: pagina.titulo, description: pagina.descripcion, url: urlDe(PATH) },
};

const FAQ = [
  {
    q: '¿Necesito un datáfono de Stripe para usar la Caja?',
    a: 'No. La Caja funciona con efectivo, Bizum, tarjeta de tu propio TPV bancario y transferencia. El botón «Datáfono» usa un lector de Stripe Terminal conectado a tu cuenta de Stripe, y ese cobro está en fase de validación: se ha probado con el lector simulado de Stripe, no con un lector físico.',
  },
  {
    q: '¿Por qué algunos cobros dicen «Registrado» y otros «Cobrado»?',
    a: '«Cobrado» significa que Stripe ha confirmado el pago: datáfono de Stripe y Bizum. «Registrado» es lo que ocurre con la tarjeta de tu TPV bancario y la transferencia: lo has dicho tú y Tentare no puede comprobarlo, así que no lo pinta como verificado.',
  },
  {
    q: '¿Puedo cobrar una cuota mensual con Bizum?',
    a: 'No. Bizum no deja la tarjeta guardada para renovar, así que no vale para una cuota. Sí vale para una clase suelta o un bono.',
  },
  {
    q: '¿Quién puede usar la Caja?',
    a: 'La propietaria y recepción. Quien no mueve dinero en el estudio no la tiene en el menú.',
  },
  {
    q: '¿Se emite factura de cada venta?',
    a: 'Sí, salvo en efectivo, donde la factura se hace desde Cobros si te la piden. Si vendes sin asignar un cliente, la factura sale como simplificada y asignarla después no cambia su receptor: si hace falta a nombre del cliente, se hace una rectificativa desde Facturas.',
  },
  {
    q: '¿Puedo cobrar una clase de prueba sin que la persona tenga ficha?',
    a: 'Sí. Cobras de pie y, desde Ventas, asignas la venta a su ficha cuando exista, ese mismo día o semanas después: se crea el bono y el recibo pasa a su ficha.',
  },
];

export default function TpvYCajaPage() {
  return (
    <FeatureShell
      path={PATH}
      busqueda="TPV y caja para estudios de Pilates y yoga"
      h1={<>Cobra en el mostrador y cuadra la caja al cerrar.</>}
      intro={<>Una pantalla de mostrador para vender bonos, clases sueltas, cuotas y productos con efectivo, Bizum, tarjeta de tu banco, transferencia o, cuando esté validado, un lector de Stripe. La venta queda en el historial del cliente y la caja se cierra con un arqueo.</>}
      chips={['Bonos, cuotas, clases y productos', 'Cinco formas de cobrar', 'Arqueo de caja al cerrar']}
    >
      <Seccion id="problema" titulo="El cajón del estudio también tiene que cuadrar">
        <Entradilla>
          Un estudio vende el bono de diez clases, la botella de agua y la clase suelta en la misma tarde. Si cada cosa se
          apunta en un sitio, el efectivo del cajón no se puede explicar.
        </Entradilla>
        <p>
          La Caja está en Negocio, y es una pantalla pensada para usarse de pie, con el cliente delante. Toca lo que vendes:
          en el catálogo están tus productos y tus membresías —cuotas, bonos y clases sueltas—, los mismos que ya tienes en
          Membresías, sin darlos de alta dos veces. Para lo que no está en el catálogo, «Importe libre» te deja teclear el
          concepto y el precio.
        </p>
      </Seccion>

      <Seccion id="formas" titulo="Cinco formas de cobrar, y no todas significan lo mismo">
        <Tabla
          cabeceras={['Forma de cobro', 'Cómo funciona', 'Qué dice la pantalla']}
          filas={[
            ['Efectivo', 'Lo cuentas tú y el recuento del cierre lo verifica.', 'Cobrado, con el arqueo al cerrar.'],
            ['Datáfono de Stripe', 'El importe se manda a un lector de Stripe Terminal. Integración probada con el lector simulado de Stripe, pendiente de validar con un lector físico.', 'Cobrado cuando Stripe confirma el pago.'],
            ['Bizum', 'El cliente paga desde su móvil. Necesita Stripe conectado; no vale para una cuota.', 'Cobrado cuando Stripe lo confirma.'],
            ['Tarjeta', 'Es el TPV de tu banco. Tentare no ve ese cobro.', 'Registrado: lo has dicho tú.'],
            ['Transferencia', 'Ya te la han hecho.', 'Registrado.'],
          ]}
        />
        <p>
          La diferencia importa: una venta pintada como verificada cuando solo la has declarado tú no es lo mismo. Si falta
          algo para una forma de cobro, el botón aparece apagado en vez de fallar con alguien esperando.
        </p>
      </Seccion>

      <Seccion id="cliente" titulo="Cada venta, a la ficha de su cliente">
        <p>
          Al cobrar puedes asignar la venta a un cliente, y el bono se le entrega ahí mismo con sus sesiones contadas. El
          cobro aparece en su historial como cualquier otro. Desde la Caja también puedes buscar a un cliente y cobrarle el
          recibo que tenga pendiente: hacerlo aquí y no en Cobros evita que el efectivo entre en el cajón sin pasar por la
          Caja y descuadre el cierre.
        </p>
        <p>
          Más sobre la parte de cuotas y recibos en <Link href="/funcionalidades/cobros-recurrentes">cobros automáticos</Link>{' '}
          y sobre las facturas en <Link href="/funcionalidades/facturacion">facturación</Link>.
        </p>
      </Seccion>

      <Seccion id="datafono" titulo="El datáfono de Stripe: qué está comprobado y qué no">
        <p>
          La Caja puede mandar un cobro a un lector de Stripe Terminal conectado a tu cuenta de Stripe: el importe llega al
          lector, el cliente paga y la venta queda cobrada cuando Stripe lo confirma. Necesitas el cobro con tarjeta
          conectado en Configuración y un lector de Stripe Terminal.
        </p>
        <Limite titulo="Probado con el lector simulado de Stripe, no con un lector físico">
          Hemos comprobado el flujo completo con el lector simulado de Stripe. Todavía no lo hemos probado con ningún lector
          físico, y por eso no te indicamos modelos compatibles ni prometemos detalles como la introducción del PIN. Si
          vas a comprar un lector para esto, consúltanos antes. El cobro en efectivo, Bizum, tarjeta de tu banco y
          transferencia no dependen de él.
        </Limite>
        <p>
          Stripe se queda una comisión por cada cobro en persona; está en sus tarifas. El datáfono de tu banco suele cobrar
          menos por operación, y se registra en la Caja como «Tarjeta». Mientras el cobro espera la tarjeta, puedes
          cancelarlo desde la Caja: no se cobra nada y puedes volver a cobrar.
        </p>
      </Seccion>

      <Seccion id="cierre" titulo="Abrir y cerrar la caja">
        <p>
          Solo puede haber una caja abierta a la vez por sede. Al abrirla tecleas el fondo, el cambio que ya hay en el cajón.
          Durante el día apuntas lo que no es una venta —pagar al mensajero, sacar dinero para el banco—, y un movimiento no
          se borra: si te equivocas, apuntas el contrario.
        </p>
        <p>
          Al cerrar, Tentare te dice lo que debería haber en el cajón y tú tecleas lo que has contado. El arqueo queda
          guardado con tres cifras: esperado, contado y diferencia. Lo esperado suma solo el efectivo: fondo inicial, ventas
          en efectivo y tus entradas y salidas. Un cobro con datáfono o Bizum es una venta, pero no pone un billete en el cajón.
        </p>
      </Seccion>

      <Seccion id="limites" titulo="Lo que conviene saber">
        <Limite titulo="La tarjeta de tu TPV bancario no se verifica">
          Tentare no ve los cobros de un datáfono que no sea el de Stripe. Los registras, y quedan como «Registrado», no
          como «Cobrado».
        </Limite>
        <Limite titulo="Cada venta lleva factura, salvo en efectivo">
          La de efectivo se emite desde Cobros si te la piden. Una venta sin cliente sale como factura simplificada. Los
          importes y condiciones de tu plan están en <Link href="/precios">precios</Link>.
        </Limite>
      </Seccion>

      <Seccion id="faq" titulo="Preguntas frecuentes">
        <FeatureFaq items={FAQ} />
        <p style={{ marginTop: 26 }}>
          Pasos detallados en la ayuda: <Link href="/ayuda/pagos/cobrar-en-la-caja">cobrar en la Caja</Link> y{' '}
          <Link href="/ayuda/pagos/abrir-y-cerrar-la-caja">abrir y cerrar la caja</Link>.
        </p>
      </Seccion>

      <CierreCta
        titulo="Empieza con efectivo y Bizum"
        body="Abre la caja con un fondo de prueba, vende un bono y cierra el día. El datáfono de Stripe puedes dejarlo para cuando esté validado."
      />
    </FeatureShell>
  );
}
