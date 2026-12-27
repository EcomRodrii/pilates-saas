// Qué reservas de clase fija dejan de estar cubiertas si una tarifa apaga «Permitir clase fija». Misma regla que
// `cuota_cubre_plaza_fija` en la base (migraciones 20260915203717 y 20261224100000), aplicada antes de guardar.
// `supabase/tests/plaza-fija-apagar-aviso.test.ts` compara este recuento con el de la base.

export interface CuotaDeSocia { socioId: string; planId: string; bajaAlVencer: boolean; fechaFin: string | null }
export interface PlanDeCuota {
  id: string;
  tipo: string;
  reparto: { tipos?: string[] }[] | null;
  conFija: boolean;
  /** Clases que cubre; vacío = todas. */
  tiposClaseIds: string[];
}
export interface ReservaFija { id: string; socioId: string; tipoClaseId: string | null; dia: string }

export function afectadasAlApagarClaseFija(
  planId: string, reservas: ReservaFija[], cuotas: CuotaDeSocia[], planes: PlanDeCuota[],
): ReservaFija[] {
  const porId = new Map(planes.map(p => [p.id, p]));
  const cubre = (r: ReservaFija, apagado: boolean) => cuotas.some(c => {
    if (c.socioId !== r.socioId) return false;
    const p = porId.get(c.planId);
    if (!p || p.tipo !== 'MENSUAL') return false;
    if (c.bajaAlVencer && !(c.fechaFin && c.fechaFin >= r.dia)) return false;
    if (p.tiposClaseIds.length && r.tipoClaseId && !p.tiposClaseIds.includes(r.tipoClaseId)) return false;
    if (!p.reparto) return true;
    const conFija = p.conFija && !(apagado && p.id === planId);
    return conFija && p.reparto.some(g => !!r.tipoClaseId && !!g.tipos?.includes(r.tipoClaseId));
  });
  return reservas.filter(r => cubre(r, false) && !cubre(r, true));
}
