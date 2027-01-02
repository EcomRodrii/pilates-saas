import type { SupabaseClient } from '@supabase/supabase-js';
import { facturaIdParaReintento } from './cobro-confirmado-reglas.ts';
import { emiteFacturaAutomatica } from '../factura-automatica.ts';
import { nifEmisorValido } from '../nif.ts';

type SocioRelacionado = { studio_id: string; borrado_en: string | null } | null;
export type CandidatoSupresion = {
  id: string;
  studio_id: string;
  metodo_cobro: string | null;
  conciliado_por: string | null;
  socios: SocioRelacionado;
};

/** Solo una supresión de la ficha del mismo estudio es una señal válida. */
export function fichaSuprimidaDelEstudio(rec: Pick<CandidatoSupresion, 'studio_id' | 'socios'>): boolean {
  return !!rec.socios?.borrado_en && rec.socios.studio_id === rec.studio_id;
}

/**
 * Una reserva de número ya existente debe poder terminarse con sus datos
 * reservados. Ante error de lectura se conserva el camino normal de sellado.
 */
export async function tieneReservaFactura(admin: SupabaseClient, rec: CandidatoSupresion): Promise<boolean> {
  const [porId, porRecibo] = await Promise.all([
    admin.from('facturas').select('id').eq('studio_id', rec.studio_id)
      .eq('id', facturaIdParaReintento(rec)).limit(1).maybeSingle(),
    admin.from('facturas').select('id').eq('studio_id', rec.studio_id)
      .eq('recibo_id', rec.id).limit(1).maybeSingle(),
  ]);
  return !!(porId.error || porRecibo.error || porId.data || porRecibo.data);
}

/**
 * Solo omite el reintento si el sellador llegaría al bloqueo de supresión.
 * Si no podemos comprobarlo, dejamos que el sellador aplique sus reglas.
 */
export async function esperaGestoria(admin: SupabaseClient, rec: CandidatoSupresion): Promise<boolean> {
  if (!fichaSuprimidaDelEstudio(rec)) return false;
  const { data: estudio, error } = await admin.from('studios')
    .select('nif, modo_facturacion, facturar_automatico').eq('id', rec.studio_id).maybeSingle();
  if (error || !estudio || !nifEmisorValido(estudio.nif?.trim() ?? '') ||
      estudio.modo_facturacion === 'sin_facturas' ||
      (emiteFacturaAutomatica(rec.metodo_cobro) && estudio.facturar_automatico === false)) return false;
  return !(await tieneReservaFactura(admin, rec));
}

/** Aviso para la propietaria, sin devolver identificadores ni datos de la ficha. */
export async function leerSupresionesPendientes(admin: SupabaseClient, studioId: string): Promise<number | null> {
  for (let desde = 0; ; desde += 500) {
    const { data, error } = await admin.from('recibos')
      .select('id, studio_id, metodo_cobro, conciliado_por, socios!recibos_socio_id_fkey!inner(studio_id,borrado_en)')
      .eq('studio_id', studioId).eq('estado', 'COBRADO').eq('factura_pendiente_sellar', true)
      .eq('socios.studio_id', studioId).not('socios.borrado_en', 'is', null)
      .order('id').range(desde, desde + 499);
    if (error || !data) return null;
    // Solo necesitamos saber si existe al menos una incidencia accionable.
    for (const rec of data as unknown as CandidatoSupresion[]) {
      if (await esperaGestoria(admin, rec)) return 1;
    }
    if (data.length < 500) return 0;
  }
}
