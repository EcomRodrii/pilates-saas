// De filas leídas de la base a hechos para `conservacion.ts`. Puro y SIN CONECTAR. Lo que no consta queda
// desconocido: ni se descarta una causa ni se inventa una fecha (`resuelta_en` no es la respuesta enviada).
import { hoyEnEstudio } from '../utils.ts';
import type { Causa, Categoria, Circuito, Fila, Retencion, Solicitud } from './conservacion.ts';

const dia = (instante: string | null | undefined): string | null => {
  const t = instante ? Date.parse(instante) : NaN;
  return Number.isNaN(t) ? null : hoyEnEstudio(new Date(t));
};

/** `null` = la consulta falló o no se hizo. */
export interface ComprobacionesDeUso {
  bonosVigentes: number | null;
  reservasFuturas: number | null;
  disputasAbiertas: number | null;
  devolucionesSinCerrar: number | null;
}
export function enUsoComprobado(c: ComprobacionesDeUso): boolean | undefined {
  const n = [c.bonosVigentes, c.reservasFuturas, c.disputasAbiertas, c.devolucionesSinCerrar];
  if (n.some((x) => typeof x === 'number' && x > 0)) return true;
  return n.every((x) => x === 0) ? false : undefined;
}

export interface FilaSolicitudBd {
  solicitada_en: string;
  /** Columnas propuestas (`docs/sql-propuesto/conservacion.sql`): hoy no existen. */
  respuesta_final_enviada_en?: string | null;
  retenciones_segregadas_en?: string | null;
}
export interface FilaSupresionBd {
  ejecutada_en: string | null;
  terceros_pendientes: unknown;
  terceros_revisados_en: string | null;
  terceros_verificados_en: string | null;
}

function terceros(s: FilaSupresionBd | null): Solicitud['terceros'] {
  if (!s || !Array.isArray(s.terceros_pendientes)) return undefined;
  if (s.terceros_pendientes.length) return s.terceros_pendientes.map(() => ({ resultado: null }));
  // Sin pendientes solo vale con la comprobación completa: la lista vacía por sí sola no dice nada.
  const verificados = dia(s.terceros_verificados_en);
  return verificados ? [{ resultado: verificados }] : undefined;
}

export function solicitudDesdeBd(sol: FilaSolicitudBd, sup: FilaSupresionBd | null): Solicitud {
  return {
    recibida: dia(sol.solicitada_en) ?? '',
    supresionesEjecutadas: dia(sup?.ejecutada_en),
    retencionesSegregadas: dia(sol.retenciones_segregadas_en),
    respuestaFinalEnviada: dia(sol.respuesta_final_enviada_en),
    terceros: terceros(sup),
  };
}

/** `cerrada_en` llega como instante: el dictamen compara días, y uno sin convertir dejaría la retención abierta. */
export function retencionDesdeBd(r: {
  causa: Retencion['causa']; filas: string[]; responsable: string; revisar_el: string; condicion_cierre: string; cerrada_en: string | null;
}): Retencion {
  return {
    causa: r.causa, alcance: r.filas, responsable: r.responsable, revisarEl: r.revisar_el,
    condicionCierre: r.condicion_cierre, cerradaEn: r.cerrada_en === null ? null : dia(r.cerrada_en) ?? r.cerrada_en,
  };
}

/** Factura, registro fiscal o justificante. El último asiento, el fin del plazo de declaración y la exigibilidad
 *  no constan en ningún sitio: sus tres causas salen sin decidir y la fila se queda en revisión. */
export function filaDeDocumento(p: {
  id: string; studioId: string; circuito: Circuito; categoria: Extract<Categoria, 'factura' | 'registro_fiscal' | 'justificante'>;
  supresionPedida: boolean; uso: ComprobacionesDeUso; retenciones: Retencion[] | undefined; causas?: Causa[];
}): Fila {
  return {
    id: p.id, studioId: p.studioId, circuito: p.circuito, categoria: p.categoria, supresionPedida: p.supresionPedida,
    enUso: enUsoComprobado(p.uso) as boolean,
    retenciones: p.retenciones,
    causas: p.causas ?? (['mercantil', 'tributaria', 'accionPersonal'] as const)
      .filter((t) => t !== 'accionPersonal' || p.categoria !== 'registro_fiscal')
      .map((tipo) => ({ tipo, aplica: undefined, hito: null })),
  };
}
