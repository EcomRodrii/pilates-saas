// ─────────────────────────────────────────────────────────────────────────────
// Notification Engine — bonos a punto de caducar / clientas inactivas.
//
// Piloto de arquitectura (2026-08-11): salió de Inngest a pg_cron (bucket A).
// El fan-out por estudio de Inngest (un evento por estudio → worker) se
// colapsa en un simple bucle: con ~10 estudios activos y sin llamadas
// externas pesadas por estudio, un `for` dentro de la misma invocación es
// más simple que una cola, y ya no hace falta pagar por cada paso.
// ─────────────────────────────────────────────────────────────────────────────
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { esDePagoUnico } from '@/lib/bolsas';
import { fetchAllRows } from '@/lib/supabase-data';
import { idsEstudios } from '@/lib/inngest/estudios.ts';
import { publish } from '@/lib/notifications/engine';
import { EVENTOS } from '@/lib/notifications/catalog';
import { apuntadaDespuesDeLaClase } from '@/lib/engines/senales-inactividad';
import { fechaCortaEstudio, hoyEnEstudio, masDias } from '@/lib/utils';
import type { SupabaseClient } from '@supabase/supabase-js';

const fecha = (d: string) => fechaCortaEstudio(new Date(d + 'T12:00:00Z'));

// ⚠️ Ninguna lectura de este fichero puede tragarse su `error` ni leer sin
// paginar. Se tragaban los dos: un fallo de PostgREST dejaba `data: null`, el
// bucle iteraba `[]` y el barrido devolvía `{publicados: 0}` con un 200 — «no
// había a quién avisar» y «no he podido mirar» se leían igual. Y aunque las
// lecturas van acotadas a UN estudio, las de `sesiones` (180 días) y `reservas`
// pasan de mil filas en un estudio activo, y PostgREST corta ahí EN SILENCIO:
// el mapa de última asistencia salía falso y con él la lista de inactivas.
//
// Los errores se PROPAGAN: las rutas de cron (app/api/cron/notif-bonos y
// notif-inactivas) los convierten en 500 + Sentry, que es lo que hace visible
// un barrido que no ha barrido nada.
function exigir(error: { message: string } | null, que: string): void {
  if (error) throw new Error(`${que}: ${error.message}`);
}

// PostgREST mete los valores de `.in()` en la URL: con 180 días de sesiones de
// un estudio activo la lista pasa de mil UUID (~37 KB) y el proxy responde 414.
// Se trocea, y cada trozo va paginado. Mismo criterio que `enLotes` de
// lib/notifications/process.ts.
const IDS_POR_CONSULTA = 100;

async function leerEnLotes<T>(
  studioId: string, tabla: string, ids: string[],
  consulta: (lote: string[], from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const filas: T[] = [];
  for (let i = 0; i < ids.length; i += IDS_POR_CONSULTA) {
    const lote = ids.slice(i, i + IDS_POR_CONSULTA);
    const { data, error } = await fetchAllRows<T>(studioId, tabla, (from, to) => consulta(lote, from, to));
    exigir(error, `leyendo ${tabla}`);
    filas.push(...data);
  }
  return filas;
}

async function estudiosIds(admin: SupabaseClient): Promise<string[]> {
  return (await idsEstudios(admin)).map((s) => s.id);
}

// ── Bonos a punto de caducar: suscripciones ACTIVA con sesiones y fecha_fin ≤7d ─
export async function barrerBonosPorCaducar(): Promise<{ estudios: number; publicados: number } | { skipped: string }> {
  const admin = getSupabaseAdmin();
  if (!admin) return { skipped: 'sin service-role' };
  const studios = await estudiosIds(admin);
  let publicados = 0;
  for (const studioId of studios) publicados += (await bonos(admin, studioId)).publicados;
  return { estudios: studios.length, publicados };
}

/** Un bono vivo (con sesiones) que caduca entre `desde` y `hasta`, ambos incluidos. */
export interface BonoPorCaducar {
  id: string;
  socio_id: string | null;
  plan_id: string | null;
  fecha_fin: string;
  sesiones_restantes: number;
  bolsas?: unknown;
}

/**
 * Los bonos ACTIVA con sesiones por gastar que caducan en el tramo, acotados al
 * estudio y paginados. La comparten el aviso de este cron y la herramienta
 * «bonos por caducar» del asistente: una sola definición de «a punto de caducar».
 * Lanza si la lectura falla (`exigir`): «no he podido mirar» no es «no hay».
 */
export async function leerBonosPorCaducar(
  admin: SupabaseClient, studioId: string, tramo: { desde: string; hasta: string },
): Promise<BonoPorCaducar[]> {
  const subsR = await fetchAllRows<BonoPorCaducar>(
    studioId, 'suscripciones',
    (from, to) => admin.from('suscripciones').select('id, socio_id, plan_id, fecha_fin, sesiones_restantes, bolsas')
      .eq('studio_id', studioId).eq('estado', 'ACTIVA')
      .not('sesiones_restantes', 'is', null).gt('sesiones_restantes', 0)
      .not('fecha_fin', 'is', null).gte('fecha_fin', tramo.desde).lte('fecha_fin', tramo.hasta)
      .order('id').range(from, to),
  );
  exigir(subsR.error, 'leyendo suscripciones');
  return subsR.data;
}

async function bonos(admin: SupabaseClient, studioId: string) {
  // La ventana [hoy, hoy + 7] en días del ESTUDIO, como la herramienta del
  // asistente. Con el de UTC, un barrido entre las 00:00 y las 02:00 de Madrid
  // avisaba de un bono que caducó ayer. A las 09:00 UTC del cron no cambia nada:
  // ahí los dos días coinciden.
  const hoy = hoyEnEstudio();
  const en7 = masDias(hoy, 7);
  const [subs, studioR] = await Promise.all([
    leerBonosPorCaducar(admin, studioId, { desde: hoy, hasta: en7 }),
    admin.from('studios').select('slug').eq('id', studioId).maybeSingle(),
  ]);
  exigir(studioR.error, 'leyendo el estudio');
  const slug = (studioR.data?.slug as string | null) ?? '';
  let publicados = 0;
  // De un bono de pago único no se dice «Renueva»: no se renueva. Lo es por su foto o porque su tarifa reparte hoy.
  const planIds = [...new Set(subs.flatMap((s) => (s.bolsas == null && s.plan_id ? [s.plan_id] : [])))];
  const planesR = planIds.length
    ? await admin.from('planes_tarifa').select('id, tipo, reparto_sesiones').eq('studio_id', studioId).in('id', planIds)
    : { data: [], error: null };
  exigir(planesR.error, 'leyendo las tarifas');
  const planes = new Map((planesR.data ?? []).map((p) => [p.id as string, { tipo: p.tipo as string, reparto: p.reparto_sesiones as unknown }]));
  for (const su of subs) {
    if (!su.socio_id) continue;
    await publish({
      type: EVENTOS.BONO_POR_CADUCAR, studioId,
      data: {
        sesiones: su.sesiones_restantes, fecha: fecha(su.fecha_fin as string), slug, socioId: su.socio_id,
        seguir: esDePagoUnico(su.bolsas, planes.get(su.plan_id ?? '')) ? 'Úsalas antes: este bono no se renueva.' : 'Renueva para no perderlas.',
      },
      resource: { type: 'suscripcion', id: su.id as string },
      dedupKey: `bono-caduca:${su.id}`,
    });
    publicados++;
  }
  return { publicados };
}

// ── Clientas inactivas: última asistencia hace 30-180 días (se avisa a la dueña) ─
export async function barrerClientasInactivas(): Promise<{ estudios: number; publicados: number } | { skipped: string }> {
  const admin = getSupabaseAdmin();
  if (!admin) return { skipped: 'sin service-role' };
  const studios = await estudiosIds(admin);
  let publicados = 0;
  for (const studioId of studios) publicados += (await inactivas(admin, studioId)).publicados;
  return { estudios: studios.length, publicados };
}

/**
 * La última visita de cada socia que lleva sin venir desde antes de `limite`. Sin las
 * que la tienen importada: al incorporar un historial no se avisa de golpe de media
 * cartera (mismo criterio que las automatizaciones, `ausenciasSinAviso`).
 */
export function inactivasQueAvisar(
  reservas: readonly { socio_id: string | null; sesion_id: string; creado_en: string }[],
  claseById: ReadonlyMap<string, { inicio: string; fin: string }>, limite: number,
): Map<string, number> {
  const ultima = new Map<string, { t: number; importada: boolean }>();
  for (const r of reservas) {
    const clase = claseById.get(r.sesion_id);
    if (!clase || !r.socio_id) continue;
    const t = new Date(clase.inicio).getTime();
    if (t > (ultima.get(r.socio_id)?.t ?? 0)) ultima.set(r.socio_id, { t, importada: apuntadaDespuesDeLaClase(r.creado_en, clase.fin) });
  }
  return new Map([...ultima].filter(([, u]) => u.t < limite && !u.importada).map(([id, u]) => [id, u.t]));
}

/** Un estudio. Exportada para probarla contra Postgres sin barrer los demás. */
export async function inactivas(admin: SupabaseClient, studioId: string) {
  const ahora = Date.now();
  const hace180 = new Date(ahora - 180 * 24 * 3600_000).toISOString();
  const hace30 = ahora - 30 * 24 * 3600_000;
  // Sesiones pasadas del estudio en la ventana (para acotar el escaneo).
  const sesionesR = await fetchAllRows<{ id: string; inicio: string; fin: string }>(
    studioId, 'sesiones',
    (from, to) => admin.from('sesiones').select('id, inicio, fin')
      .eq('studio_id', studioId).gte('inicio', hace180).lte('inicio', new Date(ahora).toISOString()).order('id').range(from, to),
  );
  exigir(sesionesR.error, 'leyendo sesiones');
  const sesiones = sesionesR.data;
  if (!sesiones.length) return { publicados: 0 };
  const claseById = new Map(sesiones.map((s) => [s.id, s]));
  const reservas = await leerEnLotes<{ socio_id: string | null; sesion_id: string; creado_en: string }>(
    studioId, 'reservas', [...claseById.keys()],
    (lote, from, to) => admin.from('reservas').select('socio_id, sesion_id, creado_en')
      .eq('studio_id', studioId).in('estado', ['ASISTIDA', 'CONFIRMADA']).in('sesion_id', lote).order('id').range(from, to),
  );
  const ultima = inactivasQueAvisar(reservas, claseById, hace30);
  const idsInactivas = [...ultima.keys()];
  if (!idsInactivas.length) return { publicados: 0 };
  const socios = await leerEnLotes<{ id: string; nombre: string | null; apellidos: string | null }>(
    studioId, 'socios', idsInactivas,
    (lote, from, to) => admin.from('socios').select('id, nombre, apellidos')
      .eq('studio_id', studioId).in('id', lote).order('id').range(from, to),
  );
  const nombre = new Map(socios.map((s) => [s.id as string, `${s.nombre ?? ''} ${s.apellidos ?? ''}`.trim() || 'Un cliente']));
  let publicados = 0;
  for (const [socioId, vino] of ultima) {
    const dias = Math.floor((ahora - vino) / (24 * 3600_000));
    await publish({
      type: EVENTOS.SOCIA_INACTIVA, studioId,
      data: { socia: nombre.get(socioId) ?? 'Un cliente', dias, socioId },
      resource: { type: 'socio', id: socioId },
      // Por su última visita y no por mes: una ausencia, un aviso.
      dedupKey: `inactiva:${socioId}:${hoyEnEstudio(new Date(vino))}`,
    });
    publicados++;
  }
  return { publicados };
}
