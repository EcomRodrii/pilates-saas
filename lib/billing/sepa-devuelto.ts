// I-079: un adeudo SEPA ya cobrado que el banco devuelve llega como disputa. Stripe no reintenta, la factura sigue
// «pagada» y la suscripción activa, así que alguien de Tentare tiene que enterarse. Solo avisa: no suspende el
// estudio, no toca facturas ni la suscripción.
import * as Sentry from '@sentry/nextjs';
import { Resend } from 'resend';
import type Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import { escaparHtml } from '../emails/html.ts';
import { avisarRespaldoUnaVez } from './impagos/respaldo.ts';
import { facturaDePaymentIntent } from './libro/servidor.ts';

export interface AvisoSepa { clave: string; asunto: string; lineas: string[] }
export type EnviarAvisoSepa = (aviso: AvisoSepa) => Promise<{ ok: boolean }>;

export const esDisputa = (tipo: string) => tipo === 'charge.dispute.created' || tipo === 'charge.dispute.closed';

const idDe = (x: string | { id: string } | null | undefined) => (typeof x === 'string' ? x : x?.id ?? null);

async function enviarPorCorreo(aviso: AvisoSepa): Promise<{ ok: boolean }> {
  const apiKey = process.env.RESEND_API_KEY;
  // Sin correo configurado queda el aviso de Sentry: reintentar no lo arreglaría.
  if (!apiKey || apiKey.startsWith('re_XXXX')) return { ok: true };
  const { error } = await new Resend(apiKey).emails.send({
    from: process.env.RESEND_FROM || 'Tentare <onboarding@resend.dev>',
    to: ['soporte@tentare.app'],
    subject: aviso.asunto,
    html: aviso.lineas.map((l) => `<p>${escaparHtml(l)}</p>`).join(''),
  }, { idempotencyKey: aviso.clave });
  if (error) console.error('[billing] aviso de SEPA devuelto:', error.message);
  return { ok: !error };
}

/**
 * Lanza si el correo no sale: el webhook contesta 500 y Stripe lo reintenta. Una sola vez por devolución, llegue como
 * `created`, `closed` o repetida.
 */
export async function avisarSepaDevuelto(
  admin: SupabaseClient, stripe: Stripe, dispute: Stripe.Dispute, enviar: EnviarAvisoSepa = enviarPorCorreo,
): Promise<void> {
  if (dispute.status === 'won' || dispute.status.startsWith('warning_')) return;
  const cargoId = idDe(dispute.charge);
  const pagoId = idDe(dispute.payment_intent);
  if (!cargoId || !pagoId) return;
  const cargo = await stripe.charges.retrieve(cargoId);
  if (cargo.payment_method_details?.type !== 'sepa_debit') return;
  const facturaId = await facturaDePaymentIntent(stripe, pagoId);
  if (!facturaId) return; // no es de una suscripción (un pack de consultas tiene su propio camino)

  const cliente = idDe(cargo.customer);
  let quien = `cliente de Stripe ${cliente ?? 'desconocido'}`;
  if (cliente) {
    for (const tabla of ['studios', 'cadenas'] as const) {
      const { data, error } = await admin.from(tabla).select('id, nombre').eq('stripe_customer_id', cliente).limit(1);
      if (error) throw new Error(`leer ${tabla}: ${error.message}`);
      if (data?.[0]) { quien = `${data[0].nombre} (${tabla === 'studios' ? 'estudio' : 'cadena'} ${data[0].id})`; break; }
    }
  }
  const importe = `${(dispute.amount / 100).toFixed(2).replace('.', ',')} ${dispute.currency.toUpperCase()}`;

  let fallo = false;
  await avisarRespaldoUnaVez(admin, dispute.id, 'sepa-devuelto', async () => {
    Sentry.captureMessage('[billing webhook] recibo SEPA devuelto después de cobrado', {
      level: 'error', tags: { area: 'cobros', tipo: 'sepa-devuelto' },
      extra: { disputeId: dispute.id, facturaId, clienteStripe: cliente, centimos: dispute.amount },
    });
    const r = await enviar({
      clave: `sepa-devuelto/${dispute.id}`,
      asunto: `[Cobros] Recibo SEPA devuelto: ${importe}`,
      lineas: [
        `El banco ha devuelto un recibo SEPA ya cobrado: ${importe} de ${quien}.`,
        `Factura de Stripe ${facturaId} · devolución ${dispute.id}.`,
        'No se ha cambiado nada: el estudio sigue activo, la factura figura como pagada en Stripe y Stripe no lo reintenta. Hay que revisarlo a mano.',
      ],
    });
    fallo = !r.ok;
    return r;
  });
  if (fallo) throw new Error(`aviso de SEPA devuelto sin enviar (${dispute.id})`);
}
