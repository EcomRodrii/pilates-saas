import { Resend } from 'resend';
import { correoRecuperacion } from '@/lib/emails/tentare/recuperacion';
import { remitentePorMarca } from '@/lib/emails/remitente';
import { LEGAL } from '@/lib/legal-info';
import { nombreAppPorRol } from '@/lib/permisos-reglas';
import type { TipoBloqueo } from '@/lib/activacion/motor';

// Envío del correo de recuperación (lib/activacion/recuperacion-servidor.ts). Nunca lanza: devuelve
// {ok:false, error} para que el barrido decida. `skipped` = Resend sin configurar (no es un fallo del caso).
export async function enviarCorreoRecuperacion(p: {
  to: string; estudioNombre: string; tipo: TipoBloqueo; href: string;
}): Promise<{ ok: boolean; skipped?: boolean; error?: string; id?: string }> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || apiKey.startsWith('re_XXXX')) return { ok: false, skipped: true };
  if (!p.to) return { ok: false, error: 'Sin destinatario' };
  try {
    const { asunto, html } = correoRecuperacion({
      tipo: p.tipo, estudioNombre: p.estudioNombre, urlDirecta: `${process.env.NEXT_PUBLIC_APP_URL || LEGAL.url}${p.href}`,
    });
    const { data, error } = await new Resend(apiKey).emails.send({
      from: remitentePorMarca(nombreAppPorRol('PROPIETARIO')), to: [p.to], replyTo: LEGAL.email, subject: asunto, html,
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true, id: data?.id };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Error al enviar el email' };
  }
}
