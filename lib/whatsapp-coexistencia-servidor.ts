// Coexistencia, lado servidor: la desconexión que avisa Meta y las dos sincronizaciones. No guarda ni registra contactos ni
// historial.
import * as Sentry from '@sentry/nextjs';
import type { SupabaseClient } from '@supabase/supabase-js';
import { dbActualizarConfigWhatsapp, dbGetIntegracionConfig } from '@/lib/db/supabase-data-admin';
import { registrarSaludIntegracion } from '@/lib/integraciones/registrar-salud';
import { leerEstadoNumero, pedirSincronizacionWhatsApp } from '@/lib/whatsapp';
import {
  PLAZO_SINCRONIZACION_MS, SINCRONIZACIONES, afectaAConexion, conectadoEnCoexistencia, estadoCoexistencia, sincronizacionAutorizada,
  type AvisoDeCuenta,
} from '@/lib/whatsapp-coexistencia';

/**
 * `false` = no se ha podido aplicar (que Meta lo repita). Repetirlo no cambia nada.
 *
 * El aviso de Meta es de la CUENTA y no dice el número, y en una cuenta puede haber varias sedes. Antes de cortar una se le
 * pregunta a Meta por su número, siempre: contar cuántas hay no sirve (una desconectada en Tentare ya no dice de qué cuenta era).
 */
export async function desconectarPorAviso(admin: SupabaseClient, aviso: AvisoDeCuenta): Promise<boolean> {
  const { data, error } = await admin.from('integraciones').select('studio_id')
    .eq('tipo', 'WHATSAPP').eq('activo', true).eq('config->>wabaId', aviso.wabaId);
  if (error) return false;

  let aplicado = true;
  let alcanzadas = 0;
  for (const fila of data ?? []) {
    const studioId = fila.studio_id as string;
    // Sin poder leer una sede (base caída, sin clave de cifrado) no se da por recibido, pero las demás se atienden igual.
    const config = (await dbGetIntegracionConfig(studioId, 'WHATSAPP'))?.config;
    if (!config?.token) { aplicado = false; continue; }
    if (!afectaAConexion(config, aviso)) continue;
    alcanzadas++;
    const numero = await leerEstadoNumero(config.token, config.phoneId);
    // Sigue conectado (y, si usa el móvil, sigue en él): no se toca. `enApp` no se le exige a quien nunca lo usó.
    if (numero.ok && numero.estado === 'CONNECTED' && (!conectadoEnCoexistencia(config) || numero.enApp === true)) continue;
    // Una caída o un límite de Meta no son una respuesta: se deja como está y que repita el aviso.
    if (!numero.ok && !numero.sinPermiso && !numero.sinAcceso) { aplicado = false; continue; }
    let leida = false;
    let afecta = false;
    let marcado: Record<string, string> = {};
    const escrito = await dbActualizarConfigWhatsapp(studioId, null, (actual) => {
      leida = true;
      afecta = afectaAConexion(actual, aviso);
      marcado = { ...actual, desconectadoMeta: aviso.motivo };
      return afecta ? { desconectadoMeta: aviso.motivo } : null;
    });
    if (!escrito && (!leida || afecta)) aplicado = false;
    if (escrito) {
      await registrarSaludIntegracion(admin, studioId, 'WHATSAPP', { ok: false, error: estadoCoexistencia(marcado)!.texto });
    }
  }
  if (aplicado && !alcanzadas) Sentry.captureMessage('[whatsapp] aviso de cuenta sin conexión afectada', { level: 'info', extra: { evento: aviso.evento } });
  return aplicado;
}

/**
 * Pide contactos e historial. Meta solo admite cada petición UNA vez: se reserva antes de llamar, y solo se repite si Meta
 * contestó con un error (una red caída deja la petición «incierta» y no se repite).
 */
export async function sincronizarCoexistencia(studioId: string): Promise<void> {
  if (!sincronizacionAutorizada(studioId)) return;
  for (const [tipo, clave] of SINCRONIZACIONES) {
    const config = (await dbGetIntegracionConfig(studioId, 'WHATSAPP'))?.config;
    if (!config?.token || !config.phoneId || config.desconectadoMeta || !conectadoEnCoexistencia(config)) return;
    if (Date.now() >= Number(config.conectadoEn) + PLAZO_SINCRONIZACION_MS) return;
    const reservada = await dbActualizarConfigWhatsapp(studioId, config.token, (actual) =>
      actual.conectadoEn === config.conectadoEn && (!actual[clave] || actual[clave].startsWith('error:')) ? { [clave]: 'pidiendo' } : null);
    if (!reservada) continue;
    const r = await pedirSincronizacionWhatsApp(config.token, config.phoneId, tipo);
    const resultado = r.ok ? `pedida:${r.requestId}` : r.incierta ? 'incierta' : `error:${r.codigo ?? ''}`;
    await dbActualizarConfigWhatsapp(studioId, config.token, (actual) => actual.conectadoEn === config.conectadoEn ? { [clave]: resultado } : null);
    if (!r.ok) Sentry.captureMessage('[whatsapp coexistencia] sincronización sin aceptar', { level: 'warning', extra: { studioId, tipo, resultado } });
  }
}
