'use client';

import { useEffect, useMemo, useState, type MutableRefObject } from 'react';
import { loadStripe, type Stripe, type StripeElements } from '@stripe/stripe-js';
import { Elements, PaymentElement, useElements, useStripe } from '@stripe/react-stripe-js';
import { fuenteDelPago } from '@/lib/widget/fuentes-nativa';
import { tokensDePago } from '@/lib/student/tokens-pago';
import { opcionesDeCobro } from '@/lib/billing/opciones-elements';

// La tarjeta DENTRO de la pantalla «Reserva» (una sola pantalla, como la referencia), sin crear antes ningún cobro:
// Elements sin intento («deferred»). El cobro lo crea el SERVIDOR al pulsar el botón de abajo, que vive fuera de este
// Elements: por eso se le deja `stripe`/`elements` en `puenteRef`.
//
// Los métodos los decide la cuenta de Stripe del estudio, igual que en el cobro (`opciones-elements.ts`). El servidor lo
// crea con `allow_redirects: 'never'`: uno que exija salir de la app se rechazaría al confirmar, sin cobrar.

export type PuenteDeTarjeta = { stripe: Stripe; elements: StripeElements } | null;

const CARTERAS: Record<string, string> = { apple_pay: 'Apple Pay', google_pay: 'Google Pay' };

export function TarjetaEnLaReserva({ publishableKey, stripeAccountId, importeCentimos, capaNueva, sesionTarjetas, guardaParaRenovar, puenteRef, onListo, onPuesta, conCartera }: {
  publishableKey: string;
  stripeAccountId: string;
  importeCentimos: number;
  capaNueva: boolean;
  /** Deja ver (y guardar) sus tarjetas. Solo la da el servidor a la socia con su sesión. */
  sesionTarjetas: string | null;
  /** Cuota mensual: el intento del servidor va con `setup_future_usage: 'off_session'` y esto tiene que decir lo mismo. */
  guardaParaRenovar: boolean;
  puenteRef: MutableRefObject<PuenteDeTarjeta>;
  onListo: (listo: boolean) => void;
  /** La tarjeta está entera (escrita o elegida) o se eligió Apple/Google Pay, o `null`: hasta entonces no se puede pagar. */
  onPuesta: (puesta: { cartera?: string } | null) => void;
  /** Ya hay pestaña propia de Apple/Google Pay. */
  conCartera: boolean;
}) {
  const [fallo, setFallo] = useState(false);
  // Al desmontarse (opción gratis) deja de estar lista: el botón no puede adelantarse a la siguiente.
  useEffect(() => () => { onListo(false); onPuesta(null); }, [onListo, onPuesta]);
  const stripe = useMemo(
    () => loadStripe(publishableKey, { stripeAccount: stripeAccountId }).catch(() => null),
    [publishableKey, stripeAccountId],
  );
  useEffect(() => {
    let vivo = true;
    void stripe.then((s) => { if (vivo && !s) setFallo(true); });
    return () => { vivo = false; };
  }, [stripe]);

  // El iframe de Stripe no ve ni las variables CSS ni las fuentes de la página: se le dan en literal. Se leen una vez
  // (las fuentes solo cuentan al crear Elements).
  const [aspecto] = useState(() => {
    const t = tokensDePago(capaNueva);
    const estilo = getComputedStyle(document.querySelector('.student-app') ?? document.documentElement);
    const marca = estilo.getPropertyValue('--portal-brand').trim() || t.heroAccent;
    const fuente = fuenteDelPago(estilo.getPropertyValue('--font-ui').split(',')[0], window.location.origin);
    return {
      fonts: fuente.fuentes.length ? fuente.fuentes : undefined,
      appearance: {
        theme: 'stripe' as const,
        labels: 'floating' as const,
        variables: {
          colorPrimary: marca, colorBackground: t.surface, colorText: t.ink, colorTextSecondary: t.muted,
          colorTextPlaceholder: t.muted, fontFamily: `'${fuente.familia}', system-ui, sans-serif`, borderRadius: '12px',
        },
        rules: {
          '.Input': { borderColor: t.line, boxShadow: 'none' },
          '.Input:focus': { borderColor: marca, boxShadow: `0 0 0 1px ${marca}`, outline: 'none' },
        },
      },
    };
  });

  const opciones = useMemo(() => ({
    ...opcionesDeCobro({ importeCentimos, guardaParaRenovar, sesionTarjetas }),
    ...aspecto,
  }), [importeCentimos, guardaParaRenovar, sesionTarjetas, aspecto]);

  if (fallo) return <p role="alert" className="note note--warn">El pago con tarjeta no está disponible ahora mismo en este estudio.</p>;
  return (
    <div data-testid="tarjeta-en-reserva">
      <Elements stripe={stripe} options={opciones}>
        <Puente puenteRef={puenteRef} />
        <PaymentElement
          onReady={() => onListo(true)}
          onChange={(e) => onPuesta(e.complete ? { cartera: CARTERAS[e.value.type] } : null)}
          // Apple Pay y Google Pay los ofrece el propio formulario (así salían antes del rediseño). Solo se apagan aquí
          // cuando ya están como pestaña aparte, para no ofrecerlos dos veces.
          options={{
            // Cerradas de entrada: se ven juntas «Tarjeta» y «Apple Pay» y se elige con un toque.
            layout: { type: 'accordion', defaultCollapsed: true, radios: 'always', spacedAccordionItems: false },
            wallets: { applePay: conCartera ? 'never' : 'auto', googlePay: conCartera ? 'never' : 'auto', link: 'never' },
          }} />
      </Elements>
    </div>
  );
}

function Puente({ puenteRef }: { puenteRef: MutableRefObject<PuenteDeTarjeta> }) {
  const stripe = useStripe();
  const elements = useElements();
  useEffect(() => {
    puenteRef.current = stripe && elements ? { stripe, elements } : null;
    return () => { puenteRef.current = null; };
  }, [stripe, elements, puenteRef]);
  return null;
}
