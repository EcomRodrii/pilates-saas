import { Resend } from 'resend';
// Rutas relativas: lo carga el barrido (lib/billing/aviso-margen-gratis.ts), que se prueba con `node --test`.
import { correoMargenGratis } from './tentare/margen-gratis.ts';
import { remitentePorMarca } from './remitente.ts';
import { LEGAL } from '../legal-info.ts';
import { nombreAppPorRol } from '../permisos-reglas.ts';
import type { TipoAvisoMargen } from '../billing/aviso-margen-gratis-reglas.ts';

// Envío de los avisos del margen del plan gratis. Van a la PROPIETARIA, así que el remitente es el del
// equipo, como el resto de correos de Tentare al estudio. Nunca lanza: devuelve {ok:false, error}.

export interface EnvioAvisoMargen {
  to: string;
  tipo: TipoAvisoMargen;
  estudioNombre: string;
  cierraEl: string;
  diasRestantes: number;
  /** El límite lo suman varios estudios: cambia lo que dice el correo. */
  variosEstudios?: boolean;
}

export async function enviarAvisoMargenGratis(params: EnvioAvisoMargen): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || apiKey.startsWith('re_XXXX')) return { ok: false, skipped: true };
  if (!params.to) return { ok: false, error: 'Sin destinatario' };
  try {
    const { asunto, html } = correoMargenGratis({
      ...params, urlPlan: `${process.env.NEXT_PUBLIC_APP_URL || LEGAL.url}/suscripcion`,
    });
    const resend = new Resend(apiKey);
    const { error } = await resend.emails.send({
      from: remitentePorMarca(nombreAppPorRol('PROPIETARIO')),
      to: [params.to],
      replyTo: LEGAL.email,
      subject: asunto,
      html,
    });
    if (error) { console.error('[aviso-margen-gratis-server]', error); return { ok: false, error: error.message }; }
    return { ok: true };
  } catch (err) {
    console.error('[aviso-margen-gratis-server]', err);
    return { ok: false, error: err instanceof Error ? err.message : 'Error al enviar el email' };
  }
}
