// Las lecturas de `contarPlazasLibres` conectadas con Supabase. Las usan la
// pantalla «Plazas libres» del Calendario y «Llenar clases» (que mira las plazas
// justo antes de invitar): una sola forma de contar las plazas libres.
//
// ⚠️ Van con service-role, sin RLS: el estudio lo pone quien llama, SIEMPRE desde
// la sesión o desde la fila que ya es de ese estudio, nunca desde la petición.
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAllRows, mapPlazaFija } from '@/lib/supabase-data';
import { sesionesYReservasDelRango } from '@/lib/calendario/rango-servidor';
import type { LecturasPlazasLibres } from '@/lib/calendario/plazas-libres-servidor';
import type { RowPlazasFijas } from '@/lib/db-types';

export function lecturasPlazasLibres(admin: SupabaseClient, studioId: string): LecturasPlazasLibres {
  return {
    rango: async (desde, hasta) => {
      const r = await sesionesYReservasDelRango(admin, studioId, desde, hasta);
      if (!r) return null;
      return {
        sesiones: r.sesiones.map(s => ({
          id: s.id, inicio: s.inicio, fin: s.fin, salaId: s.salaId, tipoClaseId: s.tipoClaseId, aforoMaximo: s.aforoMaximo, cancelada: s.cancelada,
        })),
        reservas: r.reservas.map(x => ({ id: x.id, sesionId: x.sesionId, socioId: x.socioId, estado: x.estado, ofertaExpiraEn: x.ofertaExpiraEn ?? null })),
      };
    },
    plazasFijas: async () => {
      const r = await fetchAllRows<RowPlazasFijas>(studioId, 'plazas_fijas', (from, to) => admin.from('plazas_fijas')
        .select('*').eq('studio_id', studioId).in('estado', ['ACTIVA', 'PAUSADA']).order('id').range(from, to));
      return r.error ? null : r.data.map(mapPlazaFija);
    },
    // Si una plaza ofrecida a la lista de espera cuenta como ocupada: lo elige cada estudio (7-oct-2026).
    ofertaOcupa: async () => {
      const { data, error } = await admin.from('studios').select('lista_espera_reserva_plaza_ofrecida').eq('id', studioId).maybeSingle();
      return error ? null : (data as { lista_espera_reserva_plaza_ofrecida?: boolean } | null)?.lista_espera_reserva_plaza_ofrecida === true;
    },
    apartadas: async (ids) => {
      const { data, error } = await admin.rpc('plazas_apartadas_de', { p_studio_id: studioId, p_sesion_ids: ids });
      return error ? null : ((data ?? []) as { sesion_id: string; plazas: number }[]).map(f => ({ sesion_id: f.sesion_id, plazas: Number(f.plazas) }));
    },
    // Paginadas: los trozos de 100 sesiones solo acortan la URL; PostgREST corta a mil filas.
    retiradas: async (ids) => {
      const r = await fetchAllRows<{ id: string }>(studioId, 'reservas', (from, to) => admin.from('reservas').select('id')
        .eq('studio_id', studioId).in('sesion_id', ids).eq('estado', 'CANCELADA').eq('cancelada_motivo', 'plaza_fija_retirada')
        .order('id').range(from, to));
      return r.error ? null : r.data.map(x => x.id);
    },
    cierres: async (desde, hasta) => {
      const { data, error } = await admin.from('cierres_estudio').select('desde, hasta')
        .eq('studio_id', studioId).lte('desde', hasta).gte('hasta', desde);
      return error ? null : ((data ?? []) as { desde: string; hasta: string }[]);
    },
    averias: async (desde, hasta) => {
      const { data, error } = await admin.from('bloqueos_maquina').select('id, sala_id, spot_id, desde, hasta')
        .eq('studio_id', studioId).lt('desde', hasta).or(`hasta.is.null,hasta.gt.${desde}`);
      if (error) return null;
      return ((data ?? []) as { id: string; sala_id: string; spot_id: string | null; desde: string; hasta: string | null }[])
        .map(b => ({ id: b.id, studioId, salaId: b.sala_id, spotId: b.spot_id, desde: b.desde, hasta: b.hasta, motivo: null, creadoEn: b.desde }));
    },
  };
}
