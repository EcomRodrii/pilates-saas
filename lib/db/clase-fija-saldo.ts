// Las fechas de una clase fija que esperan saldo (cuota repartida por actividad): la app y el panel dicen el MOTIVO.
// La regla vive en la base (`plaza_fija_saldo_fechas`, la misma de la vista previa); aquí solo se le pregunta.
import type { SupabaseClient } from '@supabase/supabase-js';

export interface SaldoClaseFija {
  /** Su cuota es repartida y permite clase fija: no se promete «se reserva sola cada semana». */
  conBolsa: boolean;
  /** Clases futuras de sus salas en las que no le quedan sesiones de esa actividad. Quien pinta solo marca las de su horario. */
  sinSaldo: string[];
}

const NADA: SaldoClaseFija = { conBolsa: false, sinSaldo: [] };
const DIAS_VISTA = 120;

/** Nunca lanza: sin poder saberlo (o sin la migración), se pinta como hasta ahora. */
export async function saldoDeClaseFija(
  admin: SupabaseClient, p: { studioId: string; socioId: string; salaIds: string[] },
): Promise<SaldoClaseFija> {
  if (p.salaIds.length === 0) return NADA;
  try {
    const { data: cuotas, error } = await admin.from('suscripciones')
      .select('fecha_inicio, planes_tarifa!inner(reparto_sesiones, plaza_fija_con_reparto)')
      .eq('studio_id', p.studioId).eq('socio_id', p.socioId).eq('estado', 'ACTIVA')
      .eq('planes_tarifa.plaza_fija_con_reparto', true);
    if (error || !cuotas?.length) return NADA;

    const ahora = new Date();
    // Antes de que empiece la cuota la base también dice 0 libres, pero el motivo no es el saldo: no se marca.
    const empieza = (cuotas as { fecha_inicio?: string | null }[]).map(c => c.fecha_inicio?.slice(0, 10) ?? '').sort()[0] ?? '';
    const [ses, res] = await Promise.all([
      admin.from('sesiones').select('id, inicio, tipo_clase_id')
        .eq('studio_id', p.studioId).in('sala_id', p.salaIds).eq('cancelada', false)
        .gt('inicio', ahora.toISOString()).lt('inicio', new Date(ahora.getTime() + DIAS_VISTA * 86_400_000).toISOString())
        .order('inicio').limit(500),
      admin.from('reservas').select('sesion_id').eq('studio_id', p.studioId).eq('socio_id', p.socioId)
        .in('estado', ['CONFIRMADA', 'LISTA_ESPERA', 'CANCELADA', 'ASISTIDA']),
    ]);
    if (ses.error || res.error) return { conBolsa: true, sinSaldo: [] };
    const conReserva = new Set((res.data ?? []).map(r => (r as { sesion_id: string }).sesion_id));
    const porTipo = new Map<string, { id: string; inicio: string }[]>();
    for (const s of (ses.data ?? []) as { id: string; inicio: string; tipo_clase_id: string | null }[]) {
      if (!s.tipo_clase_id || conReserva.has(s.id)) continue;
      porTipo.set(s.tipo_clase_id, [...(porTipo.get(s.tipo_clase_id) ?? []), s]);
    }
    const sinSaldo: string[] = [];
    for (const [tipo, sesiones] of porTipo) {
      const r = await admin.rpc('plaza_fija_saldo_fechas', {
        p_studio_id: p.studioId, p_socio_id: p.socioId, p_tipo_clase_id: tipo, p_inicios: sesiones.map(s => s.inicio),
      });
      if (r.error) continue;
      const agotadas = new Set(((r.data ?? []) as { inicio: string; libres: number }[])
        .filter(f => Number(f.libres) === 0).map(f => Date.parse(f.inicio)));
      sinSaldo.push(...sesiones.filter(s => agotadas.has(Date.parse(s.inicio))
        && new Date(s.inicio).toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' }) >= empieza).map(s => s.id));
    }
    return { conBolsa: true, sinSaldo };
  } catch {
    return NADA;
  }
}
