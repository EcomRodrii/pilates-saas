import type { Permiso } from '../comunicaciones/no-esenciales.ts';
import { Resend } from 'resend';
import { correoInformeMensual } from '@/lib/emails/tentare/cuenta';
import { remitentePorMarca } from '@/lib/emails/remitente';
import { LEGAL } from '@/lib/legal-info';
import { nombreAppPorRol } from '@/lib/permisos-reglas';

// Envío del informe mensual al estudio (lib/decision/resumen-semanal-cron.ts).
// Va siempre a la PROPIETARIA (equipo, no una socia), así que el remitente
// usa nombreAppPorRol('PROPIETARIO') = 'Tentare Manager' — mismo criterio que
// invitacion-equipo-server.ts para el resto de emails al equipo del estudio.
// Best-effort: si Resend no está configurado, {skipped:true} sin romper el
// cron (mismo patrón que el resto de *-server.ts).
export async function enviarEmailInformeMensual(params: {
  to: string;
  propietariaNombre?: string;
  estudioNombre: string;
  periodoTexto: string;
  clases: number;
  ingresos: string;
  ocupacion: string;
  dias: { cuando: string; que: string }[];
  /** No esencial: se pregunta justo antes de enviar. */
  permiso: () => Promise<Permiso>;
}): Promise<{ ok: boolean; skipped?: boolean; vetado?: Exclude<Permiso, 'si'>; error?: string; id?: string }> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || apiKey.startsWith('re_XXXX')) return { ok: false, skipped: true };
  if (!params.to) return { ok: false, error: 'Sin destinatario' };

  try {
    // Sin `resolverMarcaEstudio`: este correo lo firma Tentare, no el estudio,
    // así que ahorra las tres consultas que hacía solo para el logo y el color.
    const html = correoInformeMensual({
      propietariaNombre: params.propietariaNombre,
      estudioNombre: params.estudioNombre,
      periodoTexto: params.periodoTexto,
      clases: params.clases,
      ingresos: params.ingresos,
      ocupacion: params.ocupacion,
      dias: params.dias,
      urlRendimiento: `${process.env.NEXT_PUBLIC_APP_URL || LEGAL.url}/rendimiento`,
    });
    const marca = nombreAppPorRol('PROPIETARIO');
    const resend = new Resend(apiKey);
    const permiso = await params.permiso();
    if (permiso !== 'si') return { ok: false, skipped: true, vetado: permiso };
    const { data, error } = await resend.emails.send({
      from: remitentePorMarca(marca),
      to: [params.to],
      subject: `${params.estudioNombre}: informe mensual de ${params.periodoTexto}`,
      html,
    });
    if (error) { console.error('[resumen-semanal-server]', error); return { ok: false, error: error.message }; }
    return { ok: true, id: data?.id };
  } catch (err) {
    console.error('[resumen-semanal-server]', err);
    return { ok: false, error: err instanceof Error ? err.message : 'Error al enviar el email' };
  }
}
