// ─────────────────────────────────────────────────────────────────────────────
// «Membresías → Contratadas»: lo que tiene contratado cada cliente, una fila por
// suscripción (20-dic-2026).
//
// Solo LEE lo que ya hay en el panel (suscripciones, tarifas, clientes y recibos):
// no decide ningún cobro ni cambia ninguna regla. Las cifras de dinero salen de
// `situacion-recibo` (lo que se debe = por cobrar + impagado, igual que Cobros) y la
// vigencia de `suscripcionVigente` (la misma que cuenta el catálogo).
//
// «Próximo cobro» repite lo que ya dice la ficha: `fecha_fin` es el último día
// cubierto y la renovación es el día siguiente, al precio de la tarifa. Una cuota de
// Stripe la cobra Stripe; una cortesía, un bono, una clase suelta o una cuota con baja
// programada no tienen cobro siguiente.
//
// Sin `@/` ni UI: corre con `node --test`.
// ─────────────────────────────────────────────────────────────────────────────

import type { PlanTarifa, Recibo, Socio, Suscripcion, TipoPlan } from '../types.ts';
import { aCentimos, importeAdeudado, situacionRecibo } from '../billing/situacion-recibo.ts';

/** Lo que se ve en la columna Estado. El orden es el de la lista (lo que pide atención, primero). */
export type EstadoContratada =
  | 'PAGO_PENDIENTE' | 'AGOTADA' | 'VENCIDA' | 'BAJA_PROGRAMADA' | 'ACTIVA' | 'POR_EMPEZAR' | 'PAUSADA' | 'CANCELADA' | 'CADUCADA';

export type TonoEstado = 'exito' | 'aviso' | 'peligro' | 'info' | 'neutro';

export const ESTADO_CONTRATADA: Record<EstadoContratada, { etiqueta: string; tono: TonoEstado; orden: number }> = {
  PAGO_PENDIENTE: { etiqueta: 'Pago pendiente', tono: 'peligro', orden: 0 },
  AGOTADA: { etiqueta: 'Bono agotado', tono: 'aviso', orden: 1 },
  VENCIDA: { etiqueta: 'Caducada', tono: 'aviso', orden: 2 },
  BAJA_PROGRAMADA: { etiqueta: 'Baja programada', tono: 'info', orden: 3 },
  ACTIVA: { etiqueta: 'Activa', tono: 'exito', orden: 4 },
  POR_EMPEZAR: { etiqueta: 'Por empezar', tono: 'info', orden: 4 },
  PAUSADA: { etiqueta: 'En pausa', tono: 'info', orden: 5 },
  CANCELADA: { etiqueta: 'Cancelada', tono: 'neutro', orden: 6 },
  CADUCADA: { etiqueta: 'Caducada', tono: 'neutro', orden: 7 },
};

export interface ProximoCobro {
  /** Día ('YYYY-MM-DD') en que se genera el cobro, si lo hay. */
  fecha: string | null;
  /** Importe de la tarifa, si hay cobro. */
  importe: number | null;
  /** Qué pasa, en palabras: «Lo cobra Stripe», «Pago único», «Sin cobro (cortesía)»… */
  texto: string;
}

export interface FilaContratada {
  id: string;
  socioId: string;
  cliente: string;
  email: string;
  planId: string;
  plan: string;
  tipo: TipoPlan | null;
  /** Cuota que combina actividades (sesiones repartidas o tope por actividad). */
  mixta: boolean;
  estado: EstadoContratada;
  saldo: string;
  proximoCobro: ProximoCobro;
  /** Lo que debe de ESTA membresía (por cobrar + impagado), en euros. */
  deuda: number;
  inicio: string;
  fin: string | null;
  cortesia: boolean;
  stripe: boolean;
  /** Suscripción en PAUSADA (aunque su estado visible sea «Pago pendiente» por una deuda). */
  enPausa: boolean;
}

/** Día siguiente de un 'YYYY-MM-DD' (sin `new Date(texto)`, que lo leería en UTC). */
export function diaSiguiente(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

/**
 * ¿Es una cuota mixta? Una cuota que combina actividades: sesiones repartidas en dos o
 * más grupos («4 de Reformer + 4 de Mat») o con tope propio para alguna actividad
 * («2 de Máquina + 1 de Gyrotonic»). Los dos ya existen en la tarifa; esto solo los nombra.
 */
export function esCuotaMixta(plan: Pick<PlanTarifa, 'tipo' | 'repartoSesiones' | 'limitePorTipo'> | null | undefined): boolean {
  if (!plan || plan.tipo !== 'MENSUAL') return false;
  if ((plan.repartoSesiones?.length ?? 0) >= 2) return true;
  return Object.values(plan.limitePorTipo ?? {}).some(v => v !== null && v !== undefined);
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** Lo que le queda o lo que le permite su membresía. */
export function saldoDe(s: Pick<Suscripcion, 'sesionesRestantes' | 'bolsas'>, plan: PlanTarifa | null | undefined): string {
  if (!plan) return '—';
  if (plan.tipo === 'BONO' || plan.tipo === 'PUNTUAL') {
    if (s.sesionesRestantes === null || s.sesionesRestantes === undefined) return '—';
    if (s.sesionesRestantes <= 0) return 'Sin sesiones';
    // De un bono combinado manda lo que compró, no lo que diga hoy la tarifa.
    const comprado = s.bolsas?.reduce((n, b) => n + b.sesiones, 0) ?? plan.sesiones;
    const total = Math.max(comprado ?? s.sesionesRestantes, s.sesionesRestantes);
    return `Quedan ${s.sesionesRestantes} de ${plural(total, 'sesión', 'sesiones')}`;
  }
  const reparto = (plan.repartoSesiones ?? []).reduce((n, g) => n + (g.sesiones > 0 ? g.sesiones : 0), 0);
  if (reparto > 0) return `${plural(reparto, 'sesión', 'sesiones')} al mes`;
  if (plan.limiteMensual) return `Hasta ${plural(plan.limiteMensual, 'clase', 'clases')} al mes`;
  if (plan.limiteSemanal) return `Hasta ${plural(plan.limiteSemanal, 'clase', 'clases')} por semana`;
  if (Object.values(plan.limitePorTipo ?? {}).some(v => v != null && v > 0)) return 'Con máximo semanal por actividad';
  return 'Clases sin límite';
}

export function proximoCobroDe(
  s: Pick<Suscripcion, 'estado' | 'fechaFin' | 'bajaAlVencer' | 'esCortesia' | 'stripeSubscriptionId'>,
  plan: PlanTarifa | null | undefined,
): ProximoCobro {
  const sin = (texto: string): ProximoCobro => ({ fecha: null, importe: null, texto });
  if (s.estado === 'PAUSADA') return sin('En pausa');
  if (s.estado !== 'ACTIVA') return sin('—');
  if (s.esCortesia) return sin('Sin cobro (cortesía)');
  if (!plan) return sin('—');
  if (plan.tipo !== 'MENSUAL') return sin('Pago único');
  if (s.bajaAlVencer) return sin('Sin más cobros');
  if (!s.fechaFin) return sin('Sin fecha de renovación');
  // Con Stripe, la fecha es la que sincroniza su webhook, pero el importe lo decide Stripe
  // (cupones, impuestos, un precio antiguo): no se enseña el de la tarifa como si fuera el suyo.
  if (s.stripeSubscriptionId) return { fecha: diaSiguiente(s.fechaFin), importe: null, texto: 'Lo cobra Stripe' };
  return { fecha: diaSiguiente(s.fechaFin), importe: plan.precio, texto: 'Renovación' };
}

export function estadoDe(
  s: Pick<Suscripcion, 'estado' | 'fechaFin' | 'bajaAlVencer' | 'sesionesRestantes' | 'derechosDesde'>,
  plan: PlanTarifa | null | undefined,
  deuda: number,
  hoy: string,
): EstadoContratada {
  if (s.estado === 'CANCELADA') return 'CANCELADA';
  if (s.estado === 'EXPIRADA') return 'CADUCADA';
  if (s.estado === 'PAUSADA') return deuda > 0 ? 'PAGO_PENDIENTE' : 'PAUSADA';
  if (deuda > 0) return 'PAGO_PENDIENTE';
  if (s.derechosDesde && s.derechosDesde > hoy) return 'POR_EMPEZAR';
  if (s.fechaFin && s.fechaFin.slice(0, 10) < hoy) return 'VENCIDA';
  if ((plan?.tipo === 'BONO' || plan?.tipo === 'PUNTUAL') && s.sesionesRestantes !== null && s.sesionesRestantes !== undefined && s.sesionesRestantes <= 0) return 'AGOTADA';
  if (s.bajaAlVencer) return 'BAJA_PROGRAMADA';
  return 'ACTIVA';
}

/** Recibos de una membresía, del más reciente al más antiguo (los anulados, fuera: no son ni deuda ni pago). */
export function recibosDeMembresia(recibos: readonly Recibo[], suscripcionId: string): Recibo[] {
  return recibos
    .filter(r => r.suscripcionId === suscripcionId && situacionRecibo(r) !== 'ANULADO')
    .sort((a, b) => (b.fechaVencimiento ?? '').localeCompare(a.fechaVencimiento ?? '') || b.id.localeCompare(a.id));
}

export function filasContratadas({ suscripciones, planes, socios, recibos, hoy }: {
  suscripciones: readonly Suscripcion[];
  planes: readonly PlanTarifa[];
  socios: readonly Pick<Socio, 'id' | 'nombre' | 'apellidos' | 'email'>[];
  recibos: readonly Recibo[];
  hoy: string;
}): FilaContratada[] {
  const planPorId = new Map(planes.map(p => [p.id, p]));
  const socioPorId = new Map(socios.map(s => [s.id, s]));
  const deudaPorSus = new Map<string, number>();
  for (const r of recibos) {
    if (!r.suscripcionId) continue;
    const d = importeAdeudado(r);
    if (d > 0) deudaPorSus.set(r.suscripcionId, aCentimos((deudaPorSus.get(r.suscripcionId) ?? 0) + d));
  }
  const filas: FilaContratada[] = [];
  for (const s of suscripciones) {
    const socio = socioPorId.get(s.socioId);
    // Una suscripción de una ficha que ya no está cargada (borrada por RGPD) no tiene a quién enseñarse.
    if (!socio) continue;
    const plan = planPorId.get(s.planId) ?? null;
    const deuda = deudaPorSus.get(s.id) ?? 0;
    filas.push({
      id: s.id,
      socioId: s.socioId,
      cliente: `${socio.nombre} ${socio.apellidos ?? ''}`.trim(),
      email: socio.email ?? '',
      planId: s.planId,
      plan: plan?.nombre ?? 'Tarifa eliminada',
      tipo: plan?.tipo ?? null,
      mixta: esCuotaMixta(plan),
      estado: estadoDe(s, plan, deuda, hoy),
      saldo: saldoDe(s, plan),
      proximoCobro: proximoCobroDe(s, plan),
      deuda,
      inicio: s.fechaInicio,
      fin: s.fechaFin,
      cortesia: s.esCortesia === true,
      stripe: !!s.stripeSubscriptionId,
      enPausa: s.estado === 'PAUSADA',
    });
  }
  return filas.sort((a, b) =>
    ESTADO_CONTRATADA[a.estado].orden - ESTADO_CONTRATADA[b.estado].orden
    || a.cliente.localeCompare(b.cliente, 'es')
    || b.inicio.localeCompare(a.inicio));
}

// ── Filtros ───────────────────────────────────────────────────────────────────

export type FiltroContratadas = 'vigentes' | 'atencion' | 'pausadas' | 'bajas' | 'todas';

export const FILTROS_CONTRATADAS: { id: FiltroContratadas; etiqueta: string }[] = [
  { id: 'vigentes', etiqueta: 'En vigor' },
  { id: 'atencion', etiqueta: 'Requieren atención' },
  { id: 'pausadas', etiqueta: 'En pausa' },
  { id: 'bajas', etiqueta: 'Bajas' },
  { id: 'todas', etiqueta: 'Todas' },
];

const EN_FILTRO: Record<FiltroContratadas, ReadonlySet<EstadoContratada> | null> = {
  // En vigor: lo que hoy le da acceso o se lo daba hasta ayer, incluido lo que pide atención y lo ya comprado sin empezar.
  vigentes: new Set(['ACTIVA', 'POR_EMPEZAR', 'BAJA_PROGRAMADA', 'PAGO_PENDIENTE', 'AGOTADA', 'VENCIDA']),
  atencion: new Set(['PAGO_PENDIENTE', 'AGOTADA', 'VENCIDA']),
  pausadas: new Set(['PAUSADA']),
  bajas: new Set(['CANCELADA', 'CADUCADA']),
  todas: null,
};

export function enFiltro(f: FilaContratada, filtro: FiltroContratadas): boolean {
  const set = EN_FILTRO[filtro];
  if (!set) return true;
  // Una pausada que debe dinero está «en pausa» (y en «Requieren atención»), no «en vigor».
  if (filtro === 'pausadas') return f.enPausa;
  if (filtro === 'vigentes' && f.enPausa) return false;
  return set.has(f.estado);
}

export function cuentasPorFiltro(filas: readonly FilaContratada[]): Record<FiltroContratadas, number> {
  const c: Record<FiltroContratadas, number> = { vigentes: 0, atencion: 0, pausadas: 0, bajas: 0, todas: filas.length };
  for (const f of filas) {
    for (const id of ['vigentes', 'atencion', 'pausadas', 'bajas'] as const) if (enFiltro(f, id)) c[id]++;
  }
  return c;
}

/** Sin tildes ni mayúsculas: «maria» encuentra a «María». */
const plano = (t: string) => t.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

export function filtrarContratadas(filas: readonly FilaContratada[], o: {
  filtro: FiltroContratadas; tipo: TipoPlan | 'TODOS'; planId?: string | null; texto: string;
}): FilaContratada[] {
  const q = plano(o.texto.trim());
  return filas.filter(f =>
    enFiltro(f, o.filtro)
    && (o.tipo === 'TODOS' || f.tipo === o.tipo)
    && (!o.planId || f.planId === o.planId)
    && (!q || plano(`${f.cliente} ${f.email} ${f.plan}`).includes(q)));
}
