// Stripe.js falso para los e2e.
//
// Sin él, `js.stripe.com` no carga (no hay red en CI) y `CheckoutEmbebido` cae
// a su aviso de «no se ha podido cargar el pago»: el formulario ENTERO no se
// monta, así que nada de lo que hay dentro —el Payment Element, el botón de
// pagar, la casilla de aceptación— llega a existir para una prueba.
//
// Vivía dentro de `reservar-pago-confirmacion.spec.ts`. Se saca aquí al
// necesitarlo un segundo spec: dos copias de un stub acaban divergiendo, y la
// que se quede vieja falla por un motivo que no tiene nada que ver con lo que
// prueba.
//
// Lo que deja OBSERVABLE (todo en `window`, para leerlo con `page.evaluate`):
//
//   · `__TENTARE_STRIPE_INIT`     — cada `Stripe(pk, opciones)`: con qué clave y
//                                   con qué `stripeAccount` se cargó (el cargo
//                                   directo de Connect exige la cuenta del
//                                   estudio; sin ella el pago iría a la de Tentare).
//   · `__TENTARE_STRIPE_ELEMENTS` — las opciones con que se crea cada Elements
//                                   (`fonts` y `appearance` incluidos): es lo
//                                   único que el iframe de pago de verdad
//                                   llegaría a ver de la página.
//   · `__TENTARE_CONFIRM_LLAMADAS`— cuántas veces se llamó a `confirmPayment`.
//                                   Un test de camino de fallo SIN contador es
//                                   hueco (.claude/tentare-os.md): «no se cobró»
//                                   puede ser cierto por no haberlo intentado.
//   · `__TENTARE_CONFIRM_USO_FUTURO` — el `setupFutureUsage` vigente del formulario al confirmar (o null).
//   · `__TENTARE_EMBEDDED`        — cada Checkout incrustado creado
//                                   (`createEmbeddedCheckoutPage`): su
//                                   `clientSecret` y si llegó a montarse.
//
// Y lo que cada test ELIGE:
//
//   · `__TENTARE_PI_TARDA` — milisegundos que tarda `retrievePaymentIntent`.
//   · `__TENTARE_CARGA_FALLA` — cuántos formularios de pago fallan al cargar (`loaderror` en vez de `ready`).
//   · `__TENTARE_CONFIRM` — qué devuelve `confirmPayment`:
//       'succeeded' (por defecto) · 'processing' · 'requires_payment_method'
//       · 'card_error' (rechazo del banco, con `decline_code`) · 'throw'
//       · 'reject' · 'pending' (NUNCA resuelve) · 'canceled' (el intento ya estaba cancelado)
//       · 'integracion' (Stripe rechaza la configuración: texto técnico en inglés, sin `payment_intent`)
//       · 'ya-confirmado' (otra pestaña ya lo confirmó: error SIN `payment_intent`).
//       · '3ds-rechazado' (verificación del banco fallida) · '3ds-abandonado' (se cierra sin terminar: `requires_action`).
//   · `__TENTARE_EXPRESS_SOLO_GOOGLE = true` — el dispositivo tiene Google Pay y NO Apple Pay (Android).
//   · `__TENTARE_CONFIRM_MENSAJE` — el texto del rechazo en 'card_error'.
//   · `__TENTARE_EXPRESS = true` — hay Apple Pay en el «dispositivo»: el botón exprés se enseña (sin él, como un
//       navegador sin cartera, no sale). `__TENTARE_EXPRESS_PAGAR()` simula el «sí» de Apple Pay: dispara su
//       `confirm` y devuelve `false` si no había botón. `__TENTARE_EXPRESS_FALLOS` cuenta los `paymentFailed`.
//       `__TENTARE_ELEMENTS_EXPRES` guarda las opciones de cada Elements sin intento (el importe que vería).
//   · `__TENTARE_CARTERA_CANCELADA = true` — se cierra la hoja de Apple Pay del formulario sin pagar: con Apple Pay
//       elegido, `submit()` devuelve error. `__TENTARE_ELEGIR(tipo)` simula elegir otra forma en el formulario.
//   · `__TENTARE_EMBEDDED_COMPLETE()` — simula que la alumna termina de pagar
//       dentro del Checkout incrustado: llama al `onComplete` que pasó la app.
//       Devuelve `false` si no había ninguno montado (el test lo debe exigir).
//
// ⚠️ Esto es un STUB: no hay red, no hay Stripe y no hay cobro. Que algo pase
// aquí no dice nada de Stripe de verdad; dice que la pantalla reacciona bien a
// cada respuesta posible. Lo real se prueba en el sandbox local
// (docs/STRIPE-MODO-TEST.md).
export const STRIPE_STUB = `
window.Stripe = function (pk, opcionesStripe) {
  (window.__TENTARE_STRIPE_INIT = window.__TENTARE_STRIPE_INIT || []).push({
    pk: pk, stripeAccount: (opcionesStripe && opcionesStripe.stripeAccount) || null,
  });
  var mkElement = function (tipo, opcionesDelElemento) {
    if (tipo === 'payment') window.__TENTARE_PAYMENT_OPTS = opcionesDelElemento;
    var handlers = {};
    // Como Stripe de verdad: «overflow: 'never'» solo vale con maxRows 0; con otra cosa no hay botón.
    var disposicion = (tipo === 'expressCheckout' && opcionesDelElemento && opcionesDelElemento.layout) || {};
    var rechazada = disposicion.overflow === 'never' && disposicion.maxRows > 0;
    if (tipo === 'expressCheckout') {
      (window.__TENTARE_EXPRESS_OPCIONES = window.__TENTARE_EXPRESS_OPCIONES || []).push(opcionesDelElemento);
      window.__TENTARE_EXPRESS_PAGAR = function () {
        var fs = handlers['confirm'] || [];
        if (!fs.length) return false;
        fs.forEach(function (f) { f({ expressPaymentType: window.__TENTARE_EXPRESS_SOLO_GOOGLE ? 'google_pay' : 'apple_pay', paymentFailed: function () { window.__TENTARE_EXPRESS_FALLOS = (window.__TENTARE_EXPRESS_FALLOS || 0) + 1; } }); });
        return true;
      };
    }
    var el = {
      mount: function (target) {
        var node = typeof target === 'string' ? document.querySelector(target) : target;
        if (rechazada) {
          console.error("IntegrationError: \`overflow: 'never'\` is only supported when \`maxRows\` is 0");
          setTimeout(function () { (handlers['loaderror'] || []).forEach(function (f) { f({ elementType: 'expressCheckout', error: { type: 'invalid_request_error' } }); }); }, 50);
          return;
        }
        if (node) node.textContent = 'stripe-stub';
        var listo = tipo === 'expressCheckout'
          ? { elementType: 'expressCheckout', availablePaymentMethods: window.__TENTARE_EXPRESS_SOLO_GOOGLE ? { applePay: false, googlePay: true }
            : window.__TENTARE_EXPRESS ? { applePay: true, googlePay: !!window.__TENTARE_EXPRESS_GOOGLE } : undefined }
          : el;
        setTimeout(function () {
          // __TENTARE_EXPRESS_QUITADO: Stripe retira Apple Pay por el aviso de cambio, «antes» o «despues» de un ready que aún lo ofrece.
          var quitado = tipo === 'expressCheckout' && window.__TENTARE_EXPRESS_QUITADO;
          // __TENTARE_CARGA_FALLA: este formulario no llega a cargar (p. ej. su cobro ya está cancelado).
          if (tipo === 'payment' && window.__TENTARE_CARGA_FALLA > 0) {
            window.__TENTARE_CARGA_FALLA -= 1;
            (handlers['loaderror'] || []).forEach(function (f) { f({ elementType: 'payment', error: { type: 'invalid_request_error' } }); });
            return;
          }
          var quitar = function () { (handlers['availablepaymentmethodschange'] || []).forEach(function (f) { f({ elementType: 'expressCheckout', paymentMethods: undefined }); }); };
          if (quitado === 'antes') quitar();
          (handlers['ready'] || []).forEach(function (f) { f(listo); });
          if (quitado === 'despues') quitar();
          if (quitado) window.__TENTARE_EXPRESS_AVISADO = true;
          // __TENTARE_EXPRESS_TARDE: el aviso ready no ofrece nada y Apple Pay llega después, por el aviso de cambio.
          if (tipo === 'expressCheckout' && window.__TENTARE_EXPRESS_TARDE) (handlers['availablepaymentmethodschange'] || []).forEach(function (f) { f({ elementType: 'expressCheckout', paymentMethods: { applePay: { available: true } } }); });
          // La pantalla «Reserva» no deja pagar hasta que la tarjeta está entera: aquí, nada más montarse.
          if (tipo === 'payment') {
            window.__TENTARE_ELEGIR = function (elegido) {
              window.__TENTARE_ELEGIDO = elegido;
              (handlers['change'] || []).forEach(function (f) { f({ elementType: 'payment', complete: window.__TENTARE_TARJETA !== 'incompleta', value: { type: elegido } }); });
            };
            window.__TENTARE_ELEGIR(window.__TENTARE_PAGA_CON || 'card');
          }
        }, 50);
      },
      on: function (ev, fn) { (handlers[ev] = handlers[ev] || []).push(fn); return el; },
      off: function () { return el; },
      once: function (ev, fn) { return el.on(ev, fn); },
      update: function (o) { if (tipo === 'payment') window.__TENTARE_PAYMENT_OPTS = Object.assign({}, window.__TENTARE_PAYMENT_OPTS, o); return el; },
      destroy: function () {}, unmount: function () {},
      blur: function () {}, clear: function () {}, focus: function () {}, collapse: function () {},
    };
    return el;
  };
  return {
    elements: function (opciones) {
      // Los de Apple Pay (sin intento: llevan \`mode\`) aparte: los tests de siempre miran el del formulario de pago.
      if (opciones && opciones.mode) (window.__TENTARE_ELEMENTS_EXPRES = window.__TENTARE_ELEMENTS_EXPRES || []).push(opciones);
      else (window.__TENTARE_STRIPE_ELEMENTS = window.__TENTARE_STRIPE_ELEMENTS || []).push(opciones || null);
      // Lo que Stripe recuerda de este Elements: \`update\` mezcla, no quita lo que no se le manda.
      var vigentes = Object.assign({}, opciones);
      return {
        __vigentes: vigentes,
        create: mkElement,
        getElement: function () { return null; },
        update: function (o) { Object.assign(vigentes, o); },
        fetchUpdates: function () { return Promise.resolve({}); },
        submit: function () {
          if (window.__TENTARE_CARTERA_CANCELADA && window.__TENTARE_ELEGIDO === 'apple_pay') {
            return Promise.resolve({ error: { type: 'validation_error', message: 'Introduce los datos de tu tarjeta.' } });
          }
          return Promise.resolve({});
        },
        on: function () {},
      };
    },
    createToken: function () { return Promise.resolve({}); },
    // Cómo quedó un cobro ya creado: por defecto, sin pagar; __TENTARE_PI_ESTADO elige otro.
    retrievePaymentIntent: function () {
      var visto = { paymentIntent: { id: 'pi_stub', status: window.__TENTARE_PI_ESTADO || 'requires_payment_method' } };
      return new Promise(function (ok) { setTimeout(function () { ok(visto); }, window.__TENTARE_PI_TARDA || 0); });
    },
    createPaymentMethod: function () { return Promise.resolve({}); },
    confirmCardPayment: function () { return Promise.resolve({}); },
    confirmPayment: function (o) {
      window.__TENTARE_CONFIRM_LLAMADAS = (window.__TENTARE_CONFIRM_LLAMADAS || 0) + 1;
      (window.__TENTARE_CONFIRM_SECRETOS = window.__TENTARE_CONFIRM_SECRETOS || []).push((o && o.clientSecret) || null);
      window.__TENTARE_CONFIRM_USO_FUTURO = (o && o.elements && o.elements.__vigentes && o.elements.__vigentes.setupFutureUsage) || null;
      // El comportamiento lo elige cada test con window.__TENTARE_CONFIRM.
      var modo = window.__TENTARE_CONFIRM || 'succeeded';
      if (modo === 'throw') { throw new Error('IntegrationError simulado'); }
      if (modo === 'reject') { return Promise.reject(new Error('IntegrationError simulado')); }
      if (modo === 'pending') { return new Promise(function () {}); }  // NUNCA resuelve
      if (modo === 'card_error') {
        // La forma de un rechazo real: Stripe RESUELVE con { error }, no rechaza.
        return Promise.resolve({ error: {
          type: 'card_error', code: 'card_declined', decline_code: 'insufficient_funds',
          message: window.__TENTARE_CONFIRM_MENSAJE || 'Tu tarjeta no tiene fondos suficientes.',
        } });
      }
      if (modo === 'canceled') {
        return Promise.resolve({ error: {
          type: 'invalid_request_error', code: 'payment_intent_unexpected_state', message: 'Se ha producido un error de procesamiento.',
          payment_intent: { id: 'pi_stub', status: 'canceled' },
        } });
      }
      if (modo === 'integracion') {
        return Promise.resolve({ error: { type: 'invalid_request_error', message: 'The provided setup_future_usage (null) does not match the expected setup_future_usage (off_session).' } });
      }
      if (modo === 'ya-confirmado') {
        return Promise.resolve({ error: { type: 'invalid_request_error', code: 'payment_intent_unexpected_state', message: 'Se ha producido un error de procesamiento.' } });
      }
      if (modo === 'processing') {
        return Promise.resolve({ paymentIntent: { id: 'pi_stub', status: 'processing' } });
      }
      // 3DS: rechazada por el banco (error, el intento vuelve a pedir método) o cerrada sin terminar.
      if (modo === '3ds-rechazado') {
        return Promise.resolve({ error: {
          type: 'invalid_request_error', code: 'payment_intent_authentication_failure',
          message: 'No se ha podido verificar tu método de pago.',
          payment_intent: { id: 'pi_stub', status: 'requires_payment_method' },
        } });
      }
      if (modo === '3ds-abandonado') {
        return Promise.resolve({ paymentIntent: { id: 'pi_stub', status: 'requires_action' } });
      }
      if (modo === 'requires_payment_method') {
        return Promise.resolve({ paymentIntent: { id: 'pi_stub', status: 'requires_payment_method' } });
      }
      return Promise.resolve({ paymentIntent: { id: 'pi_stub', status: 'succeeded' } });
    },
    // El Checkout INCRUSTADO (ui_mode 'embedded_page'): react-stripe-js 6.x lo
    // crea con esto desde <EmbeddedCheckoutProvider>.
    createEmbeddedCheckoutPage: function (opciones) {
      var registro = {
        clientSecret: (opciones && opciones.clientSecret) || null,
        montado: false,
        onComplete: (opciones && opciones.onComplete) || null,
      };
      (window.__TENTARE_EMBEDDED = window.__TENTARE_EMBEDDED || []).push(registro);
      window.__TENTARE_EMBEDDED_COMPLETE = function () {
        var vivos = (window.__TENTARE_EMBEDDED || []).filter(function (e) { return e.montado && e.onComplete; });
        var ultimo = vivos[vivos.length - 1];
        if (!ultimo) return false;
        ultimo.onComplete();
        return true;
      };
      return Promise.resolve({
        mount: function (target) {
          var node = typeof target === 'string' ? document.querySelector(target) : target;
          if (node) node.textContent = 'stripe-checkout-stub';
          registro.montado = true;
        },
        unmount: function () { registro.montado = false; },
        destroy: function () { registro.montado = false; },
      });
    },
    registerAppInfo: function () {},
    _registerWrapper: function () {},
  };
};
`;
