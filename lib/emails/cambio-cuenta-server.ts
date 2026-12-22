import { Resend } from 'resend';
import { correoAvisoCambioCuenta, correoCodigoCambioCuenta } from '@/lib/emails/tentare/cuenta';
import { remitentePorMarca } from '@/lib/emails/remitente';
import { MINUTOS_CODIGO } from '@/lib/cuenta/cambio-acceso-reglas';

// Correos del cambio de email y contraseña de la cuenta (lib/cuenta/cambio-acceso.ts). Con la marca de
// Tentare: la cuenta es la de Tentare, no la de un estudio.
//   · El código NO es best-effort: si no sale, la pantalla no puede decir «te lo hemos enviado».
//   · El aviso de después sí: el cambio ya está hecho y no se deshace porque el aviso falle.
async function enviar(correo: { to: string; subject: string; html: string }): Promise<{ ok: boolean }> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || apiKey.startsWith('re_XXXX')) return { ok: false };
  try {
    const { error } = await new Resend(apiKey).emails.send({
      from: remitentePorMarca('Tentare'), to: [correo.to], subject: correo.subject, html: correo.html, replyTo: 'soporte@tentare.app',
    });
    // El mensaje de Resend puede llevar la dirección: al log, sin ella.
    if (error) { console.error('[cambio-cuenta-server]', error.name); return { ok: false }; }
    return { ok: true };
  } catch (err) {
    console.error('[cambio-cuenta-server]', err instanceof Error ? err.name : 'error');
    return { ok: false };
  }
}

export function enviarCodigoCambioCuenta(p: { to: string; codigo: string; que: 'contrasena' | 'email_actual' | 'email_nuevo' }) {
  return enviar({
    to: p.to,
    subject: p.que === 'contrasena' ? 'Tu código para cambiar la contraseña' : 'Tu código para cambiar el email',
    html: correoCodigoCambioCuenta({ codigo: p.codigo, minutos: MINUTOS_CODIGO, que: p.que }),
  });
}

export function enviarAvisoCambioCuenta(p: { to: string; que: 'contrasena' | 'email'; emailNuevo?: string }) {
  return enviar({
    to: p.to,
    subject: p.que === 'contrasena' ? 'Tu contraseña ha cambiado' : 'Tu email ha cambiado',
    html: correoAvisoCambioCuenta({ que: p.que, emailNuevo: p.emailNuevo }),
  });
}
