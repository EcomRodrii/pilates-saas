import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as Sentry from '@sentry/nextjs';
import { dbGetIntegracionConfig } from '../db/supabase-data-admin.ts';
import { whatsappDelEstudio } from '../whatsapp-estudio.ts';
import { desenlaceParaChat, mensajePagoResultado } from './pago-resultado.ts';
import { sigueVinculada } from './enlace-pago-servidor.ts';
import { enviarAcciones, reservasWhatsappActivas } from './reservas-servidor.ts';

/**
 * Cuenta por el chat en qué acabó el pago de un enlace de WhatsApp. Lo llama `reservarClasePagada` (webhook de Stripe y
 * conciliador): la reserva la hace SIEMPRE el webhook, nunca la vuelta del navegador. Una vez por enlace (la clave de la salida
 * es el id del enlace: reentregas del webhook o del conciliador no repiten el mensaje, y un envío incierto no se reenvía).
 * Nunca lanza: el dinero y la reserva ya están resueltos y esto es solo el aviso.
 */
export async function notificarResultadoPagoWhatsApp(admin: SupabaseClient, p: {
  enlaceId: string; studioId: string; socioId: string; sesionId: string; paymentIntentId: string | null;
  destino: { tipo: string; motivo?: string } | null;
}): Promise<void> {
  try {
    const { data: e } = await admin.from('whatsapp_enlaces_pago')
      .select('id, studio_id, socio_id, sesion_id, contacto_ref, notificado_en')
      .eq('id', p.enlaceId).eq('studio_id', p.studioId).eq('socio_id', p.socioId).eq('sesion_id', p.sesionId).maybeSingle();
    if (!e || e.notificado_en) return;
    if (!(await sigueVinculada(admin, p.studioId, p.socioId, e.contacto_ref as string))) return;
    const cfg = await dbGetIntegracionConfig(p.studioId, 'WHATSAPP');
    const wa = whatsappDelEstudio(cfg);
    if (!wa || !reservasWhatsappActivas(wa, p.studioId)) return;

    const { idsDe } = await import('../billing/entregar-plan-comprado.ts');
    const reservaId = p.paymentIntentId ? idsDe(p.paymentIntentId).reservaId : null;
    let confirmada = false;
    if (reservaId) {
      const { data: r } = await admin.from('reservas').select('estado')
        .eq('id', reservaId).eq('studio_id', p.studioId).eq('socio_id', p.socioId).maybeSingle();
      confirmada = r?.estado === 'CONFIRMADA' || r?.estado === 'ASISTIDA';
    }
    const desenlace = desenlaceParaChat({ destino: p.destino, reservaDeEstePagoConfirmada: confirmada });
    if (desenlace.tipo === 'pendiente') return;

    const { data: ses } = await admin.from('sesiones').select('id, inicio, tipo_clase_id, sala_id')
      .eq('id', p.sesionId).eq('studio_id', p.studioId).maybeSingle();
    if (!ses) return;
    const [{ data: tipo }, { data: sala }, { data: st }] = await Promise.all([
      ses.tipo_clase_id ? admin.from('tipos_clase').select('nombre').eq('id', ses.tipo_clase_id as string).eq('studio_id', p.studioId).maybeSingle() : { data: null },
      ses.sala_id ? admin.from('salas').select('nombre').eq('id', ses.sala_id as string).eq('studio_id', p.studioId).maybeSingle() : { data: null },
      admin.from('studios').select('direccion, ciudad').eq('id', p.studioId).maybeSingle(),
    ]);
    const lugar = [st?.direccion, st?.ciudad].filter(Boolean).join(', ');
    const texto = mensajePagoResultado(desenlace, {
      sesionId: p.sesionId, tipoId: (ses.tipo_clase_id as string | null) ?? '', tipo: (tipo?.nombre as string | undefined) ?? 'Clase',
      inicioISO: ses.inicio as string, ubicacion: [sala?.nombre as string | undefined, lugar].filter(Boolean).join(' · ') || null,
    });
    if (!texto) return;

    const ref = e.contacto_ref as string;
    const destino = ref.startsWith('tel:') ? ref.slice(4) : ref; // `+34…` o `bsuid:…`: los dos los entiende el envío
    await enviarAcciones(admin, p.studioId, { token: wa.token, phoneId: wa.phoneId }, destino, `pago:${p.enlaceId}:resultado`, [{ t: 'texto', texto }]);
    await admin.from('whatsapp_enlaces_pago').update({ notificado_en: new Date().toISOString() }).eq('id', p.enlaceId).is('notificado_en', null);
  } catch (err) {
    Sentry.captureException(err, { tags: { area: 'whatsapp', paso: 'pago-resultado' }, extra: { enlaceId: p.enlaceId } });
  }
}
