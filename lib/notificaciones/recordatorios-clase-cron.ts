// ─────────────────────────────────────────────────────────────────────────────
// Recordatorios de clase — barrido global cada 15 min (pg_cron
// `notif-recordatorios` → /api/cron/notif-recordatorios).
//
// Es el ÚNICO que llama a `enviarRecordatorioClase`: 24 h antes, aviso en su app
// + email + WhatsApp (si el estudio lo conectó); 1 h antes, solo el aviso en su
// app; y a quien reservó con las 24 h ya pasadas (y falta más de 1 h 15 min),
// email + WhatsApp una vez en la pasada siguiente. La lógica vive en `recordatorio-clase.ts` (probada con `node --test`);
// aquí solo se enchufan las piezas que necesitan `@/`.
//
// El camino viejo de Inngest (`lib/inngest/recordatorios.ts`, email y WhatsApp
// diarios a las 08:00 UTC) ya está retirado: este barrido es el único.
// ─────────────────────────────────────────────────────────────────────────────
import { dbActualizarConfigWhatsapp } from '@/lib/db/supabase-data-admin';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { fetchAllRows } from '@/lib/supabase-data';
import { publish } from '@/lib/notifications/engine';
import { enviarEmailTransaccional } from '@/lib/emails/send-server';
import { registrarSaludIntegracion } from '@/lib/integraciones/registrar-salud';
import { capturarMensaje } from '@/lib/sentry-cliente';
import { sincronizarPlantillasPendientes } from '@/lib/whatsapp-plantillas-servidor';
import { barrerRecordatoriosClase, type ResumenBarrido } from '@/lib/notificaciones/recordatorio-clase';

export async function recordatoriosClaseGlobal(): Promise<ResumenBarrido | { skipped: string }> {
  const admin = getSupabaseAdmin();
  if (!admin) return { skipped: 'sin service-role' };
  const resumen = await barrerRecordatoriosClase(admin, {
    publicar: publish,
    enviarEmail: enviarEmailTransaccional,
    leerTodas: fetchAllRows,
    registrarSalud: registrarSaludIntegracion,
    marcarSinPermiso: (studioId, token) => dbActualizarConfigWhatsapp(studioId, token, { permisoRetirado: new Date().toISOString() }),
  });
  // Una lectura de adorno o de contacto que falla no tumba el barrido (el push
  // tiene que salir), pero tampoco puede quedar solo en un log.
  if (resumen.lecturasDegradadas.length) {
    capturarMensaje('[recordatorios] barrido con lecturas degradadas', 'warning', {
      tags: { area: 'recordatorios', tipo: 'lectura-degradada' },
      extra: { lecturas: resumen.lecturasDegradadas },
    });
  }
  if (resumen.whatsapp.fallidos > 0) {
    capturarMensaje('[recordatorios] fallo al enviar recordatorio por WhatsApp', 'warning', {
      tags: { area: 'recordatorios', tipo: 'whatsapp-fallido' },
      extra: { enviados: resumen.whatsapp.enviados, fallidos: resumen.whatsapp.fallidos },
    });
  }
  // Después de los avisos, para no retrasarlos: recoger las plantillas de WhatsApp que Meta haya aprobado.
  try {
    await sincronizarPlantillasPendientes();
  } catch (e) {
    capturarMensaje('[recordatorios] no se han podido sincronizar las plantillas de WhatsApp', 'warning', {
      tags: { area: 'recordatorios' }, extra: { error: (e as Error).message },
    });
  }
  return resumen;
}
