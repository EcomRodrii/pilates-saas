import 'server-only';
import { createHmac } from 'node:crypto';
import { dbActualizarConfigWhatsapp, dbGetIntegracionConfig } from '@/lib/db/supabase-data-admin';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { registrarSaludIntegracion } from '@/lib/integraciones/registrar-salud';
import { leerEstadoNumero, registrarNumeroWhatsApp } from '@/lib/whatsapp';
import { altaWhatsappAutorizada } from '@/lib/whatsapp-chat/interruptor';
import { MAX_REGISTROS, conHistorial, historialDeRegistros, motivoDeBloqueo, textoPendiente } from '@/lib/whatsapp-registro';
import * as Sentry from '@sentry/nextjs';

/** Mientras alguien está registrando (o tras un fallo), nadie más lo intenta. */
const ESPERA_MS = 10 * 60_000;
/** El barrido no insiste más. Volver a conectar sí lo intenta, dentro del límite de Meta. */
export const MAX_INTENTOS_REGISTRO = 3;

export type EstadoRegistro = 'confirmado' | 'pendiente' | 'no-aplica';

/**
 * Deja el número activado para enviar. Solo está activado cuando Meta dice `CONNECTED`. Solo se registra si Meta dice
 * `PENDING` y que NO está en la app del móvil, el alta no dijo coexistencia, no hay bloqueo (PIN, permiso) y no se ha llegado
 * al límite de Meta. Ante cualquier otra cosa se queda pendiente y a la vista.
 */
export async function asegurarRegistro(studioId: string, { alConectar = false } = {}): Promise<EstadoRegistro> {
  if (!altaWhatsappAutorizada(studioId)) return 'no-aplica';
  const fila = await dbGetIntegracionConfig(studioId, 'WHATSAPP');
  const config = fila?.config ?? {};
  const { token, phoneId } = config;
  if (!fila?.activo || !token || !phoneId) return 'no-aplica';
  // En coexistencia sin discrepancia no hay nada que registrar; lo ya confirmado, tampoco.
  if (config.coexistencia === 'si' && !config.registroDiscrepancia) return 'no-aplica';
  if (!config.registroPendiente) return config.registrado === phoneId ? 'confirmado' : 'no-aplica';

  const salud = async (cambios: Record<string, string>) => {
    const admin = getSupabaseAdmin();
    if (!admin) return;
    await registrarSaludIntegracion(admin, studioId, 'WHATSAPP', cambios.registroPendiente === ''
      ? { ok: true } : { ok: false, error: textoPendiente({ ...config, ...cambios }) });
  };
  const pendiente = async (cambios: Record<string, string> = {}) => {
    if (Object.keys(cambios).length) await dbActualizarConfigWhatsapp(studioId, token, cambios);
    await salud({ registroPendiente: config.registroPendiente, ...cambios });
    return 'pendiente' as const;
  };
  // PIN o permiso: no se vuelve a preguntar ni a intentar hasta que la propietaria conecte de nuevo.
  if (config.registroBloqueado) return pendiente();

  const numero = await leerEstadoNumero(token, phoneId);
  if (!numero.ok) return pendiente(numero.sinPermiso ? { registroBloqueado: 'permiso' } : {});
  if (numero.estado === 'CONNECTED') {
    const hecho = { registrado: phoneId, registroPendiente: '', registroIntentos: '' };
    if (!(await dbActualizarConfigWhatsapp(studioId, token, hecho))) return 'pendiente';
    await salud(hecho);
    return 'confirmado';
  }
  if (numero.estado !== 'PENDING' || numero.enApp !== false || config.coexistencia !== 'no' || config.registroDiscrepancia) return pendiente();

  // Se reserva y se apunta el intento ANTES de llamar a Meta. Sin la reserva escrita, no se llama.
  const reserva = `${phoneId}|${Date.now() + ESPERA_MS}`;
  const reservado = await dbActualizarConfigWhatsapp(studioId, token, (actual): Record<string, string> | null => {
    const [de, hasta] = (actual.registroPendiente ?? '').split('|');
    const intentos = Number(actual.registroIntentos) || 0;
    const previos = historialDeRegistros(actual, phoneId, Date.now());
    if (actual.phoneId !== phoneId || (de === phoneId && Number(hasta) > Date.now())) return null;
    if (previos.length >= MAX_REGISTROS || (!alConectar && intentos >= MAX_INTENTOS_REGISTRO)) return null;
    return {
      registroPendiente: reserva, registroIntentos: String(intentos + 1),
      registroHistorial: conHistorial(actual, phoneId, [...previos, Date.now()]),
    };
  });
  if (!reservado) return pendiente();
  // Última mirada: si entre medias han desconectado o cambiado algo, no se llama.
  const ahora = await dbGetIntegracionConfig(studioId, 'WHATSAPP');
  if (!ahora?.activo || ahora.config.token !== token || ahora.config.registroPendiente !== reserva) return 'pendiente';

  // El PIN de dos pasos se deriva (no hay que guardarlo): al reconectar el mismo número sale el mismo.
  const huella = createHmac('sha256', process.env.META_APP_SECRET ?? '').update(`pin:${phoneId}`).digest();
  const registro = await registrarNumeroWhatsApp(token, phoneId, String(huella.readUInt32BE(0) % 1_000_000).padStart(6, '0'));
  // Registrado según Meta: se confirma leyendo su estado, no por la respuesta del registro.
  if (registro.ok) {
    const despues = await leerEstadoNumero(token, phoneId);
    if (despues.ok && despues.estado === 'CONNECTED') {
      const hecho = { registrado: phoneId, registroPendiente: '', registroIntentos: '' };
      if (await dbActualizarConfigWhatsapp(studioId, token, hecho)) { await salud(hecho); return 'confirmado'; }
    }
    return pendiente();
  }
  Sentry.captureMessage('[whatsapp registro] no se pudo registrar el número', {
    level: 'warning', extra: { studioId, codigo: registro.codigo, error: registro.error },
  });
  const motivo = motivoDeBloqueo(registro.codigo);
  if (motivo === 'limite') {
    // Meta ya no admite más en 72 h: se da el cupo por gastado.
    return pendiente({ registroHistorial: conHistorial(ahora.config, phoneId, Array<number>(MAX_REGISTROS).fill(Date.now())) });
  }
  if (motivo) return pendiente({ registroBloqueado: motivo });
  // Al conectar se puede volver a probar enseguida; el barrido espera a que caduque la reserva.
  return pendiente(alConectar ? { registroPendiente: `${phoneId}|0` } : {});
}
