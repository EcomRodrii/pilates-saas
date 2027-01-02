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

export const COLUMNAS_PENDIENTES_CON_RELACION =
  'id, studio_id, metodo_cobro, conciliado_por, socios!recibos_socio_id_fkey(studio_id,borrado_en)';

/** Si falla la relación PostgREST, el barrido original sigue funcionando. */
export async function leerPendientesSellado(admin: SupabaseClient, desde: string): Promise<CandidatoSupresion[]> {
  // El límite histórico de 500 precede a esta clasificación. Si los más antiguos
  // siguen pendientes, pueden dejar fuera a posteriores; requiere paginación
  // independiente del cambio de supresión.
  const consultar = (columnas: string) => admin.from('recibos').select(columnas)
    .eq('factura_pendiente_sellar', true).eq('estado', 'COBRADO')
    .or(`fecha_cobro.gte.${desde},conciliado_en.gte.${desde}`)
    .order('fecha_cobro', { ascending: true }).limit(500);
  const conRelacion = await consultar(COLUMNAS_PENDIENTES_CON_RELACION);
  if (!conRelacion.error) return (conRelacion.data ?? []) as unknown as CandidatoSupresion[];
  // Sin detalles del error ni identificadores en el registro técnico.
  console.warn('[facturas-pendientes] falló la relación de fichas; se usa el barrido habitual');
  const respaldo = await consultar('id, studio_id, metodo_cobro, conciliado_por');
  if (respaldo.error) console.warn('[facturas-pendientes] falló también la lectura de respaldo');
  return ((respaldo.data ?? []) as unknown as Omit<CandidatoSupresion, 'socios'>[])
    .map(rec => ({ ...rec, socios: null }));
}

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

function permiteSellar(estudio: { nif?: string | null; modo_facturacion?: string | null; facturar_automatico?: boolean | null }, rec: CandidatoSupresion): boolean {
  return nifEmisorValido(estudio.nif?.trim() ?? '') &&
    estudio.modo_facturacion !== 'sin_facturas' &&
    !(emiteFacturaAutomatica(rec.metodo_cobro) && estudio.facturar_automatico === false);
}

/**
 * Solo omite el reintento si el sellador llegaría al bloqueo de supresión.
 * Si no podemos comprobarlo, dejamos que el sellador aplique sus reglas.
 */
export async function esperaGestoria(admin: SupabaseClient, rec: CandidatoSupresion): Promise<boolean> {
  if (!fichaSuprimidaDelEstudio(rec)) return false;
  const { data: estudio, error } = await admin.from('studios')
    .select('nif, modo_facturacion, facturar_automatico').eq('id', rec.studio_id).maybeSingle();
  if (error || !estudio || !permiteSellar(estudio, rec)) return false;
  return !(await tieneReservaFactura(admin, rec));
}

/** Aviso para la propietaria, sin devolver identificadores ni datos de la ficha. */
export async function leerSupresionesPendientes(admin: SupabaseClient, studioId: string): Promise<boolean | null> {
  for (let desde = 0; ; desde += 100) {
    const { data, error } = await admin.from('recibos')
      .select('id, studio_id, metodo_cobro, conciliado_por, socios!recibos_socio_id_fkey!inner(studio_id,borrado_en)')
      .eq('studio_id', studioId).eq('estado', 'COBRADO').eq('factura_pendiente_sellar', true)
      .eq('socios.studio_id', studioId).not('socios.borrado_en', 'is', null)
      .order('id').range(desde, desde + 99);
    if (error || !data) return null;
    const candidatos = (data as unknown as CandidatoSupresion[]).filter(fichaSuprimidaDelEstudio);
    if (candidatos.length) {
      const { data: estudio, error: errEstudio } = await admin.from('studios')
        .select('nif, modo_facturacion, facturar_automatico').eq('id', studioId).maybeSingle();
      if (errEstudio || !estudio) return null;
      const aplicables = candidatos.filter(rec => permiteSellar(estudio, rec));
      if (aplicables.length) {
        // Dos lecturas por lote, aunque haya muchas facturas pendientes.
        const [porId, porRecibo] = await Promise.all([
          admin.from('facturas').select('id').eq('studio_id', studioId).in('id', aplicables.map(facturaIdParaReintento)),
          admin.from('facturas').select('recibo_id').eq('studio_id', studioId).in('recibo_id', aplicables.map(r => r.id)),
        ]);
        if (porId.error || porRecibo.error || !porId.data || !porRecibo.data) return null;
        const ids = new Set(porId.data.map(r => r.id));
        const recibos = new Set(porRecibo.data.map(r => r.recibo_id));
        if (aplicables.some(r => !ids.has(facturaIdParaReintento(r)) && !recibos.has(r.id))) return true;
      }
    }
    if (data.length < 100) return false;
  }
}
