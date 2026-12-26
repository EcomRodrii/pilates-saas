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
 * El aviso de Meta es de la CUENTA y no dice el número. Si en esa cuenta hay varios números conectados (varias sedes), se
 * pregunta a Meta por cada uno: se respeta el que siga conectado y en su móvil. Si Meta no contesta, no se corta a ciegas.
 */
export async function desconectarPorAviso(admin: SupabaseClient, aviso: AvisoDeCuenta): Promise<boolean> {
  // También las apagadas: cuentan para saber cuántos números tiene la cuenta, aunque sobre ellas no se actúe.
  const { data, error } = await admin.from('integraciones').select('studio_id, activo')
    .eq('tipo', 'WHATSAPP').eq('config->>wabaId', aviso.wabaId);
  if (error) return false;

  // Los números de la cuenta se cuentan TODOS, también los ya marcados: si no, al repetirse el aviso la sede que quedaba
  // parecería la única y se cortaría sin preguntar.
  const numeros = new Set<string>();
  const alcanzadas: { studioId: string; config: Record<string, string> }[] = [];
  let ilegible = false;
  let aplicado = true;
  for (const fila of data ?? []) {
    const studioId = fila.studio_id as string;
    // Sin poder leer una sede (base caída, sin clave de cifrado) no se da por recibido, pero las demás se atienden igual.
    const config = (await dbGetIntegracionConfig(studioId, 'WHATSAPP'))?.config;
    if (!config?.token) {
      ilegible = true;
      if (fila.activo) aplicado = false;
      continue;
    }
    if (config.conectadoEn) numeros.add(config.phoneId);
    if (fila.activo && afectaAConexion(config, aviso)) alcanzadas.push({ studioId, config });
  }

  const variosNumeros = ilegible || numeros.size > 1;
  for (const { studioId, config } of alcanzadas) {
    if (variosNumeros) {
      const numero = await leerEstadoNumero(config.token, config.phoneId);
      if (numero.ok && numero.estado === 'CONNECTED' && numero.enApp === true) continue;
      // Una caída o un límite de Meta no son una respuesta: se deja como está y que repita el aviso.
      if (!numero.ok && !numero.sinPermiso && !numero.sinAcceso) { aplicado = false; continue; }
    }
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
