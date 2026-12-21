// ─────────────────────────────────────────────────────────────────────────────
// Detalle de una membresía contratada (21-dic-2026): sus reservas y lo que dice
// el libro de su saldo, para el equipo.
//
// Solo LEE. Quién paga cada reserva lo decidió `reservar_plaza` al reservar y lo
// dejó en `reservas.bono_suscripcion_id`; aquí no se vuelve a decidir nada. El
// libro es `movimientos_derecho` (migr 20261002133851) leído por el mismo
// servidor que la app de la alumna (`lib/student/mis-bonos-servidor.ts`); este
// fichero solo pone los textos en tercera persona, para el equipo.
//
// Sin `@/` ni UI: corre con `node --test`.
// ─────────────────────────────────────────────────────────────────────────────

import type { EstadoReserva, Reserva, Sesion, Suscripcion, TipoClase } from '../types.ts';
import type { MovimientoBonoVista } from '../student/movimientos-bono.ts';
import { fechaCorta } from '../student/formato.ts';

/**
 * Qué derecho cubre una reserva, visto desde ESTA membresía:
 * - `esta`: gastó una sesión de esta membresía;
 * - `otro-bono`: gastó una sesión de otro bono suyo;
 * - `sin-gasto`: no gastó saldo de ningún bono (la cubre su cuota, una recuperación o una cortesía, o es anterior a
 *   que se rastreara quién paga).
 */
export type CoberturaReserva = 'esta' | 'otro-bono' | 'sin-gasto';

export const COBERTURA_TEXTO: Record<CoberturaReserva, string> = {
  esta: 'Gasta de esta membresía',
  'otro-bono': 'Gasta de otro bono',
  'sin-gasto': 'Sin gastar saldo',
};

export interface ReservaDeMembresia {
  id: string;
  inicio: string;
  clase: string;
  estado: EstadoReserva;
  cubre: CoberturaReserva;
  claseCancelada: boolean;
}

/** Reservas que siguen vivas: las que una pausa, una baja o un cambio pueden dejar sin derecho. */
const ESTADOS_VIVOS: ReadonlySet<EstadoReserva> = new Set<EstadoReserva>(['CONFIRMADA', 'LISTA_ESPERA', 'PENDIENTE_APROBACION']);

export function coberturaDe(r: Pick<Reserva, 'bonoSuscripcionId'>, suscripcionId: string): CoberturaReserva {
  if (!r.bonoSuscripcionId) return 'sin-gasto';
  return r.bonoSuscripcionId === suscripcionId ? 'esta' : 'otro-bono';
}

/**
 * Las reservas de la persona de esta membresía:
 * - `proximas`: las vivas de clases que aún no han empezado, de la más cercana a la más lejana;
 * - `gastadas`: las ya pasadas que gastaron saldo de ESTA membresía, de la más reciente a la más antigua.
 */
export function reservasDeMembresia({ suscripcion, reservas, sesiones, tiposClase, ahoraMs, maxGastadas = 5 }: {
  suscripcion: Pick<Suscripcion, 'id' | 'socioId'>;
  reservas: readonly Reserva[];
  sesiones: readonly Sesion[];
  tiposClase: readonly Pick<TipoClase, 'id' | 'nombre'>[];
  ahoraMs: number;
  maxGastadas?: number;
}): { proximas: ReservaDeMembresia[]; gastadas: ReservaDeMembresia[] } {
  const sesionPorId = new Map(sesiones.map(s => [s.id, s]));
  const nombreTipo = new Map(tiposClase.map(t => [t.id, t.nombre]));
  const proximas: ReservaDeMembresia[] = [];
  const gastadas: ReservaDeMembresia[] = [];
  for (const r of reservas) {
    if (r.socioId !== suscripcion.socioId) continue;
    const s = sesionPorId.get(r.sesionId);
    if (!s) continue;
    const t = Date.parse(s.inicio);
    if (Number.isNaN(t)) continue;
    const fila: ReservaDeMembresia = {
      id: r.id, inicio: s.inicio, clase: nombreTipo.get(s.tipoClaseId) ?? 'Clase', estado: r.estado,
      cubre: coberturaDe(r, suscripcion.id), claseCancelada: s.cancelada === true,
    };
    if (t > ahoraMs) {
      if (ESTADOS_VIVOS.has(r.estado) && !fila.claseCancelada) proximas.push(fila);
    } else if (fila.cubre === 'esta') {
      gastadas.push(fila);
    }
  }
  proximas.sort((a, b) => a.inicio.localeCompare(b.inicio));
  gastadas.sort((a, b) => b.inicio.localeCompare(a.inicio));
  return { proximas, gastadas: gastadas.slice(0, maxGastadas) };
}

/** Cómo terminó una reserva, para el equipo. */
export function estadoReservaTexto(estado: string | undefined, canceladaTarde: boolean | null | undefined): string | null {
  switch (estado) {
    case 'ASISTIDA': return 'Asistió';
    case 'NO_ASISTIO': return 'No asistió';
    case 'CANCELADA': return canceladaTarde === true ? 'Cancelada fuera de plazo' : 'Cancelada';
    case 'CONFIRMADA': return 'Reservada';
    case 'LISTA_ESPERA': return 'En lista de espera';
    case 'PENDIENTE_APROBACION': return 'Pendiente de aprobar';
    default: return null;
  }
}

const conSigno = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0');

/**
 * Lo que dice cada movimiento del libro, para el equipo (la app de la alumna usa `textoMovimiento`, en segunda persona).
 * ⚠️ Una COMPRA es «Bono activado», nunca «Compra»: el trigger del libro apunta COMPRA en cualquier alta del bono,
 * también si se importó o fue una cortesía.
 */
export function textoMovimientoEquipo(m: MovimientoBonoVista): { cifra: string; titulo: string; detalle: string | null } {
  const cifra = conSigno(m.delta);
  const clase = m.claseInfo ? `${m.claseInfo.nombre} · ${fechaCorta(m.claseInfo.fecha)}` : null;
  switch (m.clase) {
    case 'apertura':
      return { cifra: String(m.delta), titulo: 'Saldo al empezar a apuntarse', detalle: null };
    case 'compra':
      return { cifra, titulo: 'Bono activado', detalle: null };
    case 'renovacion':
      return { cifra, titulo: 'Renovación', detalle: null };
    case 'consumo':
      return { cifra, titulo: clase ?? 'Reserva', detalle: estadoReservaTexto(m.estadoReserva, m.canceladaTarde) };
    case 'devolucion': {
      const porque = m.claseCancelada
        ? 'Devuelta: se canceló la clase'
        : m.estadoReserva === 'CANCELADA' && m.canceladaTarde === false
          ? 'Devuelta: cancelada a tiempo'
          : 'Sesión devuelta';
      return { cifra, titulo: porque, detalle: clase };
    }
    default:
      return { cifra, titulo: 'Ajuste del saldo', detalle: null };
  }
}

/**
 * Qué se puede decir del historial registrado frente al saldo vigente.
 *
 * El saldo que vale es `suscripciones.sesiones_restantes` (el del contrato). El libro
 * (`movimientos_derecho`) llegó después: hay bonos vivos con saldo y sin ningún movimiento, así
 * que NUNCA se reconstruye el saldo desde el libro ni se lee «sin movimientos» como cero.
 * - `sin-registro`: no hay ningún movimiento registrado.
 * - `parcial`: el historial empieza con una apertura (lo anterior no está registrado).
 * - `no-explica`: el historial no suma el saldo vigente (`ledger_conciliacion` con fila).
 * - `completo`: el historial explica el saldo vigente.
 */
export type EstadoHistorial = 'sin-registro' | 'parcial' | 'no-explica' | 'completo';

export function estadoHistorial(p: { movimientosCargados: number; hayMas: boolean; cuadra: boolean; historialCompleto: boolean }): EstadoHistorial {
  if (p.movimientosCargados === 0 && !p.hayMas) return 'sin-registro';
  if (!p.cuadra) return 'no-explica';
  if (!p.historialCompleto) return 'parcial';
  return 'completo';
}

export const AVISO_HISTORIAL: Record<EstadoHistorial, string | null> = {
  'sin-registro': 'Este bono no tiene movimientos registrados: es anterior al registro. Su saldo vigente es el del contrato, no cero.',
  'no-explica': 'El historial registrado no suma el saldo vigente. Vale el saldo vigente; no lo ajustes solo para que cuadre.',
  parcial: null,
  completo: null,
};
