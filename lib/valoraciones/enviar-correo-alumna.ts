// Envío del correo de valoración a UNA alumna (cuerpo del step `valorar-<clase>-<socia>`).
// Aislado con dependencias inyectables para probar reanudación, borradas y fallos sin Supabase ni Resend.
// Orden deliberado: 1) revalidar, 2) RELEER la ficha, 3) reclamar, 4) enviar. Si la lectura falla o la ficha
// ya no sirve, no se consume el reclamo (un reintento de Inngest podría entonces no enviar nunca).
import { ajustesConfirmados, decidirEnvioCorreo } from '@/lib/valoraciones/elegibilidad';
import { firmarTokenValoracion } from '@/lib/valoraciones/token';
import { appUrl } from '@/lib/app-url';
import { fechaLargaEstudio, horaEstudio } from '@/lib/utils';
import { VENTANA_REENVIO_MS, type Reclamo } from '@/lib/valoraciones/solicitud';
import { claveEnvio, type TipoEnvio } from '@/lib/valoraciones/marcador-envio';

/** Qué devolver si la constancia ya zanja el asunto; `null` si se puede seguir intentando. */
function desenlace(t: TipoEnvio | null): ResultadoCorreo | null {
  if (t === 'valoracion-enviada' || t === 'valoracion-resuelta-enviada') return ENVIADO;
  if (t === 'valoracion-resuelta-no-enviada') return NO_ENVIADO;
  return t === 'valoracion-por-conciliar' ? CONCILIAR : null;
}

/** Lo único que devuelve el paso (es lo que guarda Inngest en el camino de hoy). */
export const NO_ENVIADO = 0, ENVIADO = 1, CONCILIAR = 2;
export type ResultadoCorreo = typeof NO_ENVIADO | typeof ENVIADO | typeof CONCILIAR;

type Admin = NonNullable<ReturnType<typeof import('@/lib/db/supabase-admin').getSupabaseAdmin>>;

export interface DepsCorreoValoracion {
  solicitudDeCombinacion: (admin: Admin, p: { studioId: string; socioId: string; tipoClaseId: string | null; instructorId: string | null }) => Promise<{ estado: string; canal: string } | null>;
  reclamarEnvioCorreo: (admin: Admin, solicitudId: string, tanda?: string) => Promise<Reclamo>;
  leerEnvio: (admin: Admin, clave: string) => Promise<TipoEnvio | null>;
  anotarEnvio: (admin: Admin, clave: string, tipo: 'valoracion-sin-confirmar' | 'valoracion-por-conciliar' | 'valoracion-enviada' | 'valoracion-no-enviada') => Promise<TipoEnvio>;
  sociasOpuestas: (admin: Admin, studioId: string, socioIds: string[]) => Promise<Set<string>>;
  liberarEnvioCorreo: (admin: Admin, solicitudId: string) => Promise<void>;
  enviar: (p: { to: string; toName: string; marca: never; replyTo: never; claseNombre: string; cuando: string; instructorNombre: string; url: string; idempotencyKey?: string }) => Promise<unknown>;
}

function cuandoTexto(inicio: string): string {
  const d = new Date(inicio);
  const fecha = fechaLargaEstudio(d);
  return `${fecha.charAt(0).toUpperCase()}${fecha.slice(1)} · ${horaEstudio(d)}`;
}

export async function enviarCorreoValoracionAlumna(
  admin: Admin,
  p: {
    studioId: string;
    clase: { id: string; inicio: string; tipo_clase_id: string | null; instructor_id: string | null };
    alumna: { socio_id: string; solicitudId?: string | null };
    datos: { claseNombre: string; marca: unknown; replyTo?: unknown };
    /** `nowISO` del barrido: igual en cada reintento. */
    tanda: string;
    /** El envío pudo intentarlo una versión anterior, sin clave de idempotencia: no se puede repetir a ciegas. */
    dudoso?: boolean;
  },
  deps: DepsCorreoValoracion,
): Promise<ResultadoCorreo> {
  const { studioId, clase: c, alumna: a, datos, tanda, dudoso } = p;

  // La constancia manda: lo confirmado o ya resuelto no se vuelve a enviar, y lo dudoso no se reintenta solo.
  const clave = claveEnvio(c.id, a.socio_id);
  const anotado = await deps.leerEnvio(admin, clave);
  const cerrado = desenlace(anotado);
  if (cerrado !== null) return cerrado;
  // Si mientras tanto otra ejecución la confirmó o se resolvió a mano, manda eso.
  const aConciliar = async (): Promise<ResultadoCorreo> =>
    desenlace(await deps.anotarEnvio(admin, clave, 'valoracion-por-conciliar')) ?? CONCILIAR;
  // Puede haberse opuesto entre que se preparó la clase y este envío.
  if ((await deps.sociasOpuestas(admin, studioId, [a.socio_id])).has(a.socio_id)) return NO_ENVIADO;

  if (a.solicitudId) {
    // Revalida AHORA (estado y ajustes de este momento): tras valorar, descartar o apagar el correo, no se contacta a nadie.
    const [v, ajustesAhora] = await Promise.all([
      deps.solicitudDeCombinacion(admin, { studioId, socioId: a.socio_id, tipoClaseId: c.tipo_clase_id, instructorId: c.instructor_id }),
      admin.from('studios').select('pedir_valoracion_por_email, app_pide_valoracion').eq('id', studioId).maybeSingle(),
    ]);

    const decision = decidirEnvioCorreo({
      solicitud: v ? { estado: v.estado as never, canal: v.canal as never, correoEnviado: false } : null,
      ajustes: ajustesConfirmados(ajustesAhora.data, ajustesAhora.error),
    });
    if (!decision.enviar) return NO_ENVIADO;
  }
  // Datos de la alumna y de la instructora: se leen dentro del paso (no viajan en resultados de pasos anteriores).
  const [{ data: ficha, error: errFicha }, { data: instr }] = await Promise.all([
    admin.from('socios').select('nombre, apellidos, email').eq('id', a.socio_id).eq('studio_id', studioId).is('borrado_en', null).maybeSingle(),
    admin.from('instructores').select('nombre').eq('id', c.instructor_id).maybeSingle(),
  ]);
  if (errFicha) throw new Error(`socios: ${errFicha.message}`);
  if (!ficha?.email) return NO_ENVIADO; // borrada o sin email: sin reclamo consumido
  if (dudoso) return aConciliar();
  // `solicitudId` vacío = migración sin aplicar: no hay reclamo, así que fuera de la ventana no se sabe si ya salió.
  let reclamo: Reclamo = 'nueva';
  // ANTES de reclamar y enviar: si todo lo demás se cae, queda esta fila abierta.
  // Se reabre una «no enviada» (este intento también puede quedar sin confirmar). Si entretanto se cerró, no se envía.
  const abierto = desenlace(await deps.anotarEnvio(admin, clave, 'valoracion-sin-confirmar'));
  if (abierto !== null) return abierto;
  // Solo quien abrió la fila puede darla por no enviada: si venía abierta, un intento anterior pudo salir.
  const abiertaAqui = anotado !== 'valoracion-sin-confirmar';
  if (a.solicitudId) reclamo = await deps.reclamarEnvioCorreo(admin, a.solicitudId, tanda);
  else if (Date.now() - Date.parse(tanda) >= VENTANA_REENVIO_MS) return aConciliar();
  if (reclamo === 'no_toca') {
    if (abiertaAqui) await deps.anotarEnvio(admin, clave, 'valoracion-no-enviada');
    return NO_ENVIADO;
  }
  if (reclamo === 'incierta') return aConciliar();
  // Con la hora de la tanda el enlace sale idéntico al reintentar: la clave de idempotencia exige el mismo contenido.
  const token = firmarTokenValoracion(studioId, a.socio_id, c.id, Date.parse(tanda));
  const r = await deps.enviar({
    to: ficha.email as string,
    toName: `${ficha.nombre as string} ${(ficha.apellidos as string | null) ?? ''}`.trim(),
    marca: datos.marca as never,
    replyTo: datos.replyTo as never,
    claseNombre: datos.claseNombre,
    cuando: cuandoTexto(c.inicio),
    instructorNombre: (instr?.nombre as string | null) ?? '',
    url: `${appUrl()}/valorar/${token}`,
    idempotencyKey: `valoracion/${c.id}/${a.socio_id}`,
  }) as { ok?: boolean; skipped?: boolean; error?: string; rechazado?: boolean; yaUsada?: boolean };
  if (r.ok) {
    // Si no se puede cerrar, la fila sigue abierta y saldrá en la lista: mejor mirarla de más que darla por hecha.
    await deps.anotarEnvio(admin, clave, 'valoracion-enviada').catch(() => {});
    return ENVIADO;
  }
  // `skipped` (Resend sin configurar) no se reintenta.
  if (r.skipped) {
    if (abiertaAqui) await deps.anotarEnvio(admin, clave, 'valoracion-no-enviada').catch(() => {});
    return NO_ENVIADO;
  }
  if (r.yaUsada) return aConciliar();
  // Solo se suelta si consta que no se aceptó Y era el primer intento: si no, el reclamo se queda y decide la tanda.
  if (r.rechazado && reclamo === 'nueva' && abiertaAqui) {
    if (a.solicitudId) await deps.liberarEnvioCorreo(admin, a.solicitudId);
    await deps.anotarEnvio(admin, clave, 'valoracion-no-enviada').catch(() => {});
  }
  // Lanzando, para que se reintente solo este paso.
  throw new Error(`enviarEmailPedirValoracion: ${r.error ?? 'fallo desconocido'}`);
}
