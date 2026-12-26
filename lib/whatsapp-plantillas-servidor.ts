import 'server-only';
import { dbActualizarConfigWhatsapp, dbGetIntegracionConfig, dbWhatsappPorMeta } from '@/lib/db/supabase-data-admin';
import { crearPlantillaWhatsApp, listarPlantillasWhatsApp } from '@/lib/whatsapp';
import { CLAVE_ESTADOS, PLANTILLAS, leerEstados, planificarPlantillas, type EstadoPlantilla, type TipoPlantilla } from '@/lib/whatsapp-plantillas';
import { altaWhatsappAutorizada } from '@/lib/whatsapp-chat/interruptor';
import * as Sentry from '@sentry/nextjs';

export type ResultadoPlantillas =
  | { ok: true; estados: Record<TipoPlantilla, EstadoPlantilla> }
  | { ok: false; error: string };

/**
 * Crea en la cuenta del estudio las plantillas que falten y apunta cuáles están ya aprobadas. Solo para conexiones hechas por
 * Meta (con `wabaId` y token de la app de Tentare).
 */
export async function sincronizarPlantillas(studioId: string): Promise<ResultadoPlantillas> {
  // La misma puerta que el alta: fuera de la lista no se habla con Meta.
  if (!altaWhatsappAutorizada(studioId)) return { ok: false, error: 'La conexión con Meta aún no está disponible para tu estudio.' };
  const fila = await dbGetIntegracionConfig(studioId, 'WHATSAPP');
  const config = fila?.config ?? {};
  const { token, wabaId } = config;
  if (!fila?.activo || !token || !wabaId) return { ok: false, error: 'WhatsApp no está conectado con Meta.' };

  const remotas = await listarPlantillasWhatsApp(token, wabaId);
  if (!remotas) return { ok: false, error: 'Meta no responde ahora. Vuelve a intentarlo en unos minutos.' };

  const plan = planificarPlantillas(config, remotas);
  for (const { tipo, plantilla } of plan.crear) {
    const r = await crearPlantillaWhatsApp(token, wabaId, plantilla);
    if (r.ok) plan.estados[tipo] = 'EN_REVISION';
    else Sentry.captureMessage('[whatsapp plantillas] Meta no ha creado la plantilla', {
      level: 'warning', extra: { studioId, tipo, error: r.error },
    });
  }
  const guardado = await dbActualizarConfigWhatsapp(studioId, token, { ...plan.cambios, [CLAVE_ESTADOS]: JSON.stringify(plan.estados) });
  return guardado ? { ok: true, estados: plan.estados } : { ok: false, error: 'No se ha podido guardar.' };
}

/** Los estudios que tienen alguna plantilla en revisión (o sin crear): cuando Meta la apruebe, se empieza a usar sola. */
export async function sincronizarPlantillasPendientes(): Promise<void> {
  const pendientes = (await dbWhatsappPorMeta()).filter(({ studioId, config }) => {
    if (!altaWhatsappAutorizada(studioId)) return false;
    const estados = leerEstados(config);
    return PLANTILLAS.some((p) => estados[p.tipo] !== 'APROBADA' && estados[p.tipo] !== 'RECHAZADA');
  });
  // Orden al azar: un estudio atascado no puede quedarse siempre delante de los demás.
  for (const { studioId } of pendientes.sort(() => Math.random() - 0.5).slice(0, 20)) await sincronizarPlantillas(studioId);
}
