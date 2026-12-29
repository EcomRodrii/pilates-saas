// Quién puede ver cada cosa de las clases online. Lo decide SOLO el servidor con estas funciones; la app pinta lo que
// le llega. Decisiones del fundador (9-dic-2026): con bono basta tenerlo activo (ver no gasta sesiones) y la alumna
// solo ve lo suyo, sin tienda ni botones para desbloquear.

export type AccesoColeccion = 'TODAS' | 'CUOTA' | 'PLANES' | 'PERSONAS';

export interface SuscripcionParaAcceso {
  planId: string;
  tipoPlan: 'MENSUAL' | 'BONO' | 'PUNTUAL';
  estado: string;
  fechaFin: string | null;
  sesionesRestantes: number | null;
  /** Venta anticipada: sin derechos antes de este día. */
  derechosDesde?: string | null;
}

export interface AlumnaParaAcceso {
  /** El «hoy» del estudio (Madrid), `hoyEnEstudio()`. */
  hoy: string;
  enPausa: boolean;
  suscripciones: readonly SuscripcionParaAcceso[];
  /** Colecciones para las que el estudio la ha autorizado a mano. */
  autorizada: ReadonlySet<string>;
}

export interface ColeccionParaAcceso {
  id: string;
  publicada: boolean;
  acceso: AccesoColeccion;
  planIds: readonly string[];
}

/** El mismo criterio que `socio_tiene_entitlement_activo` (sin mirar el tipo de clase). */
export function suscripcionVigente(s: SuscripcionParaAcceso, hoy: string): boolean {
  if (s.estado !== 'ACTIVA') return false;
  if (s.derechosDesde && s.derechosDesde > hoy) return false;
  if (s.fechaFin !== null && s.fechaFin < hoy) return false;
  return s.tipoPlan === 'MENSUAL' || (s.sesionesRestantes ?? 0) > 0;
}

export function puedeVerColeccion(c: ColeccionParaAcceso, a: AlumnaParaAcceso): boolean {
  if (!c.publicada) return false;
  if (c.acceso === 'TODAS') return true;
  if (c.acceso === 'PERSONAS') return a.autorizada.has(c.id);
  if (a.enPausa) return false;
  const vigentes = a.suscripciones.filter((s) => suscripcionVigente(s, a.hoy));
  if (c.acceso === 'CUOTA') return vigentes.some((s) => s.tipoPlan === 'MENSUAL');
  return vigentes.some((s) => c.planIds.includes(s.planId));
}

export type EstadoDirecto = 'pronto' | 'abierto' | 'terminado';

/** Se abre `minutosAntes` del inicio y se cierra al acabar la clase. */
export function estadoDirecto(inicio: string, fin: string, minutosAntes: number, ahora: Date): EstadoDirecto {
  const t = ahora.getTime();
  if (t >= Date.parse(fin)) return 'terminado';
  return t >= Date.parse(inicio) - minutosAntes * 60_000 ? 'abierto' : 'pronto';
}

/** El enlace de un directo solo sale con plaza confirmada, la clase en pie y dentro de su ventana. */
export function puedeEntrarAlDirecto(p: {
  estadoReserva: string | null;
  claseCancelada: boolean;
  inicio: string;
  fin: string;
  minutosAntes: number;
  ahora: Date;
}): boolean {
  if (p.claseCancelada) return false;
  if (p.estadoReserva !== 'CONFIRMADA' && p.estadoReserva !== 'ASISTIDA') return false;
  return estadoDirecto(p.inicio, p.fin, p.minutosAntes, p.ahora) === 'abierto';
}
