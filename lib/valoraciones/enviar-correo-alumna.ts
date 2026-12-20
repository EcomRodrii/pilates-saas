// Envío del correo de valoración a UNA alumna (cuerpo del step `valorar-<clase>-<socia>`).
// Aislado con dependencias inyectables para probar reanudación, borradas y fallos sin Supabase ni Resend.
// Orden deliberado: 1) revalidar, 2) RELEER la ficha, 3) reclamar, 4) enviar. Si la lectura falla o la ficha
// ya no sirve, no se consume el reclamo (un reintento de Inngest podría entonces no enviar nunca).
import { ajustesConfirmados, decidirEnvioCorreo } from '@/lib/valoraciones/elegibilidad';
import { firmarTokenValoracion } from '@/lib/valoraciones/token';
import { appUrl } from '@/lib/app-url';
import { fechaLargaEstudio, horaEstudio } from '@/lib/utils';

type Admin = NonNullable<ReturnType<typeof import('@/lib/db/supabase-admin').getSupabaseAdmin>>;

export interface DepsCorreoValoracion {
  solicitudDeCombinacion: (admin: Admin, p: { studioId: string; socioId: string; tipoClaseId: string | null; instructorId: string | null }) => Promise<{ estado: string; canal: string } | null>;
  reclamarEnvioCorreo: (admin: Admin, solicitudId: string) => Promise<boolean>;
  liberarEnvioCorreo: (admin: Admin, solicitudId: string) => Promise<void>;
  enviar: (p: { to: string; toName: string; marca: never; replyTo: never; claseNombre: string; cuando: string; instructorNombre: string; url: string }) => Promise<unknown>;
}

function cuandoTexto(inicio: string): string {
  const d = new Date(inicio);
  const fecha = fechaLargaEstudio(d);
  return `${fecha.charAt(0).toUpperCase()}${fecha.slice(1)} · ${horaEstudio(d)}`;
}

export async function enviarCorreoValoracionAlumna(
  admin: Admin,
  p: {
    studioId: string;
    clase: { id: string; inicio: string; tipo_clase_id: string | null; instructor_id: string | null };
    alumna: { socio_id: string; solicitudId?: string | null };
    datos: { claseNombre: string; marca: unknown; replyTo?: unknown };
  },
  deps: DepsCorreoValoracion,
): Promise<boolean> {
  const { studioId, clase: c, alumna: a, datos } = p;

  if (a.solicitudId) {
    // Revalida AHORA (estado y ajustes de este momento): tras valorar, descartar o apagar el correo, no se contacta a nadie.
    const [v, ajustesAhora] = await Promise.all([
      deps.solicitudDeCombinacion(admin, { studioId, socioId: a.socio_id, tipoClaseId: c.tipo_clase_id, instructorId: c.instructor_id }),
      admin.from('studios').select('pedir_valoracion_por_email, app_pide_valoracion').eq('id', studioId).maybeSingle(),
    ]);

    const decision = decidirEnvioCorreo({
      solicitud: v ? { estado: v.estado as never, canal: v.canal as never, correoEnviado: false } : null,
      ajustes: ajustesConfirmados(ajustesAhora.data, ajustesAhora.error),
    });
    if (!decision.enviar) return false;
  }
  // Datos de la alumna y de la instructora: se leen dentro del paso (no viajan en resultados de pasos anteriores).
  const [{ data: ficha, error: errFicha }, { data: instr }] = await Promise.all([
    admin.from('socios').select('nombre, apellidos, email').eq('id', a.socio_id).eq('studio_id', studioId).is('borrado_en', null).maybeSingle(),
    admin.from('instructores').select('nombre').eq('id', c.instructor_id).maybeSingle(),
  ]);
  if (errFicha) throw new Error(`socios: ${errFicha.message}`);
  if (!ficha?.email) return false; // borrada o sin email: sin reclamo consumido
  // `solicitudId` vacío = migración sin aplicar: se envía como antes.
  if (a.solicitudId && !(await deps.reclamarEnvioCorreo(admin, a.solicitudId))) return false;
  const token = firmarTokenValoracion(studioId, a.socio_id, c.id);
  const r = await deps.enviar({
    to: ficha.email as string,
    toName: `${ficha.nombre as string} ${(ficha.apellidos as string | null) ?? ''}`.trim(),
    marca: datos.marca as never,
    replyTo: datos.replyTo as never,
    claseNombre: datos.claseNombre,
    cuando: cuandoTexto(c.inicio),
    instructorNombre: (instr?.nombre as string | null) ?? '',
    url: `${appUrl()}/valorar/${token}`,
  }) as { ok?: boolean; skipped?: boolean; error?: string };
  if (r.ok) return true;
  if (a.solicitudId && !r.skipped) await deps.liberarEnvioCorreo(admin, a.solicitudId);
  // `skipped` (Resend sin configurar) no se reintenta; un error real sí, lanzando para que Inngest reintente solo este step.
  if (r.skipped) return false;
  throw new Error(`enviarEmailPedirValoracion: ${r.error ?? 'fallo desconocido'}`);
}
