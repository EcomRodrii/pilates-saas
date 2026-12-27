import { Resend } from 'resend';
// Rutas relativas: lo carga lib/billing/aviso-cierre-vinculo.ts, que se prueba con `node --test`.
import { correoCierreVinculo } from './tentare/cierre-vinculo.ts';
import { remitentePorMarca } from './remitente.ts';
import { LEGAL } from '../legal-info.ts';
import { nombreAppPorRol } from '../permisos-reglas.ts';
import { enlaceAlPlan } from '../auth/vuelta-al-plan.ts';

export interface EnvioAvisoCierre { to: string; estudioNombre: string; horas: number; idempotencyKey: string }

/** Nunca lanza. Sin Resend configurado es un fallo: sin aviso no se cierra. */
export async function enviarAvisoCierreVinculo(p: EnvioAvisoCierre): Promise<{ ok: boolean; error?: string }> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || apiKey.startsWith('re_XXXX')) return { ok: false, error: 'Resend sin configurar' };
  try {
    const { asunto, html } = correoCierreVinculo({
      estudioNombre: p.estudioNombre, horas: p.horas, urlPlan: enlaceAlPlan(process.env.NEXT_PUBLIC_APP_URL || LEGAL.url),
    });
    const { error } = await new Resend(apiKey).emails.send(
      { from: remitentePorMarca(nombreAppPorRol('PROPIETARIO')), to: [p.to], replyTo: LEGAL.email, subject: asunto, html },
      { idempotencyKey: p.idempotencyKey },
    );
    return error ? { ok: false, error: error.message } : { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Error al enviar el email' };
  }
}
