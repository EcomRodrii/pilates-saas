import 'server-only';
import { createHmac } from 'node:crypto';
import { dbActualizarConfigWhatsapp, dbGetIntegracionConfig } from '@/lib/db/supabase-data-admin';
import { numeroRegistradoEnMeta, registrarNumeroWhatsApp } from '@/lib/whatsapp';
import { altaWhatsappAutorizada } from '@/lib/whatsapp-chat/interruptor';
import * as Sentry from '@sentry/nextjs';

/** Mientras alguien está registrando (o tras un fallo), nadie más lo intenta. */
const ESPERA_MS = 10 * 60_000;
/** El barrido no insiste más: Meta limita los registros (10 cada 72 h). Volver a conectar sí lo intenta. */
export const MAX_INTENTOS_REGISTRO = 3;

export type EstadoRegistro = 'confirmado' | 'pendiente' | 'no-aplica';

/**
 * Deja el número activado para enviar. `registroPendiente` = `<número>|<no tocar hasta>` mientras Meta no lo confirme;
 * `registrado` solo cuando está confirmado. Antes de registrar se pregunta a Meta: si una vez anterior llegó a registrarlo y
 * se cortó antes de guardarlo, no se repite. Un número en coexistencia (o que no se sabe) no se toca nunca.
 */
export async function asegurarRegistro(studioId: string, { alConectar = false } = {}): Promise<EstadoRegistro> {
  if (!altaWhatsappAutorizada(studioId)) return 'no-aplica';
  const fila = await dbGetIntegracionConfig(studioId, 'WHATSAPP');
  const config = fila?.config ?? {};
  const { token, phoneId } = config;
  if (!fila?.activo || !token || !phoneId) return 'no-aplica';
  // Sin saber que el número es solo de la API no se registra; lo que quedó a medias solo se confirma preguntando.
  const puedeRegistrar = config.coexistencia === 'no';
  if (!puedeRegistrar && !config.registroPendiente) return 'no-aplica';
  if (config.registrado === phoneId && !config.registroPendiente) return 'confirmado';

  const confirmar = async () => {
    const ok = await dbActualizarConfigWhatsapp(studioId, token, { registrado: phoneId, registroPendiente: '', registroIntentos: '' });
    return ok ? 'confirmado' as const : 'pendiente' as const;
  };
  const enMeta = await numeroRegistradoEnMeta(token, phoneId);
  if (enMeta === 'si') return confirmar();
  if (!puedeRegistrar) return 'pendiente';

  // Se reserva ANTES de llamar a Meta: de dos a la vez, solo uno registra. Sin respuesta de Meta solo se apunta que falta.
  let mio = false;
  await dbActualizarConfigWhatsapp(studioId, token, (actual): Record<string, string> | null => {
    mio = false;
    const [numero, hasta] = (actual.registroPendiente ?? '').split('|');
    if (numero === phoneId && Number(hasta) > Date.now()) return null;
    const intentos = Number(actual.registroIntentos) || 0;
    if (enMeta === 'desconocido' || (!alConectar && intentos >= MAX_INTENTOS_REGISTRO)) {
      return numero === phoneId ? null : { registroPendiente: `${phoneId}|0`, registrado: '' };
    }
    mio = true;
    return { registroPendiente: `${phoneId}|${Date.now() + ESPERA_MS}`, registroIntentos: String(intentos + 1), registrado: '' };
  });
  if (!mio) return 'pendiente';

  // El PIN de dos pasos se deriva (no hay que guardarlo): al reconectar el mismo número sale el mismo.
  const huella = createHmac('sha256', process.env.META_APP_SECRET ?? '').update(`pin:${phoneId}`).digest();
  const registro = await registrarNumeroWhatsApp(token, phoneId, String(huella.readUInt32BE(0) % 1_000_000).padStart(6, '0'));
  if (registro.ok) return confirmar();
  Sentry.captureMessage('[whatsapp registro] no se pudo registrar el número', {
    level: 'warning', extra: { studioId, error: registro.error },
  });
  // Al conectar se puede volver a probar enseguida (p. ej. tras quitar el PIN); el barrido espera.
  if (alConectar) await dbActualizarConfigWhatsapp(studioId, token, { registroPendiente: `${phoneId}|0` });
  return 'pendiente';
}
