import 'server-only';
// El aviso previo a la pausa por abandono: a los 21 días, uno por racha sin uso, a la propietaria, de
// 9 a 21 h y como mucho 5 por pasada (Resend da 100 al día, compartidos con los códigos de acceso).
// Va colgado del cron horario `notif-trial`.
import { Resend } from 'resend';
import * as Sentry from '@sentry/nextjs';
import type { SupabaseClient } from '@supabase/supabase-js';
import { enHorarioDeAviso } from '@/lib/billing/aviso-margen-gratis-reglas';
import { correoPausa } from '@/lib/emails/tentare/pausa';
import { remitentePorMarca } from '@/lib/emails/remitente';
import { LEGAL } from '@/lib/legal-info';
import { emailDeLaPropietaria } from '@/lib/notifications/recipients';
import { nombreAppPorRol } from '@/lib/permisos-reglas';
import { estudiosSinUso } from '@/lib/publico/estudio-en-pausa';
import { fechaPausa } from './fecha-pausa.ts';

const MAX_POR_PASADA = 5;

export async function avisarAntesDeLaPausa(admin: SupabaseClient, ahora = new Date()) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || apiKey.startsWith('re_XXXX')) return { skipped: 'Resend sin configurar' };
  if (!enHorarioDeAviso(ahora)) return { skipped: 'fuera de horario' };

  const filas = await estudiosSinUso(admin);
  if (filas.length === 0) return { enviados: 0 };
  const { data: marcas, error } = await admin.from('estudio_marcas_uso')
    .select('studio_id, pausa_avisada_dia').in('studio_id', filas.map((f) => f.studio_id));
  if (error) throw new Error(`estudio_marcas_uso: ${error.message}`);
  // Se avisa una vez por racha: la racha la identifica el último día en que entró alguien.
  const avisadas = new Map((marcas ?? []).map((m) => [m.studio_id as string, m.pausa_avisada_dia as string | null]));
  const pendientes = filas.filter((f) => avisadas.get(f.studio_id) !== f.ultima_actividad).slice(0, MAX_POR_PASADA);

  let enviados = 0;
  for (const f of pendientes) {
    const { data: studio } = await admin.from('studios')
      .select('nombre, email, owner_auth_user_id').eq('id', f.studio_id).maybeSingle();
    if (!studio) continue;
    const email = studio.owner_auth_user_id
      ? await emailDeLaPropietaria(admin, studio.owner_auth_user_id as string, studio.email as string | null)
      : ((studio.email as string | null) ?? null);
    if (!email) continue;

    const correo = correoPausa({
      estudioNombre: (studio.nombre as string | null) ?? '',
      dias: f.dias,
      desde: fechaPausa(f.dias, ahora),
      urlPanel: `${process.env.NEXT_PUBLIC_APP_URL || LEGAL.url}/dashboard`,
    });
    // La clave de idempotencia impide el segundo correo aunque dos pasadas se crucen.
    const r = await new Resend(apiKey).emails.send({
      from: remitentePorMarca(nombreAppPorRol('PROPIETARIO')),
      to: [email], replyTo: LEGAL.email, subject: correo.asunto, html: correo.html,
    }, { idempotencyKey: `aviso-pausa/${f.studio_id}/${f.ultima_actividad}` });
    if (r.error) {
      Sentry.captureMessage('[aviso-pausa] el correo no salió', { level: 'warning', tags: { area: 'retencion' }, extra: { studioId: f.studio_id, error: r.error.message } });
      break;
    }
    const { error: errMarca } = await admin.from('estudio_marcas_uso')
      .upsert({ studio_id: f.studio_id, pausa_avisada_dia: f.ultima_actividad }, { onConflict: 'studio_id' });
    if (errMarca) throw new Error(`estudio_marcas_uso: ${errMarca.message}`);
    enviados++;
  }
  return { enviados };
}
