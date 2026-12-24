import { Resend } from 'resend';
import { correoBajaProgramada } from '@/lib/emails/tentare/cuenta';
import { esDominioReservado } from '@/lib/emails/dominios-reservados';
import { remitentePorMarca } from '@/lib/emails/remitente';
import { LEGAL } from '@/lib/legal-info';

// Constancia a la propietaria de que ha programado la baja de SU suscripción a Tentare.
// Uno por baja programada. Best-effort: la baja ya está hecha en Stripe.
export async function enviarEmailBajaProgramada(params: { to: string; estudioNombre: string; cadena: boolean; accesoHasta: string | null }): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || apiKey.startsWith('re_XXXX') || !params.to || esDominioReservado(params.to)) return;
  try {
    const fecha = params.accesoHasta
      ? new Date(params.accesoHasta).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Madrid' })
      : null;
    const { error } = await new Resend(apiKey).emails.send({
      from: remitentePorMarca('Tentare'),
      to: [params.to],
      subject: 'Has programado la baja de tu suscripción',
      html: correoBajaProgramada({ estudioNombre: params.estudioNombre, cadena: params.cadena, fecha, urlSuscripcion: `${process.env.NEXT_PUBLIC_APP_URL || LEGAL.url}/suscripcion` }),
    });
    if (error) console.error('[baja-programada-server]', error);
  } catch (err) {
    console.error('[baja-programada-server]', err);
  }
}
