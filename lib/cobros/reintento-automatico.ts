// ─────────────────────────────────────────────────────────────────────────────
// ¿Se va a cobrar sola esta deuda, y cuándo? Lo que dice la pantalla de Cobros
// («Se reintenta sola el martes 6 oct») tiene que ser lo que hace de verdad el
// cobro automático diario (`lib/inngest/dunning.ts`):
//   · pasa una vez al día (`PASADA_COBRO_AUTOMATICO_UTC`) y coge los PENDIENTE
//     con `proximo_reintento` vencido en ese momento: uno programado para
//     después de esa hora espera a la pasada del día siguiente;
//   · solo en estudios con Stripe conectado, y solo si Stripe deja cobrar a esa
//     cuenta y el estudio no está en modo de prueba: si no, la pasada lo salta;
//   · con la regla de cuota de siempre (`puedeIntentarCobro`, vía AUTOMATICO):
//     cuota congelada, cancelada sin «seguir reintentando» o marcada «sin
//     reintentos» → no se cobra sola;
//   · con el método que elegiría el cobro (`elegirMetodoCobro`, y cliente de
//     Stripe): sin tarjeta ni domiciliación de Stripe, la pasada lo salta cada día
//     sin contarlo;
//   · y una tarjeta caducada se intenta y falla: avanza hacia el impago.
// Un recibo con `proximo_reintento` que no cumple todo eso NO va al chip «Se
// reintenta solo»: se dice por qué no se cobrará solo.
//
// Puro (sin `@/`): se prueba con `node --test`.
// ─────────────────────────────────────────────────────────────────────────────

import { puedeIntentarCobro, type ReciboParaCobrar } from '../billing/cobro-permitido.ts';
import { elegirMetodoCobro } from '../billing/metodo-cobro.ts';
import { caducaAntesDe } from '../billing/tarjeta-caducidad.ts';
import { PASADA_COBRO_AUTOMATICO_UTC } from '../billing/dunning.ts';

const DIA_MS = 86_400_000;

/** El primer momento de pasada del cobro automático en o después de `desde`. */
export function primeraPasadaDesde(desde: Date): Date {
  const { hora, minuto } = PASADA_COBRO_AUTOMATICO_UTC;
  const mismoDia = Date.UTC(desde.getUTCFullYear(), desde.getUTCMonth(), desde.getUTCDate(), hora, minuto, 0, 0);
  return new Date(desde.getTime() <= mismoDia ? mismoDia : mismoDia + DIA_MS);
}

/**
 * La pasada que cogerá un recibo con este `proximo_reintento`. Si ya venció y hoy
 * ya pasó la pasada (la de hoy no lo cogió: sin método, un pago online abierto…),
 * la siguiente.
 */
export function pasadaQueLoCoge(proximoReintento: Date, ahora: Date): Date {
  return primeraPasadaDesde(proximoReintento.getTime() > ahora.getTime() ? proximoReintento : ahora);
}

/** Lo que la pantalla necesita de la clienta para saber con qué se le cobraría. */
export interface PagoGuardadoDeLaClienta {
  /** Sin cliente de Stripe no hay cobro sin ella delante (`cobrarReciboOffSession`). */
  stripeCustomerId?: string | null;
  metodoPagoPreferido?: string | null;
  stripePaymentMethodId?: string | null;
  sepaPaymentMethodId?: string | null;
  sepaMandateId?: string | null;
  tarjetaExpMes?: number | null;
  tarjetaExpAnio?: number | null;
}

/**
 * Lo que contesta `/api/cobros/cobro-automatico`: lo mismo que mira la pasada antes de cobrar. `SIN_ACCESO` es que
 * Stripe contesta y nos niega esa cuenta; `SIN_RESPUESTA`, que no contesta o no se ha podido mirar (suele ser pasajero).
 */
export type CobroDelEstudio = 'PUEDE' | 'NO_PUEDE' | 'SIN_ACCESO' | 'EN_PRUEBA' | 'SIN_RESPUESTA';

/**
 * El estudio no puede cobrar ahora con lo guardado, sea quien sea el cliente. Sin respuesta (o sin haber preguntado
 * todavía) NO es un «no»: lo programado sigue programado, y decir que no se cobrará llevaría a cobrarlo dos veces.
 */
export function estudioNoPuedeCobrar(c: CobroDelEstudio | null | undefined): c is 'NO_PUEDE' | 'SIN_ACCESO' | 'EN_PRUEBA' {
  return c === 'NO_PUEDE' || c === 'SIN_ACCESO' || c === 'EN_PRUEBA';
}

export type ReintentoAutomatico =
  /** Lo cobra la pasada de `cuando`, con su tarjeta o por domiciliación (Stripe). */
  | { tipo: 'SE_COBRA_SOLO'; cuando: Date; metodo: 'TARJETA' | 'SEPA' }
  /** Tiene un reintento programado pero no se cobrará solo (o fallará): el porqué. */
  | { tipo: 'NO_SE_COBRA_SOLO'; motivo: string }
  /** No se han podido leer sus datos de pago: no se afirma nada. */
  | { tipo: 'NO_SE_SABE' };

export function reintentoAutomatico(p: {
  recibo: ReciboParaCobrar & { confirmacionPendienteDesde?: string | null };
  /** La cuota del recibo, o `null` si no tiene (matrícula, venta suelta…). */
  cuota: { estado: string } | null;
  estudioConStripe: boolean;
  /** Si la pasada puede cobrar en este estudio. Sin él, aún no se sabe. */
  cobroDelEstudio?: CobroDelEstudio | null;
  /** `null` si sus datos de pago no se han podido leer (o no los ve este rol). */
  clienta: PagoGuardadoDeLaClienta | null;
  ahora: Date;
}): ReintentoAutomatico | null {
  const { recibo, cuota, clienta, ahora } = p;
  if (recibo.confirmacionPendienteDesde && recibo.estado === 'PENDIENTE') {
    // Sin la cuenta no se puede saber si se cobró: se resuelve al reconectarla, no a mano.
    if (!p.estudioConStripe) {
      return { tipo: 'NO_SE_COBRA_SOLO', motivo: 'Pago con tarjeta sin confirmar y Stripe desconectado. Vuelve a conectar la misma cuenta de Stripe para resolverlo; si no puedes, escríbenos.' };
    }
    if (p.cobroDelEstudio === 'SIN_ACCESO') {
      return { tipo: 'NO_SE_COBRA_SOLO', motivo: 'Pago con tarjeta sin confirmar. Mientras no podamos acceder a la cuenta de Stripe del estudio, no se puede saber si se cobró.' };
    }
    return { tipo: 'NO_SE_COBRA_SOLO', motivo: 'Pendiente de confirmar: su banco pide que confirme el pago en la app. No se reintenta solo.' };
  }
  if (!recibo.proximoReintento) return null;

  const permitido = puedeIntentarCobro(recibo, cuota, 'AUTOMATICO');
  if (!permitido.ok) {
    switch (permitido.motivo) {
      case 'CUOTA_PAUSADA': return { tipo: 'NO_SE_COBRA_SOLO', motivo: 'No se cobrará solo mientras su cuota esté congelada.' };
      case 'CUOTA_CANCELADA': return { tipo: 'NO_SE_COBRA_SOLO', motivo: 'No se cobrará solo: su cuota está cancelada.' };
      case 'SIN_REINTENTOS': return { tipo: 'NO_SE_COBRA_SOLO', motivo: 'No se cobrará solo: al cancelar su cuota se decidió no reintentarlo.' };
      default: return { tipo: 'NO_SE_COBRA_SOLO', motivo: 'No se cobrará solo.' };
    }
  }
  if (!p.estudioConStripe) {
    return { tipo: 'NO_SE_COBRA_SOLO', motivo: 'No se cobrará solo: el estudio no tiene conectados los cobros con tarjeta.' };
  }
  if (!clienta) return { tipo: 'NO_SE_SABE' };

  const metodo = elegirMetodoCobro({
    metodo_pago_preferido: clienta.metodoPagoPreferido ?? null,
    stripe_payment_method_id: clienta.stripePaymentMethodId ?? null,
    sepa_payment_method_id: clienta.sepaPaymentMethodId ?? null,
    sepa_mandate_id: clienta.sepaMandateId ?? null,
  });
  if (!metodo.ok || !clienta.stripeCustomerId) {
    return { tipo: 'NO_SE_COBRA_SOLO', motivo: 'No se cobrará solo: no tiene tarjeta ni domiciliación guardadas.' };
  }
  const cuando = pasadaQueLoCoge(new Date(recibo.proximoReintento), ahora);
  if (metodo.metodo === 'TARJETA'
      && caducaAntesDe({ expMes: clienta.tarjetaExpMes ?? null, expAnio: clienta.tarjetaExpAnio ?? null }, cuando)) {
    return { tipo: 'NO_SE_COBRA_SOLO', motivo: 'Se intentará con su tarjeta, pero está caducada: fallará. Pídele una nueva.' };
  }
  // Va detrás de lo que depende de la clienta: eso hay que arreglarlo igual, pueda cobrar el estudio o no.
  if (estudioNoPuedeCobrar(p.cobroDelEstudio)) {
    // Se dice también que se cobrará al arreglarlo: quien lo cobre a mano tiene que marcarlo.
    const despues = new Date(recibo.proximoReintento).getTime() <= ahora.getTime() ? 'a la mañana siguiente' : 'cuando le toque';
    const motivo = {
      EN_PRUEBA: `No se cobrará solo mientras los cobros estén en modo de prueba. Al quitarlo, se cobrará ${despues}.`,
      NO_PUEDE: `No se cobrará solo mientras Stripe no deje cobrar a la cuenta del estudio. Cuando se resuelva, se cobrará ${despues}.`,
      // «Volverá a intentarse» y no «se cobrará»: si se conecta otra cuenta, las tarjetas guardadas en esta no sirven.
      SIN_ACCESO: `No se cobrará solo mientras no podamos acceder a la cuenta de Stripe del estudio. Al recuperar el acceso, volverá a intentarse ${despues}.`,
    }[p.cobroDelEstudio];
    return { tipo: 'NO_SE_COBRA_SOLO', motivo };
  }
  return { tipo: 'SE_COBRA_SOLO', cuando, metodo: metodo.metodo };
}
