'use client';

// Arrancar un cobro desde la app de la alumna.
//
// ⚠️ NO decide importes. Manda `planId` y el servidor resuelve el precio con
// `Number(plan.precio)` leyendo `planes_tarifa`
// (`app/api/public/checkout-embebido/route.ts`), exigiendo `plan.activo` y sin
// aceptar jamás una cantidad del cliente. Lo que se enseña en `/comprar` sale
// de esa misma fila, así que UI y cobro no pueden divergir.
//
// ⚠️ Tampoco reescribe Stripe: esta función solo pide el `clientSecret` que la
// ruta ya sabe emitir —con su clave de idempotencia, su descuento y su
// `setup_future_usage`— y se lo entrega a `CheckoutEmbebido`, el mismo
// componente que usa `/reservar`.

import { fetchConCondiciones } from '@/lib/student/condiciones-pendientes';
import { portalAuthHeader } from '@/lib/student/api-publica';
import { avisarFaltanPreguntas } from '@/lib/student/preguntas-alta';
import { leerComprobacion, type ComprobacionCodigo } from '@/lib/billing/comprobacion-codigo';
import { paginaDeStripeAnterior, recordarPaginaDeStripe } from '@/lib/billing/pagina-de-stripe-abierta';
import { piDeClientSecret } from '@/lib/billing/estado-pago-publico';

export type InicioCobro =
  | {
      ok: true;
      clientSecret: string;
      /**
       * Lo que se va a cobrar DE VERDAD, dicho por el servidor.
       *
       * ⚠️ No se calcula aquí, y es deliberado. El descuento lo resuelve el
       * servidor y un código que ya no valga se IGNORA en silencio, así que
       * cualquier resta hecha en el cliente puede divergir del cargo. Este es
       * el importe con el que se creó el PaymentIntent: enseñar ESTE es la
       * única forma de que el precio mostrado sea el precio cobrado.
       */
      importe: number;
      /** Frase del cobro proporcional del primer mes, o null. */
      cuotaFrase?: string | null;
      /** Cuánto se ha descontado. 0 = ninguno (o el código no valía). */
      descuento: number;
      /** `false` con un código que el servidor no pudo aplicar. */
      codigoAplicado: boolean;
      /** Por qué no se aplicó el código escrito («ya ha caducado»…). `null` si entró o no había código. */
      motivoCodigo: string | null;
      /**
       * P-1 (auditoría 26ª pasada): cuánto de `importe` es matrícula de
       * alta — 0 si no aplica (no es su primer plan, o el plan no la tiene).
       * Va INCLUIDA en `importe` (un solo cargo); esto es solo para poder
       * desglosarla en pantalla.
       */
      matricula: number;
      /** El TOTAL del cargo (importe + matrícula), dicho por el servidor: lo que va en el botón de pagar. */
      total: number;
      /** P16: la sesión para enseñar sus tarjetas guardadas (y la casilla para guardar). Solo en la app. */
      customerSessionClientSecret: string | null;
    }
  | { ok: false; error: string; sesionCaducada?: boolean; segundoPaso?: boolean; cuotaCompleta?: true; sinReintento?: true; noDisponible?: true };

export type { ComprobacionCodigo };

/**
 * Comprueba un código con el servidor.
 *
 * ⚠️ Se manda el `socioId` con el Bearer: sin él, el servidor da por hecho que
 * quien pregunta es una clienta nueva, y un código «solo para nuevas» se
 * confirmaría con descuento a una socia de siempre… a la que luego se le
 * cobraría el precio entero. El servidor NO usa ese id: deriva la socia del
 * token (401 si la sesión caducó) y aplica la regla con la misma función que el
 * cobro.
 */
export async function comprobarCodigo(
  studioId: string, codigo: string, subtotal: number, socioId: string | null,
): Promise<ComprobacionCodigo> {
  try {
    const res = await fetch('/api/public/validar-codigo-descuento', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await portalAuthHeader()) },
      body: JSON.stringify({ studioId, codigo, subtotal, socioId }),
    });
    return leerComprobacion(res.status, await res.json().catch(() => null));
  } catch {
    return { ok: false, motivo: 'No hemos podido comprobar el código. Revisa tu conexión.', sinRespuesta: true };
  }
}

/** Lo que se enseña cuando el estudio ha dejado de vender lo que ella estaba mirando. Puede tener pagado uno de antes: se le dice dónde verlo. */
const SI_YA_LO_PAGO = 'Si ya lo habías pagado, míralo en Mis membresías.';
export const YA_NO_SE_VENDE = `Ya no está disponible. ${SI_YA_LO_PAGO}`;
const RECHAZADO_YA_NO_SE_VENDE = `Ya no está disponible. En este intento no se te ha cobrado nada. ${SI_YA_LO_PAGO}`;

/** `false` solo si el servidor dice que ya no se vende. Sin red o sin respuesta, `null`: no se afirma nada y decide el cobro. */
export async function sigueALaVenta(studioId: string, planId: string): Promise<boolean | null> {
  try {
    const res = await fetch(`/api/public/venta-plan?studioId=${encodeURIComponent(studioId)}&planId=${encodeURIComponent(planId)}`, { cache: 'no-store' });
    const c = res.ok ? (await res.json().catch(() => null)) as { aLaVenta?: unknown } | null : null;
    return typeof c?.aLaVenta === 'boolean' ? c.aLaVenta : null;
  } catch {
    return null;
  }
}

/**
 * Pide el `clientSecret` para cobrar un plan.
 *
 * Nunca lanza: cualquier fallo se traduce a un estado que la pantalla sabe
 * pintar. Si lanzara, la hoja de compra se quedaría en «Preparando el pago…»
 * para siempre, que es la peor pantalla posible cuando hay dinero de por medio.
 */
export async function iniciarCompra(
  studioId: string,
  planId: string,
  socioId: string | null,
  /** El código que la alumna ha escrito, si escribió alguno. */
  codigoDescuento?: string | null,
  /** El cobro anterior que Stripe dio por cerrado: con él el servidor mira si ya se pagó por otro lado. */
  pagoAnterior?: string | null,
  /** Ha marcado que acepta las condiciones y la privacidad del estudio. El servidor lo exige si las ha escrito él. */
  aceptaCondiciones = false,
): Promise<InicioCobro> {
  try {
    const auth = await portalAuthHeader();
    const res = await fetchConCondiciones('/api/public/checkout-embebido', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth },
      // Solo identificadores y el TEXTO del código. Ni el importe ni el
      // descuento viajan desde aquí: los dos los resuelve el servidor.
      body: JSON.stringify({ studioId, planId, socioId, codigoDescuento: codigoDescuento || undefined, pagoAnterior: pagoAnterior || undefined, aceptaCondiciones,
        // Aquí se llega sin formulario en pantalla: si dejó esta compra a medias en su banco, ya no puede terminarla.
        abandonaPagoAnterior: true,
        // Salió a pagarla con Bizum y ha vuelto: esa página se cierra antes de cobrar con tarjeta.
        paginaDeStripeAnterior: paginaDeStripeAnterior(planId) }),
    });

    const cuerpo = (await res.json().catch(() => null)) as {
      clientSecret?: string; error?: string; codigo?: string; espera?: boolean;
      importe?: number; descuento?: number; codigoAplicado?: boolean; matricula?: number; total?: number;
      customerSessionClientSecret?: string; motivoCodigo?: string; cuotaFrase?: string; sinReintento?: boolean;
    } | null;

    if (res.status === 401) {
      if (cuerpo?.codigo === 'doble_factor_requerido') {
        return { ok: false, segundoPaso: true, error: 'Falta el segundo paso de la verificación. En este intento no se te ha cobrado nada.' };
      }
      return { ok: false, sesionCaducada: true, error: 'Tu sesión ha caducado. Vuelve a entrar: en este intento no se te ha cobrado nada.' };
    }

    if (!res.ok) {
      // Le faltan las preguntas del estudio: se le abren encima, y la hoja
      // cuenta por qué no se ha podido seguir.
      if (cuerpo?.codigo === 'faltan-preguntas') avisarFaltanPreguntas();
      // La casilla no ha llegado a enseñarse (la app se abrió antes de que el estudio escribiera sus condiciones):
      // «Intentar de nuevo» daría lo mismo; hay que volver a cargarla.
      if (cuerpo?.codigo === 'acepta-condiciones') {
        return { ok: false, sinReintento: true, error: 'Tu estudio ha actualizado sus condiciones. Cierra la app y vuelve a abrirla para leerlas y aceptarlas. En este intento no se te ha cobrado nada.' };
      }
      // El texto del servidor es el bueno: distingue «plan no disponible» de
      // «el estudio no tiene Stripe conectado», y ese matiz importa.
      return {
        ok: false, error: cuerpo?.error ?? 'No hemos podido iniciar el pago. Inténtalo de nuevo.',
        // Cuota completa Y lista de espera con avisos activos (lo dice el servidor): solo entonces se ofrece apuntarse. Con los
        // avisos apagados no se promete un aviso que no va a salir.
        ...(res.status === 409 && cuerpo?.codigo === 'CUPO_ALTAS_LLENO' && cuerpo.espera === true ? { cuotaCompleta: true as const } : {}),
        // Ya pagada o pagándose: «Intentar de nuevo» abriría otra compra en cuanto la primera se entregue.
        ...(res.status === 409 && (cuerpo?.codigo === 'ya-pagado' || cuerpo?.sinReintento === true) ? { sinReintento: true as const } : {}),
        // Se ha dejado de vender con la tienda ya abierta: repetir daría lo mismo y lo que enseña la tienda está atrasado.
        ...(res.status === 409 && cuerpo?.codigo === 'plan-no-disponible' ? { error: RECHAZADO_YA_NO_SE_VENDE, sinReintento: true as const, noDisponible: true as const } : {}),
      };
    }
    if (!cuerpo?.clientSecret) {
      return { ok: false, error: 'No hemos podido iniciar el pago. En este intento no se te ha cobrado nada.' };
    }
    const importe = typeof cuerpo.importe === 'number' ? cuerpo.importe : NaN;
    const matricula = typeof cuerpo.matricula === 'number' ? cuerpo.matricula : 0;
    return {
      ok: true,
      clientSecret: cuerpo.clientSecret,
      // Un servidor viejo no lo manda: entonces es importe + matrícula (un solo cargo).
      total: typeof cuerpo.total === 'number' ? cuerpo.total : importe + matricula,
      customerSessionClientSecret: typeof cuerpo.customerSessionClientSecret === 'string' ? cuerpo.customerSessionClientSecret : null,
      // Si un servidor viejo no los manda, se cae al precio del plan: es lo
      // que se enseñaba antes, así que no empeora nada.
      importe: typeof cuerpo.importe === 'number' ? cuerpo.importe : NaN,
      descuento: typeof cuerpo.descuento === 'number' ? cuerpo.descuento : 0,
      codigoAplicado: cuerpo.codigoAplicado === true,
      // Por qué no entró el código, si no entró (el servidor lo dice con la misma regla que el cobro).
      motivoCodigo: typeof cuerpo.motivoCodigo === 'string' ? cuerpo.motivoCodigo : null,
      matricula: typeof cuerpo.matricula === 'number' ? cuerpo.matricula : 0,
      // Cobro proporcional: qué paga hoy, por qué y cuándo es lo siguiente (del servidor).
      cuotaFrase: typeof cuerpo.cuotaFrase === 'string' ? cuerpo.cuotaFrase : null,
    };
  } catch {
    return { ok: false, error: 'No hemos podido iniciar el pago. Comprueba tu conexión: en este intento no se te ha cobrado nada.' };
  }
}

/**
 * Bizum: fuera del Payment Element embebido a propósito, igual que en el
 * widget (`comprarConBizum`, `lib/widget/usar-datos-widget.ts`) — Bizum es un
 * método con redirect y `iniciarCompra` crea su PaymentIntent con
 * `allow_redirects: 'never'`. Reutiliza `/api/stripe/checkout` (el mismo
 * endpoint que ya usa `handleContratarPlan` en `/reservar`) y REDIRIGE a la
 * página hospedada de Stripe en vez de devolver un `clientSecret`.
 *
 * Nunca lanza, por el mismo motivo que `iniciarCompra`: un error se traduce a
 * un mensaje, nunca a una promesa rota que deje el botón colgado.
 */
export async function comprarConBizum(
  studioId: string,
  planId: string,
  socioId: string | null,
  socioEmail: string | null,
  codigoDescuento?: string | null,
  aceptaCondiciones?: boolean,
  /** El total que la pantalla está enseñando: si el servidor calcula otro, no abre el pago. */
  totalMostradoCentimos?: number,
  /** El cobro con tarjeta que hay en la hoja: se cierra antes de abrir el de Bizum, que es otro. */
  pagoAnterior?: string,
): Promise<{ ok: true } | { ok: false; error: string; totalCentimos?: number; yaPagado?: true; noDisponible?: true }> {
  try {
    const auth = await portalAuthHeader();
    const res = await fetchConCondiciones('/api/stripe/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth },
      body: JSON.stringify({
        studioId, planId, socioId, socioEmail, bizum: true,
        // ⚠️ Sin `origen`, `urlsDeRetorno` cae a la regla genérica y devuelve a
        // la alumna al ESCAPARATE público (`/reservar/<slug>?compra=ok`) en vez
        // de a «Mis bonos», que es la pantalla que comprueba que el bono llegó.
        // Su hermano `pagarReciboConBizum` (lib/student/pagos-acciones.ts) sí lo
        // manda desde el primer día.
        origen: 'portal',
        codigoDescuento: codigoDescuento || undefined,
        aceptaCondiciones,
        totalMostradoCentimos,
        ...(pagoAnterior ? { pagoAnterior, abandonaPagoAnterior: true } : {}),
        paginaDeStripeAnterior: paginaDeStripeAnterior(planId),
      }),
    });
    if (res.status === 401) {
      return { ok: false, error: 'Tu sesión ha caducado. Vuelve a entrar: en este intento no se te ha cobrado nada.' };
    }
    const cuerpo = (await res.json().catch(() => null)) as { url?: string; paginaDeStripe?: string; error?: string; codigo?: string; pi?: string; totalCentimos?: number } | null;
    if (cuerpo?.codigo === 'faltan-preguntas') avisarFaltanPreguntas();
    if (res.status === 409 && cuerpo?.codigo === 'plan-no-disponible') return { ok: false, error: RECHAZADO_YA_NO_SE_VENDE, noDisponible: true };
    if (!res.ok || !cuerpo?.url) {
      // El de tarjeta de esta hoja ya está hecho (o haciéndose): a esperar su compra, no a pagar otra vez.
      const yaPagado = cuerpo?.codigo === 'pago-en-curso' && !!cuerpo.pi && cuerpo.pi === piDeClientSecret(pagoAnterior);
      const totalCentimos = cuerpo?.codigo === 'total-cambiado' && typeof cuerpo.totalCentimos === 'number' ? cuerpo.totalCentimos : undefined;
      return { ok: false, error: cuerpo?.error ?? 'No hemos podido iniciar el pago. Inténtalo de nuevo.', ...(totalCentimos !== undefined ? { totalCentimos } : {}), ...(yaPagado ? { yaPagado } : {}) };
    }
    recordarPaginaDeStripe(planId, cuerpo.paginaDeStripe);
    // Escapa de cualquier contenedor hacia la ventana de nivel superior real
    // — mismo criterio que `handleContratarPlan`/`comprarConBizum` del widget.
    (window.top ?? window).location.href = cuerpo.url;
    return { ok: true };
  } catch {
    return { ok: false, error: 'No hemos podido iniciar el pago. Comprueba tu conexión: en este intento no se te ha cobrado nada.' };
  }
}

/**
 * La clave publicable de Stripe, validada.
 *
 * Se valida la FORMA (`pk_`) y no solo que exista: una variable mal puesta —una
 * clave secreta pegada aquí por error, por ejemplo— haría fallar el montaje de
 * Stripe en el navegador con un error que la alumna no puede interpretar. Mejor
 * detectarlo antes y no ofrecer el pago.
 */
export function clavePublicableStripe(): string | null {
  const k = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
  return typeof k === 'string' && k.startsWith('pk_') ? k : null;
}


/** Resultado de apuntarse a la lista de espera de una cuota completa. Nunca lanza. */
export type ResultadoEspera =
  | { ok: true; posicion: number; nueva: boolean }
  | { ok: false; error: string; sesionCaducada?: boolean };

export async function apuntarseEnListaDeEspera(studioId: string, planId: string): Promise<ResultadoEspera> {
  try {
    const res = await fetch('/api/public/cuota-espera', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await portalAuthHeader()) },
      // Solo el estudio y la cuota: la socia sale del token en el servidor.
      body: JSON.stringify({ studioId, planId }),
    });
    const cuerpo = (await res.json().catch(() => null)) as { ok?: boolean; posicion?: number; nueva?: boolean; error?: string } | null;
    if (res.status === 401) return { ok: false, sesionCaducada: true, error: 'Tu sesión ha caducado. Vuelve a entrar.' };
    if (res.ok && cuerpo?.ok && typeof cuerpo.posicion === 'number') return { ok: true, posicion: cuerpo.posicion, nueva: cuerpo.nueva !== false };
    return { ok: false, error: cuerpo?.error ?? 'No hemos podido apuntarte a la lista. Inténtalo de nuevo.' };
  } catch {
    return { ok: false, error: 'No hemos podido apuntarte a la lista. Comprueba tu conexión.' };
  }
}
