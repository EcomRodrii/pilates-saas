// El negocio en Tentare Manager: lo que la propietaria ve en el móvil. SOLO lectura.
//
// Aquí no se inventa ninguna cuenta. Lo ingresado, lo que se debe y las altas salen de las mismas funciones que
// el panel (`situacion-recibo.ts`, `cobros/deudas.ts`, `inicio/cifras.ts`), para que el móvil y el ordenador digan
// siempre la misma cifra. Esto solo les da la forma que pintan las pantallas.
//
// Puro, sin I/O ni alias `@/`: lo prueba `node --test`.

import { aCentimos, importeAdeudado, importeEnCurso, importeIngresado, mesAnterior } from '../billing/situacion-recibo.ts';
import { agruparDeudas, estadoVisible, TEXTO_ESTADO, type EstadoVisible, type ReciboDeDeuda } from '../cobros/deudas.ts';
import { fechaDelCiclo } from '../billing/fecha-del-ciclo.ts';
import { altasDelMes, ingresosAlDia, ingresosPorDia, ingresosPorMes } from '../inicio/cifras.ts';

/** Un recibo, con lo justo para contarlo y nombrarlo. */
export interface ReciboNegocio extends ReciboDeDeuda {
  concepto: string | null;
  metodoCobro: string | null;
  /** El instante del cobro. `fechaCobro` es solo el día. */
  cobradoEn?: string | null;
}

/** Lo que entró este mes hasta hoy y lo que había entrado el mes pasado a estas alturas. */
export interface Ingresos {
  hoy: number;
  mes: number;
  mesPasadoAlDia: number;
}

export interface PortadaNegocio {
  /** El día del estudio al que corresponden las cifras. */
  hoy: string;
  ingresos: Ingresos;
  /** Lo cobrado cada día, los 14 últimos con hoy incluido. */
  porDia: number[];
  teDeben: number;
}

export interface ReciboDeCobros {
  id: string;
  concepto: string;
  importe: number;
  /** Cuándo se cobró, o cuándo vencía si se debe ('YYYY-MM-DD'). */
  fecha: string;
  metodo: string | null;
  estado: EstadoVisible | null;
}

export interface DeudaCliente {
  clave: string;
  socioId: string | null;
  nombre: string;
  total: number;
  desde: string;
  estado: EstadoVisible;
  recibos: ReciboDeCobros[];
}

export interface CobrosNegocio {
  hoy: string;
  ingresos: Ingresos;
  /** Lo que llevabas cobrado al acabar cada día: este mes (hasta hoy) y el mes pasado entero. */
  acumulado: { este: number[]; pasado: number[] };
  teDeben: number;
  deudas: DeudaCliente[];
  /** En manos del banco, sin confirmar: ni ingreso ni deuda. */
  enElBanco: number;
  ultimos: Array<ReciboDeCobros & { nombre: string }>;
}

export interface Ocupacion { ocupadas: number; plazas: number; clases: number; porDia: number[] }

export interface InformesNegocio {
  hoy: string;
  ingresos: Ingresos;
  porDia: number[];
  meses: Array<{ clave: string; etiqueta: string; total: number; actual: boolean }>;
  /** Lo que paga de media cada cliente que ha pagado este mes. `null` si no ha pagado nadie. */
  mediaPorCliente: number | null;
  semana: Ocupacion;
  semanaPasada: Omit<Ocupacion, 'porDia'>;
  altas: { mes: number; mesPasadoAlDia: number; porDia: number[] };
}

/** El día 1 del mes pasado: lo más atrás que hace falta para comparar. */
export const inicioMesPasado = (hoy: string): string => `${mesAnterior(hoy.slice(0, 7))}-01`;
/** El día 1 de hace `n - 1` meses. */
export function inicioDeMeses(hoy: string, n: number): string {
  let ym = hoy.slice(0, 7);
  for (let i = 1; i < n; i++) ym = mesAnterior(ym);
  return `${ym}-01`;
}

function diasDelMes(ym: string): number {
  const [a, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(a, m, 0)).getUTCDate();
}

export function ingresosDe(recibos: readonly ReciboNegocio[], hoy: string): Ingresos {
  const { actual, anterior } = ingresosAlDia(recibos, hoy);
  return { hoy: ingresosPorDia(recibos, hoy, 1)[0].valor, mes: actual, mesPasadoAlDia: anterior };
}

/** Cuánto se llevaba cobrado al acabar cada día del mes `ym`, hasta el día `hasta`. */
export function acumuladoDelMes(recibos: readonly ReciboNegocio[], ym: string, hasta: number): number[] {
  const dias = Array.from({ length: hasta }, () => 0);
  for (const r of recibos) {
    if (r.fechaCobro?.slice(0, 7) !== ym) continue;
    const d = Number(r.fechaCobro.slice(8, 10));
    if (d >= 1 && d <= hasta) dias[d - 1] += importeIngresado(r);
  }
  let suma = 0;
  return dias.map((n) => aCentimos(suma += n));
}

const totalDeudas = (grupos: ReadonlyArray<{ total: number }>): number => aCentimos(grupos.reduce((t, g) => t + g.total, 0));

const deCobros = (r: ReciboNegocio, fecha: string, importe: number): ReciboDeCobros => ({
  id: r.id, concepto: r.concepto?.trim() || 'Cobro', importe, fecha, metodo: r.metodoCobro ?? null, estado: estadoVisible(r),
});

/** Sin nombres: el total que se debe es el mismo se sepa o no de quién es. */
export function construirPortada(recibos: readonly ReciboNegocio[], hoy: string): PortadaNegocio {
  return {
    hoy,
    ingresos: ingresosDe(recibos, hoy),
    porDia: ingresosPorDia(recibos, hoy, 14).map((p) => p.valor),
    teDeben: totalDeudas(agruparDeudas(recibos, () => true)),
  };
}

export function construirCobros(
  recibos: readonly ReciboNegocio[], nombres: ReadonlyMap<string, string>, hoy: string, nUltimos = 20,
): CobrosNegocio {
  const grupos = agruparDeudas(recibos, (id) => nombres.has(id));
  const de = (g: { tipo: string; socioId: string | null }) => (g.tipo === 'VENTA_MOSTRADOR' ? 'Venta de mostrador'
    : g.tipo === 'CLIENTA_ELIMINADA' ? 'Cliente eliminado' : nombres.get(g.socioId!) ?? 'Cliente');
  const ym = hoy.slice(0, 7);
  const antes = mesAnterior(ym);
  return {
    hoy,
    ingresos: ingresosDe(recibos, hoy),
    acumulado: {
      este: acumuladoDelMes(recibos, ym, Number(hoy.slice(8, 10))),
      pasado: acumuladoDelMes(recibos, antes, diasDelMes(antes)),
    },
    teDeben: totalDeudas(grupos),
    deudas: grupos.map((g) => ({
      clave: g.clave, socioId: g.tipo === 'CLIENTA' ? g.socioId : null, nombre: de(g), total: g.total, desde: g.desde, estado: g.peor,
      recibos: g.recibos.map((r) => deCobros(r, fechaDelCiclo(r) ?? r.fechaVencimiento, importeAdeudado(r))),
    })),
    enElBanco: aCentimos(recibos.reduce((t, r) => t + importeEnCurso(r), 0)),
    ultimos: recibos
      .filter((r) => r.fechaCobro && r.fechaCobro.slice(0, 10) <= hoy && importeIngresado(r) > 0)
      .sort((a, b) => b.fechaCobro!.localeCompare(a.fechaCobro!) || (b.cobradoEn ?? '').localeCompare(a.cobradoEn ?? '') || b.id.localeCompare(a.id))
      .slice(0, nUltimos)
      .map((r) => ({
        ...deCobros(r, r.fechaCobro!.slice(0, 10), importeIngresado(r)),
        nombre: de({ tipo: !r.socioId ? 'VENTA_MOSTRADOR' : nombres.has(r.socioId) ? 'CLIENTA' : 'CLIENTA_ELIMINADA', socioId: r.socioId }),
      })),
  };
}

/**
 * Ocupación de una semana entera (lunes → domingo), ponderada por plazas: la de «Ocupación semana» del Inicio del
 * panel. La de Informes del panel es otra cuenta (solo lo ya dado, y con los «no vino»): no tienen por qué coincidir.
 */
export function ocupacionSemana(
  clases: ReadonlyArray<{ fecha: string; aforo: number; confirmadas: number; cancelada: boolean }>, dias: readonly string[],
): Ocupacion {
  const porDia = dias.map(() => ({ o: 0, p: 0 }));
  let n = 0;
  for (const c of clases) {
    const i = dias.indexOf(c.fecha);
    if (i < 0 || c.cancelada || !(c.aforo > 0)) continue;
    n += 1;
    porDia[i].p += c.aforo;
    // Una clase con más gente que plazas (se bajó el aforo después) no cuenta más de lo que cabe.
    porDia[i].o += Math.min(c.confirmadas, c.aforo);
  }
  return {
    ocupadas: porDia.reduce((t, d) => t + d.o, 0),
    plazas: porDia.reduce((t, d) => t + d.p, 0),
    clases: n,
    porDia: porDia.map((d) => (d.p > 0 ? Math.round((d.o / d.p) * 100) : 0)),
  };
}

export function construirInformes(p: {
  recibos: readonly ReciboNegocio[];
  socios: ReadonlyArray<{ fechaAlta: string | null }>;
  semana: Ocupacion;
  semanaPasada: Ocupacion;
  hoy: string;
  /** El día del estudio de un instante. */
  diaDe: (instante: string) => string;
}): InformesNegocio {
  const { recibos, hoy } = p;
  const ym = hoy.slice(0, 7);
  const pagaron = new Set<string>();
  let deClientes = 0;
  for (const r of recibos) {
    if (!r.socioId || r.fechaCobro?.slice(0, 7) !== ym || r.fechaCobro.slice(0, 10) > hoy) continue;
    const neto = importeIngresado(r);
    if (neto <= 0) continue;
    deClientes += neto;
    pagaron.add(r.socioId);
  }
  const altas = altasDelMes(p.socios, hoy, p.diaDe);
  return {
    hoy,
    ingresos: ingresosDe(recibos, hoy),
    porDia: ingresosPorDia(recibos, hoy, 30).map((d) => d.valor),
    meses: ingresosPorMes(recibos, hoy, 6),
    mediaPorCliente: pagaron.size > 0 ? aCentimos(deClientes / pagaron.size) : null,
    semana: p.semana,
    semanaPasada: { ocupadas: p.semanaPasada.ocupadas, plazas: p.semanaPasada.plazas, clases: p.semanaPasada.clases },
    altas: { mes: altas.total, mesPasadoAlDia: altas.mesPasadoAlDia, porDia: altas.porDia.slice(0, altas.hoy) },
  };
}

// ── Cómo se dice ─────────────────────────────────────────────────────────────

export { TEXTO_ESTADO };

const METODO: Record<string, string> = {
  TARJETA: 'Tarjeta', SEPA: 'Domiciliación', BIZUM: 'Bizum', EFECTIVO: 'Efectivo', TRANSFERENCIA: 'Transferencia',
};
export const textoMetodo = (m: string | null): string | null => (m ? METODO[m] ?? null : null);

export interface Comparacion { signo: 'mas' | 'menos' | 'igual'; texto: string }

/**
 * «12 % más que el mes pasado a estas alturas». Sin nada con lo que comparar no se da un porcentaje:
 * un «+100 %» sobre cero no dice nada.
 */
export function comparar(ahora: number, antes: number, con: string): Comparacion | null {
  if (!(antes > 0)) return null;
  const pct = Math.round(((ahora - antes) / antes) * 100);
  if (pct === 0) return { signo: 'igual', texto: `Igual que ${con}` };
  return pct > 0 ? { signo: 'mas', texto: `${pct} % más que ${con}` } : { signo: 'menos', texto: `${-pct} % menos que ${con}` };
}
