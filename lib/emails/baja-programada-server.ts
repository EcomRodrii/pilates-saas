import { Resend } from 'resend';
import * as Sentry from '@sentry/nextjs';
import type Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import { avisarBajaProgramada } from '@/lib/billing/aviso-baja';
import { isoDe, leerSuscripcion, type SuscripcionStripe } from '@/lib/billing/mi-suscripcion/operaciones';
import { correoBajaProgramada } from '@/lib/emails/tentare/cuenta';
import { esDominioReservado } from '@/lib/emails/dominios-reservados';
import { remitentePorMarca } from '@/lib/emails/remitente';
import { LEGAL } from '@/lib/legal-info';

// Los errores de Resend que se arreglan solos esperando; los demás no salen ni reintentando.
const TRANSITORIOS = new Set(['rate_limit_exceeded', 'internal_server_error', 'application_error', 'concurrent_idempotent_requests', 'daily_quota_exceeded']);

/**
 * Constancia a quien contrató (dueña del estudio o de la cadena) de que hay una baja programada.
 * Lanza si conviene reintentar: el webhook devuelve 500 y Stripe vuelve a entregarlo.
 */
export async function avisarBajaDeSuscripcion(admin: SupabaseClient, stripe: Stripe, subscriptionId: string) {
  return avisarBajaProgramada<Stripe.Subscription>({
    leer: (id) => stripe.subscriptions.retrieve(id),
    destino: async (sub) => {
      const cadenaId = sub.metadata?.cadenaId ?? null;
      const tabla = cadenaId ? 'cadenas' : 'studios';
      const id = cadenaId ?? sub.metadata?.studioId ?? null;
      const consulta = admin.from(tabla).select('nombre, owner_auth_user_id');
      const { data, error } = await (id ? consulta.eq('id', id) : consulta.eq('subscription_id', sub.id)).maybeSingle();
      if (error) throw new Error(`leer ${tabla}: ${error.message}`);
      if (!data?.owner_auth_user_id) return null;
      const usuario = await admin.auth.admin.getUserById(data.owner_auth_user_id as string);
      if (usuario.error?.status === 404) return null;
      if (usuario.error) throw new Error(`leer la cuenta: ${usuario.error.message}`);
      const to = usuario.data.user?.email;
      return to ? { to, estudioNombre: (data.nombre as string | null) ?? 'tu estudio', cadena: Boolean(cadenaId) } : null;
    },
    enviar: async (sub, destino, idempotencyKey) => {
      const apiKey = process.env.RESEND_API_KEY;
      if (!apiKey || apiKey.startsWith('re_XXXX') || esDominioReservado(destino.to)) return 'descartado';
      const bajaEl = isoDe(leerSuscripcion(sub as unknown as SuscripcionStripe).bajaEl);
      const fecha = bajaEl
        ? new Date(bajaEl).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Madrid' })
        : null;
      const { error } = await new Resend(apiKey).emails.send({
        from: remitentePorMarca('Tentare'),
        to: [destino.to],
        subject: 'Has programado la baja de tu suscripción',
        html: correoBajaProgramada({ estudioNombre: destino.estudioNombre, cadena: destino.cadena, fecha, urlSuscripcion: `${process.env.NEXT_PUBLIC_APP_URL || LEGAL.url}/suscripcion` }),
      }, { idempotencyKey });
      // La misma clave con otro contenido: ese aviso ya salió.
      if (!error || error.name === 'invalid_idempotent_request') return 'enviado';
      if (TRANSITORIOS.has(error.name)) throw new Error(`correo de baja: ${error.name}`);
      // Sin el email en el aviso: solo que no salió.
      Sentry.captureMessage('[baja programada] el correo no ha salido', { level: 'warning', tags: { area: 'billing' }, extra: { motivo: error.name } });
      return 'descartado';
    },
    // En Stripe, un valor vacío borra la clave.
    marcar: async (id, avisada) => { await stripe.subscriptions.update(id, { metadata: { bajaAvisada: avisada ? 'si' : '' } }); },
  }, subscriptionId);
}
