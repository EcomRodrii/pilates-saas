// ─────────────────────────────────────────────────────────────────────────────
// Pasar lista es opcional (migr 20260809020328, por tipo de clase desde
// 20260909210000): quien lo desactiva confía en que quien reserva viene, así
// que aquí es donde se cumple esa promesa — sin este barrido, una reserva
// CONFIRMADA se quedaría así para siempre porque nadie va a escanear nada.
//
// Se resuelve POR SESIÓN, no por estudio: `tipos_clase.requiere_checkin_qr`
// (NULL = hereda del estudio) permite que un mismo estudio pase lista en el
// Reformer de 6 plazas y no la pase en el Mat de 25.
//
// Por qué al TERMINAR la clase y no al confirmar la reserva: marcarla
// ASISTIDA en el momento de reservar rompería la cancelación normal (que
// opera sobre CONFIRMADA) y daría créditos/racha/referido por una clase que
// aún no ha ocurrido. Esperar a que la clase termine evita las dos cosas.
//
// Reutiliza `checkinPublico` tal cual (mismo camino que el escáner y el
// código de 6 caracteres): idempotente, ya comprueba `estado === 'CONFIRMADA'`
// por su cuenta — dos ejecuciones solapadas no duplican nada.
//
// Piloto de arquitectura (2026-08-11): salió de Inngest a pg_cron (bucket A,
// barrido sin estado por ítem). Ventana de búsqueda de 2h hacia atrás (no
// solo "desde la última ejecución"): si un tick se retrasa o falla, el
// siguiente sigue encontrando las sesiones que se quedaron sin marcar.
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { checkinPublico } from '@/lib/db/supabase-data-admin';
import { fetchAllRows } from '@/lib/supabase-data';
import { sesionesQueSeDanPorAsistidas } from '@/lib/checkin/pasar-lista';

const VENTANA_MS = 2 * 3600_000;

export async function marcarAsistidasAutomaticamente(): Promise<{ sesiones: number; reservasElegibles?: number; marcadas: number }> {
  const admin = getSupabaseAdmin();
  if (!admin) return { sesiones: 0, marcadas: 0 };
  const ahora = new Date();
  const desde = new Date(ahora.getTime() - VENTANA_MS).toISOString();

  // Paginado: query global (todos los estudios) y PostgREST corta a 1.000
  // filas en silencio. Una reserva truncada aquí se queda SIN marcar como
  // asistida, así que después el barrido de no-shows la da por ausente.
  const { data: sesiones } = await fetchAllRows<{ id: string; studio_id: string; tipo_clase_id: string | null }>(
    '(global)', 'sesiones',
    (from, to) => admin
      .from('sesiones')
      .select('id, studio_id, tipo_clase_id')
      .eq('cancelada', false)
      .gt('fin', desde)
      .lte('fin', ahora.toISOString())
      .order('id').range(from, to),
  );
  if (!sesiones.length) return { sesiones: 0, marcadas: 0 };

  const studioIds = [...new Set(sesiones.map(s => s.studio_id))];
  const { data: studios } = await fetchAllRows<{ id: string; requiere_checkin_qr: boolean | null }>(
    '(global)', 'studios',
    (from, to) => admin.from('studios').select('id, requiere_checkin_qr').in('id', studioIds).order('id').range(from, to),
  );
  // `?? true` es el mismo respaldo que usan el mapper y la UI: una columna sin
  // valor significa "se pasa lista", nunca "no hace falta". Equivocarse aquí
  // daría por asistida a gente que no vino.
  const pideQrElEstudio = new Map(studios.map(s => [s.id, s.requiere_checkin_qr ?? true]));

  // Override por tipo de clase (migr 20260909210000). Sin esto, un estudio que
  // SÍ pasa lista en general nunca marcaría las clases de un tipo que la tiene
  // desactivada, y esas reservas se quedarían CONFIRMADA para siempre — el bug
  // exacto que este barrido existe para evitar.
  const tipoIds = [...new Set(sesiones.map(s => s.tipo_clase_id).filter((t): t is string => !!t))];
  const { data: tipos } = tipoIds.length
    ? await fetchAllRows<{ id: string; requiere_checkin_qr: boolean | null }>(
      '(global)', 'tipos_clase',
      (from, to) => admin.from('tipos_clase').select('id, requiere_checkin_qr').in('id', tipoIds).order('id').range(from, to),
    )
    : { data: [] as { id: string; requiere_checkin_qr: boolean | null }[] };
  const overridePorTipo = new Map(tipos.map(t => [t.id, t.requiere_checkin_qr]));

  // La regla vive en `pasar-lista.ts`, aparte, para poder probarla sin base de
  // datos. Una sesión sin `tipo_clase_id` (la columna es nullable) no tiene de
  // dónde heredar más que del estudio — comportamiento de siempre.
  const sesionIdsElegibles = sesionesQueSeDanPorAsistidas(
    sesiones.map(s => ({ id: s.id, studioId: s.studio_id, tipoClaseId: s.tipo_clase_id })),
    pideQrElEstudio,
    overridePorTipo,
  );
  if (!sesionIdsElegibles.length) return { sesiones: sesiones.length, marcadas: 0 };

  const { data: reservas } = await fetchAllRows<{ id: string; studio_id: string }>(
    '(global)', 'reservas',
    (from, to) => admin
      .from('reservas')
      .select('id, studio_id')
      .in('sesion_id', sesionIdsElegibles)
      .eq('estado', 'CONFIRMADA')
      // Asistencia segura: lo que una persona corrigió (quitó la asistencia o el no-show) no se vuelve a marcar solo.
      .is('asistencia_correccion', null)
      .order('id').range(from, to),
  );

  let marcadas = 0;
  for (const r of reservas) {
    const res = await checkinPublico({ studioId: r.studio_id, reservaId: r.id, origen: 'SISTEMA' });
    if ('ok' in res) marcadas++;
  }
  return { sesiones: sesiones.length, reservasElegibles: reservas.length, marcadas };
}
