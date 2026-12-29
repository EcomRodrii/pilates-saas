// Membresías en Tentare Manager: lo que enseña cada tarifa. Sus textos y cuentas son los del catálogo del panel
// (`lib/planes/cifras-paquetes.ts`). Puro y con imports relativos: membresias-reglas.test.ts.
import { nombrePeriodo } from '../bono-logic.ts';
import { clasesDeTarifa, clientasPorPlan, datosDeTarjeta, type PlanParaTarjeta, type SuscripcionParaCifras } from '../planes/cifras-paquetes.ts';
import { ventaCerrada } from '../planes/venta-cerrada.ts';
import type { TipoPlan } from '../types.ts';

export interface MembresiaGestion {
  id: string;
  nombre: string;
  tipo: TipoPlan;
  precio: number;
  /** Cada cuánto se cobra una cuota («mes», «trimestre»); `null` en lo que se paga una vez. */
  periodo: string | null;
  /** «2 clases por semana», «10 sesiones». */
  incluye: string;
  /** «Se renueva cada mes», «Caduca a los 60 días». */
  caducidad: string;
  porSesion: number | null;
  /** A qué clases da acceso; vacío, a todas. */
  clases: string[];
  /** Último día de la oferta. */
  ofertaHasta: string | null;
  matricula: number;
  /** Solo para la primera visita, en el widget «Clase de prueba». */
  esPrueba: boolean;
  activo: boolean;
  /** Bono combinado con la venta cerrada: aunque esté puesto a la venta, hoy no lo compra nadie. */
  ventaCerrada: boolean;
  /** Personas distintas que la tienen en vigor. */
  clientes: number;
}

type Plan = PlanParaTarjeta & { id: string; nombre: string; tipo: TipoPlan; activo: boolean; matricula?: number | null; esPrueba?: boolean; ofertaHasta?: string | null; tiposClaseIds?: readonly string[] | null; repartoSesiones?: unknown };

const ORDEN: Record<TipoPlan, number> = { MENSUAL: 0, BONO: 1, PUNTUAL: 2 };

/** `ventaAbierta`: la de bonos combinados del estudio (`studios.bonos_combinados_venta_abierta`). Las que se venden, primero; y dentro, cuotas, bonos y sueltas, de menos a más precio. */
export function membresiasDe(planes: readonly Plan[], suscripciones: readonly SuscripcionParaCifras[], tipos: readonly { id: string; nombre: string }[], hoy: string, ventaAbierta?: boolean | null): MembresiaGestion[] {
  const clientes = clientasPorPlan(suscripciones, hoy);
  return planes.map((p) => {
    const { sesiones, caducidad, porSesion } = datosDeTarjeta(p);
    return {
      id: p.id, nombre: p.nombre, tipo: p.tipo, precio: Number(p.precio), periodo: p.tipo === 'MENSUAL' ? nombrePeriodo(p) : null,
      incluye: sesiones, caducidad, porSesion, matricula: Number(p.matricula ?? 0),
      clases: clasesDeTarifa(p, tipos), ofertaHasta: p.ofertaHasta ?? null, esPrueba: p.esPrueba === true, activo: p.activo, ventaCerrada: ventaCerrada(p, ventaAbierta), clientes: clientes.get(p.id) ?? 0,
    };
  }).sort((a, b) => Number(b.activo) - Number(a.activo) || ORDEN[a.tipo] - ORDEN[b.tipo] || a.precio - b.precio || a.nombre.localeCompare(b.nombre, 'es'));
}

/** En qué está, con las palabras del panel. Sin precio es un borrador, y así no se puede vender. */
export function ventaDe(m: Pick<MembresiaGestion, 'activo' | 'precio' | 'ventaCerrada'>): { texto: string; tono?: 'exito' | 'info' } {
  if (m.activo) return m.ventaCerrada ? { texto: 'Venta cerrada' } : { texto: 'A la venta', tono: 'exito' };
  return m.precio > 0 ? { texto: 'No a la venta' } : { texto: 'Borrador', tono: 'info' };
}
