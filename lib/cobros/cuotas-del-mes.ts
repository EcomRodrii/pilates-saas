// «Mes a mes» en Cobros: quién ha pagado la cuota de un mes y quién no (la tabla que una propietaria lleva en su hoja
// de cálculo). Solo cuotas MENSUALES; bonos y clases sueltas no son «el mes».

import { fechaDelCiclo } from '../billing/fecha-del-ciclo.ts';
import { proximoFinAlineadoDia1 } from '../bono-logic.ts';
import { PREFIJO_RECIBO_ALINEACION } from '../billing/prorrateo.ts';
import { masDias } from '../utils.ts';

export interface ReciboCuota {
  id: string;
  socioId: string | null;
  suscripcionId: string | null;
  estado: string;
  importe: number;
  importeDevuelto?: number | null;
  fechaVencimiento: string | null;
  esRenovacion?: boolean | null;
}

export type EstadoMes = 'PAGADA' | 'PENDIENTE' | 'SIN_RECIBO';

export interface FilaMes<R> {
  socioId: string;
  estado: EstadoMes;
  importe: number;
  recibos: R[];
}

/**
 * De qué mes es la cuota de un recibo ('YYYY-MM'). Con «cobrar el día 1», una renovación vence al acabar el ciclo
 * anterior (30 nov) y paga el mes en el que acabará la cuota (diciembre): lo dice la misma regla que la renueva.
 * La parte proporcional de la alineación es la excepción: paga desde el día siguiente hasta fin de ESE mes.
 */
export function mesDeLaCuota(r: ReciboCuota, alineadoDia1: boolean, periodicidadMeses?: number | null): string | null {
  if (!r.fechaVencimiento) return null;
  const venc = r.fechaVencimiento.slice(0, 10);
  // Antes que el ajuste: el recibo parcial sigue siendo de su mes aunque luego se apague «cobrar el día 1».
  if (r.id.startsWith(PREFIJO_RECIBO_ALINEACION)) return masDias(venc, 1).slice(0, 7);
  // Sin «cobrar el día 1», el mes en que empieza el ciclo (`venc` es el último día del anterior).
  if (!alineadoDia1 || !r.esRenovacion) return (fechaDelCiclo(r) ?? venc).slice(0, 7);
  return proximoFinAlineadoDia1(venc, { periodicidadMeses: periodicidadMeses ?? 1 }).slice(0, 7);
}

export function cuotasDelMes<R extends ReciboCuota>(p: {
  mes: string;
  mesActual: string;
  alineadoDia1: boolean;
  recibos: readonly R[];
  suscripciones: readonly { id: string; socioId: string; planId: string; estado: string }[];
  planes: readonly { id: string; tipo: string; periodicidadMeses?: number | null }[];
}): FilaMes<R>[] {
  const plan = new Map(p.planes.filter((x) => x.tipo === 'MENSUAL').map((x) => [x.id, x]));
  const cuota = new Map(p.suscripciones.filter((s) => plan.has(s.planId)).map((s) => [s.id, s]));
  const porSocio = new Map<string, R[]>();
  for (const r of p.recibos) {
    const s = r.suscripcionId ? cuota.get(r.suscripcionId) : undefined;
    if (!s || !r.socioId || r.estado === 'ANULADO') continue;
    if (mesDeLaCuota(r, p.alineadoDia1, plan.get(s.planId)?.periodicidadMeses) !== p.mes) continue;
    porSocio.set(r.socioId, [...(porSocio.get(r.socioId) ?? []), r]);
  }
  const filas: FilaMes<R>[] = [...porSocio].map(([socioId, recibos]) => {
    // Devuelto por el banco sin reembolso sigue debiéndose; reembolsado, no.
    const debidos = recibos.filter((r) => r.estado === 'PENDIENTE' || r.estado === 'FALLIDO' || r.estado === 'EN_CURSO'
      || (r.estado === 'DEVUELTO' && !r.importeDevuelto));
    const base = debidos.length > 0 ? debidos : recibos.filter((r) => r.estado === 'COBRADO');
    return {
      socioId,
      estado: debidos.length > 0 ? 'PENDIENTE' as const : base.length > 0 ? 'PAGADA' as const : 'SIN_RECIBO' as const,
      importe: base.reduce((t, r) => t + r.importe, 0),
      recibos,
    };
  });
  // En el mes en curso, quien tiene cuota viva y ningún recibo del mes también sale: que no desaparezca de la lista.
  if (p.mes === p.mesActual) {
    for (const s of cuota.values()) {
      if (s.estado !== 'ACTIVA' || porSocio.has(s.socioId)) continue;
      porSocio.set(s.socioId, []);
      filas.push({ socioId: s.socioId, estado: 'SIN_RECIBO', importe: 0, recibos: [] });
    }
  }
  return filas;
}
