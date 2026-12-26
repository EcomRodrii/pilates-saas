'use client';

import { useMemo, useState, useRef } from 'react';
import { loadStripe, type StripeExpressCheckoutElementConfirmEvent } from '@stripe/stripe-js';
import { Elements, ExpressCheckoutElement, useElements, useStripe } from '@stripe/react-stripe-js';
import { codigoDeError, resumenMetodos, SIN_STRIPE_JS } from '@/lib/student/diagnostico-wallet';
import { piDeClientSecret } from '@/lib/billing/estado-pago-publico';
import { desenlaceDeErrorDePago, estadoTrasError, MENSAJE_PAGO_CERRADO } from '@/lib/billing/error-de-pago';

// Apple Pay / Google Pay con UN toque desde la pantalla «Reserva», como la referencia.
//
// El orden de siempre no cambia: el cobro lo crea el SERVIDOR al tocar el botón (`crearCobro` → checkout-embebido,
// que vuelve a comprobar la plaza y decide el importe). Lo único nuevo es que los datos del pago se recogen ANTES
// (Elements sin intento, «deferred»). Por eso:
//   · El importe que enseña la hoja de Apple Pay es el que la pantalla ya enseña (opción − código + matrícula
//     prevista). Si el servidor crea el cobro con OTRO total, NO se confirma nada: se cancela la hoja de Apple Pay
//     y la pantalla sigue con el cobro ya creado y su total de verdad (`onTotalDistinto`), con la tarjeta.
//   · Sin el botón disponible (sin Apple/Google Pay en el dispositivo, o Stripe no carga), no se pinta nada: el pago
//     con tarjeta sigue debajo.
// Solo para planes SIN uso futuro de la tarjeta (suelta y bonos): el `setup_future_usage` del intento tiene que ser
// el mismo que el de Elements, y aquí los dos van sin él.

export type CobroCreado =
  | { ok: true; clientSecret: string; total: number; matricula: number; descuento: number }
  /** `luego`: lo que cambia de pantalla, DESPUÉS de cerrar la hoja de Apple Pay. */
  | { ok: false; mensaje: string; luego?: () => void };

const centimos = (euros: number) => Math.round(euros * 100);

export function PagoExpres({ publishableKey, stripeAccountId, importe, deshabilitado, crearCobro, onPagando, onPagado, onTotalDistinto, onFallo, onDisponible, compra, onAviso }: {
  onAviso?: (cual: 'carga' | 'listo' | 'cambio' | 'error', texto: string) => void;
  publishableKey: string;
  /** «Pago» de un bono o una cuota: el botón dice «comprar» y no «reservar». */
  compra?: boolean;
  stripeAccountId: string;
  /** El total que la pantalla enseña, en euros. */
  importe: number;
  deshabilitado?: boolean;
  /** Crea el cobro en el servidor (comprueba la plaza otra vez). Solo se llama tras el «sí» de Apple/Google Pay. */
  crearCobro: () => Promise<CobroCreado>;
  /** Desde que se crea el cobro hasta que Stripe responde: la pantalla no se puede cerrar. */
  onPagando: (activo: boolean) => void;
  /** `cobrado`: Stripe dice `succeeded`. Si no, el banco todavía lo está procesando. */
  onPagado: (pi: string, cobrado: boolean) => void;
  /** El servidor cobraría otro total (la matrícula le sale gratis, el código caducó…): no se ha confirmado nada. */
  onTotalDistinto: (cobro: { total: number; matricula: number; descuento: number }) => void;
  onFallo: (mensaje: string) => void;
  /** La cartera que ofrece este dispositivo, si hay alguna: la pantalla enseña entonces su pestaña. */
  onDisponible: (cartera: 'Apple Pay' | 'Google Pay' | null) => void;
}) {
  const stripe = useMemo(
    () => loadStripe(publishableKey, { stripeAccount: stripeAccountId }).catch(() => {
      onAviso?.('error', SIN_STRIPE_JS);
      return null;
    }),
    // `onAviso` queda fuera a propósito: cambiarlo no debe volver a cargar Stripe.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [publishableKey, stripeAccountId],
  );
  const cts = centimos(importe);
  if (cts < 50) return null;
  return (
    <Elements
      stripe={stripe}
      options={{ mode: 'payment', amount: cts, currency: 'eur', locale: 'es' }}
    >
      <BotonExpres
        importe={cts} deshabilitado={deshabilitado} crearCobro={crearCobro} onPagando={onPagando}
        onPagado={onPagado} onTotalDistinto={onTotalDistinto} onFallo={onFallo} onDisponible={onDisponible} compra={compra} onAviso={onAviso}
      />
    </Elements>
  );
}

function BotonExpres({ importe, deshabilitado, crearCobro, onPagando, onPagado, onTotalDistinto, onFallo, onDisponible, compra, onAviso }: {
  onAviso?: (cual: 'carga' | 'listo' | 'cambio' | 'error', texto: string) => void;
  compra?: boolean;
  importe: number; deshabilitado?: boolean;
  crearCobro: () => Promise<CobroCreado>;
  onPagando: (activo: boolean) => void;
  /** `cobrado`: Stripe dice `succeeded`. Si no, el banco todavía lo está procesando. */
  onPagado: (pi: string, cobrado: boolean) => void;
  onTotalDistinto: (cobro: { total: number; matricula: number; descuento: number }) => void;
  onFallo: (mensaje: string) => void;
  onDisponible: (cartera: 'Apple Pay' | 'Google Pay' | null) => void;
}) {
  const stripe = useStripe();
  const elements = useElements();
  const [visible, setVisible] = useState(false);
  // En cuanto habla `availablepaymentmethodschange`, su lista manda: un `ready` posterior ya no cuenta.
  const hayAvisoNuevo = useRef(false);

  const confirmar = async (ev: StripeExpressCheckoutElementConfirmEvent) => {
    if (!stripe || !elements) { ev.paymentFailed({ reason: 'fail' }); return; }
    onPagando(true);
    try {
      const { error: alRecoger } = await elements.submit();
      if (alRecoger) { ev.paymentFailed({ reason: 'fail' }); onFallo(alRecoger.message ?? 'No se ha podido usar este método de pago. No te hemos cobrado nada.'); return; }
      const cobro = await crearCobro();
      if (!cobro.ok) { ev.paymentFailed({ reason: 'fail' }); onFallo(cobro.mensaje); cobro.luego?.(); return; }
      if (centimos(cobro.total) !== importe) {
        // Nunca un cargo distinto del que vio en la hoja de Apple Pay.
        ev.paymentFailed({ reason: 'fail' });
        onTotalDistinto(cobro);
        return;
      }
      const { error, paymentIntent } = await stripe.confirmPayment({
        elements, clientSecret: cobro.clientSecret,
        confirmParams: { return_url: window.location.href },
        redirect: 'if_required',
      });
      // Con error también puede estar pagado (la misma compra, desde otra pestaña): se mira cómo quedó el cobro.
      const quedo = error ? await estadoTrasError(stripe, cobro.clientSecret, error) : paymentIntent?.status;
      // Solo «cobrado» o «en proceso» es un pago: con cualquier otra cosa no se le dice que ha pagado.
      if (quedo !== 'succeeded' && quedo !== 'processing') {
        onFallo(!error ? 'El pago no se ha completado. No te hemos cobrado nada.'
          : desenlaceDeErrorDePago(quedo) === 'cerrado' ? MENSAJE_PAGO_CERRADO
          : error.message ?? 'El pago no se ha completado. No te hemos cobrado nada.');
        return;
      }
      const pi = piDeClientSecret(cobro.clientSecret);
      if (pi) onPagado(pi, quedo === 'succeeded');
      else onFallo('Tu pago está hecho y la plaza se está confirmando: no vuelvas a pagar.');
    } catch {
      onFallo('El pago no se ha completado. Si ves el cargo, escribe al estudio: no vuelvas a pagar.');
    } finally {
      onPagando(false);
    }
  };

  const ofrecer = (apple: boolean, google: boolean, otra = false) => {
    setVisible(apple || google || otra);
    onDisponible(apple ? 'Apple Pay' : google ? 'Google Pay' : null);
  };

  return (
    <div className="pago-expres" data-testid="pago-expres" data-oculta={visible ? undefined : ''} aria-disabled={deshabilitado || undefined}>
      <ExpressCheckoutElement
        options={{
          buttonType: compra ? { applePay: 'buy', googlePay: 'buy' } : { applePay: 'book', googlePay: 'book' },
          buttonHeight: 50,
          paymentMethods: { applePay: 'always', googlePay: 'auto', link: 'never', paypal: 'never', amazonPay: 'never', klarna: 'never' },
          layout: { maxColumns: 1, maxRows: 1, overflow: 'never' },
        }}
        // Stripe marca como obsoleto lo que dice `ready`: la lista buena llega (y puede llegar DESPUÉS) en
        // `availablepaymentmethodschange`, que tiene prioridad llegue antes o después. `ready` solo vale mientras ese no
        // haya hablado, y nunca quita nada.
        onReady={(e) => {
          const m = e.availablePaymentMethods;
          onAviso?.('carga', 'montado');
          onAviso?.('listo', resumenMetodos(m));
          if (!hayAvisoNuevo.current && m && Object.values(m).some(Boolean)) ofrecer(!!m.applePay, !!m.googlePay, true);
        }}
        onAvailablePaymentMethodsChange={(e) => {
          hayAvisoNuevo.current = true;
          const m = e.paymentMethods;
          onAviso?.('cambio', resumenMetodos(m));
          ofrecer(!!m?.applePay?.available, !!m?.googlePay?.available);
        }}
        onLoadError={(e) => onAviso?.('error', codigoDeError(e.error.type))}
        onClick={(e) => { if (deshabilitado) return; e.resolve(); }}
        onConfirm={(e) => void confirmar(e)}
      />
    </div>
  );
}
