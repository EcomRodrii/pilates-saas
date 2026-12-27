import 'server-only';
import { dbActualizarConfigWhatsapp, dbGetIntegracionConfig, dbWhatsappPorMeta } from '@/lib/db/supabase-data-admin';
import { crearPlantillaWhatsApp, listarPlantillasWhatsApp } from '@/lib/whatsapp';
import { CLAVE_ESTADOS, MAX_FALLOS_PLANTILLAS, PLANTILLAS, planificarPlantillas, proximaRevision, type EstadoPlantilla, type TipoPlantilla } from '@/lib/whatsapp-plantillas';
import { altaWhatsappAutorizada } from '@/lib/whatsapp-chat/interruptor';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { registrarSaludIntegracion } from '@/lib/integraciones/registrar-salud';
import { MENSAJE_SIN_PERMISO, esAltaConMeta } from '@/lib/whatsapp-coexistencia';
import { asegurarRegistro } from '@/lib/whatsapp-registro-servidor';
import * as Sentry from '@sentry/nextjs';

export type ResultadoPlantillas =
  | { ok: true; activado: boolean; estados: Partial<Record<TipoPlantilla, EstadoPlantilla>>; detenida?: boolean }
  | { ok: false; error: string };

/**
 * Crea en la cuenta del estudio las plantillas que falten y apunta cuáles están ya aprobadas. Solo para conexiones hechas por
 * Meta que lo tienen activado (las nuevas, o las que la propietaria activa): a las demás ni se les crea ni se les cambia nada.
 */
export async function sincronizarPlantillas(studioId: string, { activar = false, reintentar = false } = {}): Promise<ResultadoPlantillas> {
  // La misma puerta que el alta: fuera de la lista no se habla con Meta.
  if (!altaWhatsappAutorizada(studioId)) return { ok: false, error: 'La conexión con Meta aún no está disponible para tu estudio.' };
  const fila = await dbGetIntegracionConfig(studioId, 'WHATSAPP');
  const config = fila?.config ?? {};
  const { token, wabaId } = config;
  if (!fila?.activo || !token || !wabaId) return { ok: false, error: 'WhatsApp no está conectado con Meta.' };
  if (activar && config.mensajesAutomaticos !== 'true') {
    if (!(await dbActualizarConfigWhatsapp(studioId, token, { mensajesAutomaticos: 'true' }))) return { ok: false, error: 'No se ha podido guardar.' };
  } else if (config.mensajesAutomaticos !== 'true') {
    return { ok: true, activado: false, estados: {} };
  }

  const fallos = Number(config.plantillasFallos) || 0;
  const creacionFallos = reintentar ? 0 : Number(config.plantillasCreacionFallos) || 0;
  const tocaba = reintentar || (config.plantillasRevisarEn ?? '') <= new Date().toISOString();
  // Antes de que toque (abrir la pantalla) no se gastan intentos ni se mueve la próxima revisión automática.
  const siguiente = (estados: EstadoPlantilla[]) => tocaba
    ? proximaRevision(estados, fallos, Date.now())
    : { revisarEn: config.plantillasRevisarEn ?? '', fallos: config.plantillasFallos ?? '' };
  const textos = (c: Record<string, string>) => PLANTILLAS.map((p) => c[p.claveTexto] ?? '').join('\n');
  // Si entre medias han cambiado un texto, se queda para revisar ya.
  const guardar = (cambios: Record<string, string>, revision: { revisarEn: string; fallos: string }, creacion = String(creacionFallos)) =>
    dbActualizarConfigWhatsapp(studioId, token, (actual) => ({
      ...cambios,
      ...(textos(actual) === textos(config)
        ? { plantillasRevisarEn: revision.revisarEn, plantillasFallos: revision.fallos, plantillasCreacionFallos: creacion }
        : { plantillasRevisarEn: '', plantillasFallos: '', plantillasCreacionFallos: '' }),
    }));

  const remotas = await listarPlantillasWhatsApp(token, wabaId);
  if (!Array.isArray(remotas)) {
    await guardar({}, siguiente([]));
    // La revisión periódica es también la que se entera, sin que nadie pruebe, de que Meta retiró el acceso.
    if (remotas === 'sin-permiso') {
      if (esAltaConMeta(config)) await dbActualizarConfigWhatsapp(studioId, token, { permisoRetirado: new Date().toISOString() });
      const admin = getSupabaseAdmin();
      if (admin) await registrarSaludIntegracion(admin, studioId, 'WHATSAPP', { ok: false, error: MENSAJE_SIN_PERMISO });
      return { ok: false, error: MENSAJE_SIN_PERMISO };
    }
    return { ok: false, error: 'Meta no responde ahora. Vuelve a intentarlo en unos minutos.' };
  }

  const plan = planificarPlantillas(config, remotas);
  const intentar = creacionFallos < MAX_FALLOS_PLANTILLAS;
  let fallida = false;
  for (const { tipo, plantilla } of intentar ? plan.crear : []) {
    const r = await crearPlantillaWhatsApp(token, wabaId, plantilla);
    if (r.ok) plan.estados[tipo] = 'EN_REVISION';
    else {
      fallida = true;
      Sentry.captureMessage('[whatsapp plantillas] Meta no ha creado la plantilla', {
        level: 'warning', extra: { studioId, tipo, error: r.error },
      });
    }
  }
  const nuevos = !plan.crear.length ? 0 : !intentar ? creacionFallos : fallida ? creacionFallos + (tocaba ? 1 : 0) : 0;
  const guardado = await guardar(
    { ...plan.cambios, [CLAVE_ESTADOS]: JSON.stringify(plan.estados) },
    siguiente(Object.values(plan.estados)), String(nuevos),
  );
  const detenida = plan.crear.length > 0 && nuevos >= MAX_FALLOS_PLANTILLAS;
  return guardado ? { ok: true, activado: true, estados: plan.estados, ...(detenida ? { detenida } : {}) } : { ok: false, error: 'No se ha podido guardar.' };
}

/** Los estudios activados a los que ya les toca volver a preguntar a Meta, los más atrasados primero. */
export async function sincronizarPlantillasPendientes(): Promise<void> {
  const ahora = new Date().toISOString();
  const conectados = await dbWhatsappPorMeta();
  // Números a medio activar: se reconcilian con Meta (asegurarRegistro decide si toca).
  const aMedias = conectados.filter((c) => !!c.config.registroPendiente && !c.config.registroBloqueado);
  // Al azar: los que no avanzan no pueden quedarse siempre delante.
  for (const { studioId } of aMedias.sort(() => Math.random() - 0.5).slice(0, 20)) await asegurarRegistro(studioId);
  const pendientes = conectados
    .filter(({ studioId, config }) => config.mensajesAutomaticos === 'true' && altaWhatsappAutorizada(studioId) && config.registroBloqueado !== 'permiso'
      && (config.plantillasRevisarEn ?? '') <= ahora)
    .sort((a, b) => (a.config.plantillasRevisarEn ?? '').localeCompare(b.config.plantillasRevisarEn ?? ''));
  for (const { studioId } of pendientes.slice(0, 20)) await sincronizarPlantillas(studioId);
}
