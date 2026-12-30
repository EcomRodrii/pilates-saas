// I-079: un adeudo SEPA ya cobrado que el banco devuelve llega como disputa. Stripe no reintenta, la factura sigue
// «pagada» y la suscripción activa, así que alguien de Tentare tiene que enterarse. Solo avisa: no suspende el
// estudio, no toca facturas ni la suscripción.
import * as Sentry from '@sentry/nextjs';
import { Resend } from 'resend';
import type Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import { escaparHtml } from '../emails/html.ts';
import { claveWebhook, reclamarWebhookEventSeguro } from '../webhook-idempotencia.ts';
import { facturaDePaymentIntent } from './libro/servidor.ts';

export interface AvisoSepa { clave: string; asunto: string; lineas: string[] }
export type EnviarAvisoSepa = (aviso: AvisoSepa) => Promise<{ ok: boolean }>;

export const esDisputa = (tipo: string) => tipo === 'charge.dispute.created' || tipo === 'charge.dispute.closed';

// Resend recuerda la clave de idempotencia 24 h: pasado ese margen un reenvío podría duplicar el correo.
const VENTANA_REENVIO_MS = 23 * 3600_000;
// Los marcadores completados se purgan a los 30 días: de una disputa más vieja no se sabe si ya se avisó.
const PURGA_MARCADORES_MS = 29 * 86_400_000;

async function leerMarcador(admin: SupabaseClient, clave: string): Promise<{ estado: string; recibido_en: string }> {
  const { data, error } = await admin.from('webhook_events').select('estado, recibido_en').eq('id', clave).maybeSingle();
  if (error || !data) throw new Error(`leer marcador ${clave}: ${error?.message ?? 'no existe'}`);
  return data as { estado: string; recibido_en: string };
}

export async function marcadorCompletado(admin: SupabaseClient, clave: string): Promise<boolean> {
  return (await leerMarcador(admin, clave)).estado === 'completado';
}

/** A diferencia de `marcarWebhookProcesado`/`fallarWebhookEvent`, lanza si la base no lo ha escrito. */
export async function fijarMarcador(
  admin: SupabaseClient, clave: string, cambios: { estado: 'completado' | 'fallido'; tipo?: string },
): Promise<void> {
  let q = admin.from('webhook_events').update(cambios).eq('id', clave);
  // Soltar no puede deshacer un «completado» que escribiera otro entretanto.
  if (cambios.estado === 'fallido') q = q.eq('estado', 'procesando');
  const { data, error } = await q.select('id');
  if (error || !data?.length) throw new Error(`marcador ${clave} sin guardar: ${error?.message ?? 'ninguna fila'}`);
}

const idDe = (x: string | { id: string } | null | undefined) => (typeof x === 'string' ? x : x?.id ?? null);

async function enviarPorCorreo(aviso: AvisoSepa): Promise<{ ok: boolean }> {
  const apiKey = process.env.RESEND_API_KEY;
  // Sin correo configurado no se ha avisado: nunca se da por hecho.
  if (!apiKey || apiKey.startsWith('re_XXXX')) return { ok: false };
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
 * Termina sin error solo si el aviso consta como enviado o queda registrado para conciliarlo a mano
 * (`webhook_events`, tipo `sepa-devuelto-conciliar`, que la purga no borra). En cualquier otro caso lanza —correo
 * caído, otra entrega en vuelo, marcador que no se puede leer o escribir— para que Stripe reciba 500 y reintente.
 */
export async function avisarSepaDevuelto(
  admin: SupabaseClient, stripe: Stripe, dispute: Stripe.Dispute, enviar: EnviarAvisoSepa = enviarPorCorreo,
  ahora: number = Date.now(),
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

  const clave = claveWebhook('billing', `sepa-devuelto:${dispute.id}`);
  const mia = await reclamarWebhookEventSeguro(admin, clave, 'sepa-devuelto');
  if (mia === null) throw new Error(`aviso de SEPA devuelto: no se puede reclamar ${clave}`);
  const marcador = await leerMarcador(admin, clave);
  if (!mia) {
    if (marcador.estado === 'completado') return;
    throw new Error(`aviso de SEPA devuelto sin terminar en otra entrega (${dispute.id})`);
  }

  const extra = { disputeId: dispute.id, facturaId, clienteStripe: cliente, centimos: dispute.amount };
  const primerIntento = Date.parse(marcador.recibido_en);
  if (ahora - primerIntento > VENTANA_REENVIO_MS || ahora - dispute.created * 1000 > PURGA_MARCADORES_MS) {
    Sentry.captureMessage('[billing webhook] recibo SEPA devuelto: no consta si se avisó, conciliar a mano', {
      level: 'error', tags: { area: 'cobros', tipo: 'sepa-devuelto-conciliar' }, extra,
    });
    await fijarMarcador(admin, clave, { estado: 'fallido', tipo: 'sepa-devuelto-conciliar' });
    return;
  }

  Sentry.captureMessage('[billing webhook] recibo SEPA devuelto después de cobrado', {
    level: 'error', tags: { area: 'cobros', tipo: 'sepa-devuelto' }, extra,
  });
  let enviado = false;
  try {
    enviado = (await enviar({
      clave: `sepa-devuelto/${dispute.id}`,
      asunto: `[Cobros] Recibo SEPA devuelto: ${importe}`,
      lineas: [
        `El banco ha devuelto un recibo SEPA ya cobrado: ${importe} de ${quien}.`,
        `Factura de Stripe ${facturaId} · devolución ${dispute.id}.`,
        'No se ha cambiado nada: el estudio sigue activo, la factura figura como pagada en Stripe y Stripe no lo reintenta. Hay que revisarlo a mano.',
      ],
    })).ok;
  } catch (err) {
    Sentry.captureException(err, { tags: { area: 'cobros', tipo: 'sepa-devuelto' }, extra });
  }
  if (!enviado) {
    await fijarMarcador(admin, clave, { estado: 'fallido' });
    throw new Error(`aviso de SEPA devuelto sin enviar (${dispute.id})`);
  }
  // Si esto falla, el reintento reenvía con la misma clave: dentro de la ventana Resend no lo duplica.
  await fijarMarcador(admin, clave, { estado: 'completado' });
}
