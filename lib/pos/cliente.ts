'use client';

import { authHeader } from '@/lib/api-client';
import { mensajeSeguro, mensajeHttp } from '@/lib/errores';
import type { Factura } from '@/lib/types';
import type { PeticionVenta, EstadoPagoPOS, EstadoVentaPOS } from './tipos.ts';

// ─────────────────────────────────────────────────────────────────────────────
// Cliente del TPV. Vive aparte de `lib/api-client.ts` (3.000 líneas) porque es
// una superficie propia y acotada, y porque así el POS no arrastra el resto.
//
// Todas devuelven `{ ok } | { error }` en vez de lanzar: en un mostrador, una
// excepción sin capturar deja la pantalla en blanco con una clienta delante.
// ─────────────────────────────────────────────────────────────────────────────

export interface ProductoPOSCatalogo {
  id: string; nombre: string; descripcion: string | null; categoria: string;
  precio: number; activo: boolean; stock: number | null; stockMinimo: number;
  ivaPct: number; imagenUrl: string | null; sku: string | null; codigoBarras: string | null;
}
export interface PlanPOSCatalogo {
  id: string; nombre: string; descripcion: string | null; precio: number;
  tipo: 'MENSUAL' | 'BONO' | 'PUNTUAL'; sesiones: number | null;
  validezDias: number | null; ivaPct: number;
}
export interface CajaAbierta {
  id: string; fondoInicial: number; abiertaEn: string; abiertaPor: string | null;
}
export interface ResumenHoy {
  ventas: number; total: number; ticketMedio: number;
  porMetodo: { metodo: string; n: number; total: number }[];
  ultimas: { id: string; numero: number; total: number; metodoPago: string; realizadaEn: string; socioId: string | null }[];
}
export interface CatalogoPOS {
  ivaDefecto: number;
  cobro: {
    stripeConectado: boolean;
    datafonoEmparejado: boolean;
    /** De quién es el datáfono emparejado (el de Stripe o el SumUp Solo). */
    datafonoProveedor?: 'stripe' | 'sumup' | null;
    /** ¿Se le ofrece SumUp a este estudio? Sin Stripe, es lo que deja conectar un datáfono. */
    sumupDisponible?: boolean;
  };
  productos: ProductoPOSCatalogo[];
  planes: PlanPOSCatalogo[];
  caja: CajaAbierta | null;
  hoy: ResumenHoy;
}

/**
 * Lo que vuelve cuando algo no sale. `total`/`matricula` solo los trae el rechazo
 * `IMPORTE_NO_COINCIDE` de la venta: el total de verdad, para enseñarlo.
 */
export interface ErrorPOS {
  error: string;
  codigo?: string;
  total?: number;
  matricula?: number;
  matriculaPlanId?: string | null;
}

async function pedir<T>(url: string, init?: RequestInit): Promise<T | ErrorPOS> {
  try {
    const res = await fetch(url, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(await authHeader()), ...(init?.headers ?? {}) },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        error: mensajeSeguro(data.error, mensajeHttp(res.status)),
        ...(typeof data.codigo === 'string' ? { codigo: data.codigo } : {}),
        ...(typeof data.total === 'number' && Number.isFinite(data.total) ? { total: data.total } : {}),
        ...(typeof data.matricula === 'number' && Number.isFinite(data.matricula) ? { matricula: data.matricula } : {}),
        ...(typeof data.matriculaPlanId === 'string' ? { matriculaPlanId: data.matriculaPlanId } : {}),
      };
    }
    return data as T;
  } catch {
    return { error: 'No hemos podido conectar. Comprueba la conexión.' };
  }
}

export function cargarCatalogoPOS() {
  return pedir<CatalogoPOS>('/api/pos/catalogo');
}

export interface RespuestaVenta {
  ventaId: string; numero: number; subtotal: number; descuento: number;
  baseImponible: number; ivaTotal: number; total: number; cambio: number | null;
  estado: EstadoVentaPOS; pagoEstado: EstadoPagoPOS; yaExistia?: boolean;
  pago?: { referencia: string; url?: string | null };
  entrega?: { bonos: number; creditos: number; facturaSellada: boolean; avisos: string[] };
  codigo?: string;
}

export function registrarVenta(p: PeticionVenta) {
  return pedir<RespuestaVenta>('/api/pos/venta', { method: 'POST', body: JSON.stringify(p) });
}

/** Lo que costará la venta, contado por la misma RPC que la registra (matrícula incluida). */
export interface PresupuestoVenta {
  total: number;
  matricula: number;
  matriculaPlanId: string | null;
}

export type PeticionPresupuesto = Pick<PeticionVenta, 'lineas' | 'socioId' | 'descuentoTipo' | 'descuentoValor' | 'codigoDescuentoId'>;

/**
 * La vista previa del cobro. Una respuesta sin cifras (un 200 vacío, un proxy) es
 * un fallo, nunca «0 €» ni «sin matrícula»: la pantalla vuelve al total del ticket
 * y la venta lo comprueba igual al cobrar.
 */
export async function presupuestoVenta(p: PeticionPresupuesto): Promise<PresupuestoVenta | ErrorPOS> {
  const r = await pedir<Partial<PresupuestoVenta>>('/api/pos/venta/presupuesto', { method: 'POST', body: JSON.stringify(p) });
  if (esError(r)) return r;
  const { total, matricula, matriculaPlanId } = r;
  if (typeof total !== 'number' || !Number.isFinite(total) || total < 0
    || typeof matricula !== 'number' || !Number.isFinite(matricula) || matricula < 0) {
    return { error: 'No hemos podido calcular el total.' };
  }
  return { total, matricula, matriculaPlanId: typeof matriculaPlanId === 'string' && matriculaPlanId ? matriculaPlanId : null };
}

export interface RespuestaConfirmacion {
  ventaId: string; numero: number; estado: EstadoVentaPOS; pagoEstado: EstadoPagoPOS;
  total: number; motivo?: string | null; aviso?: string;
  entrega?: { bonos: number; creditos: number; facturaSellada: boolean; avisos: string[] };
}

export function confirmarPago(ventaId: string, accion: 'consultar' | 'cancelar' = 'consultar') {
  return pedir<RespuestaConfirmacion>('/api/pos/venta/confirmar', {
    method: 'POST', body: JSON.stringify({ ventaId, accion }),
  });
}

export interface EstadoCaja {
  caja: CajaAbierta | null;
  esperado: number;
  movimientos: {
    id: string; tipo: string; importe: number; metodoPago: string;
    concepto: string; referencia: string | null; creadoEn: string; creadoPor: string | null;
  }[];
}

export function cargarCaja() { return pedir<EstadoCaja>('/api/pos/caja'); }

export function abrirCaja(fondoInicial: number) {
  return pedir<{ cajaId: string; yaAbierta: boolean }>('/api/pos/caja', {
    method: 'POST', body: JSON.stringify({ accion: 'abrir', fondoInicial }),
  });
}

export function moverCaja(p: { tipo: 'ENTRADA' | 'SALIDA'; importe: number; concepto: string }) {
  return pedir<{ ok: true; saldo: number }>('/api/pos/caja', {
    method: 'POST', body: JSON.stringify({ accion: 'mover', ...p }),
  });
}

export function cerrarCaja(efectivoContado: number, notas?: string) {
  return pedir<{ esperado: number; contado: number; diferencia: number }>('/api/pos/caja', {
    method: 'POST', body: JSON.stringify({ accion: 'cerrar', efectivoContado, notas }),
  });
}

/**
 * La factura de una venta ya cobrada, para dársela a quien la pide en el
 * mostrador. Devuelve `factura: null` con un `motivo` legible cuando todavía
 * no está sellada — un hueco mudo dejaría a quien atiende sin nada que decir.
 */
export function cargarFacturaVenta(ventaId: string) {
  return pedir<{ factura: Factura | null; receptor: { telefono: string | null; email: string | null } | null; motivo?: string; numeroVenta?: number }>(
    `/api/pos/factura?ventaId=${encodeURIComponent(ventaId)}`,
  );
}

/**
 * Engancha a una ficha una venta que se cobró sin clienta (clase de prueba,
 * compra de mostrador). El bono se entrega en ese momento, no antes.
 */
export function asignarVentaAClienta(ventaId: string, socioId: string) {
  return pedir<{ ok: true; numero: number | null; reciboId: string | null; entrega: { bonos: number; creditos: number; facturaSellada: boolean; avisos: string[] } }>(
    '/api/pos/venta/asignar', { method: 'POST', body: JSON.stringify({ ventaId, socioId }) },
  );
}

/** Una venta del TPV cobrada sin clienta con un plan todavía sin entregar. */
export interface VentaPorAsignar { id: string; numero: number; total: number; realizadaEn: string }

/**
 * ¿Está este plan cobrado en el TPV y «por asignar»? Lo pregunta la ficha antes
 * de dar de alta el plan, para no cobrarlo dos veces (ver la ruta).
 */
export function ventasPorAsignarDePlan(planId: string) {
  return pedir<{ ventas: VentaPorAsignar[] }>(`/api/pos/ventas/por-asignar?planId=${encodeURIComponent(planId)}`);
}

/**
 * `soloApuntar`: venta cobrada con SumUp cuya devolución YA consta en SumUp (hecha
 * desde su app): se apunta aquí sin devolver nada más. Solo lo acepta el servidor
 * si SumUp tiene devuelto justo eso de más (ver `decidirDevolucionSumup`).
 */
export function devolverVenta(p: { ventaId: string; lineas?: { lineaId: string; cantidad: number }[]; motivo?: string; soloApuntar?: boolean }) {
  return pedir<{ ok: true; devolucionId: string; importe: number; esTotal: boolean; dineroDevuelto: boolean; creditosRetirados: number; enEfectivo: boolean; yaEstaba?: boolean; sinQuitar?: boolean }>(
    '/api/pos/devolucion', { method: 'POST', body: JSON.stringify(p) },
  );
}

export interface MovimientoStock {
  id: string; fecha: string;
  tipo: 'ENTRADA' | 'MERMA' | 'AJUSTE' | 'VENTA' | 'DEVOLUCION';
  /** Con signo: +12 entraron, −3 se perdieron. */
  cantidad: number;
  stockResultante: number | null;
  detalle: string | null;
  quien: string | null;
}

export function cargarStock(productoId: string) {
  return pedir<{
    producto: { id: string; nombre: string; stock: number | null; stockMinimo: number };
    movimientos: MovimientoStock[];
  }>(`/api/pos/stock?productoId=${encodeURIComponent(productoId)}`);
}

/**
 * ⚠️ `cantidad` significa dos cosas según el tipo, y la pantalla lo pregunta
 * en consecuencia: unidades que entran o se pierden en ENTRADA/MERMA, y
 * cuántas HAY de verdad en AJUSTE. La diferencia la calcula el servidor con la
 * fila bloqueada, para que no se cuele una venta entre contar y guardar.
 */
export function moverStock(p: {
  productoId: string; tipo: 'ENTRADA' | 'MERMA' | 'AJUSTE'; cantidad: number;
  motivo?: string; costeUnitario?: number;
}) {
  return pedir<{ ok: true; stockAnterior: number | null; stock: number | null; delta: number }>(
    '/api/pos/stock', { method: 'POST', body: JSON.stringify(p) },
  );
}

// ─── Cobrar un recibo desde el mostrador ─────────────────────────────────────
// Efectivo NO pasa por aquí: lo cierra `marcarCobrado` del contexto, que va a
// `/api/cobros/marcar-cobrado` (y el servidor lo apunta en caja). Esto es solo para lo que confirma un tercero.

/**
 * `intentoId`: uno nuevo por cada toque de «Cobrar» (`uuidV4`). Es la clave del
 * cobro ante el proveedor: el mismo intento repetido recibe el mismo cobro, y uno
 * nuevo tras cancelar o un rechazo, otro (ver `claveCobroRecibo`).
 */
export function cobrarReciboEnMostrador(reciboId: string, metodo: 'DATAFONO' | 'BIZUM', intentoId: string) {
  return pedir<{ reciboId: string; referencia: string; url: string | null; pagoEstado: EstadoPagoPOS; importe: number }>(
    '/api/pos/recibo', { method: 'POST', body: JSON.stringify({ reciboId, metodo, intentoId }) },
  );
}

/**
 * `referencia`: el cobro que espera esta Caja (el que devolvió
 * `cobrarReciboEnMostrador`). Si otro camino ya lo cerró y soltó el recibo (el
 * aviso de Stripe, el conciliador), con ella el servidor dice qué pasó.
 */
export function confirmarCobroRecibo(
  reciboId: string, metodo: 'DATAFONO' | 'BIZUM', accion: 'consultar' | 'cancelar' = 'consultar', referencia?: string | null,
) {
  return pedir<{
    reciboId: string; estado: string; pagoEstado: EstadoPagoPOS; importe: number;
    cobrado?: boolean; motivo?: string | null; aviso?: string;
  }>('/api/pos/recibo/confirmar', {
    method: 'POST', body: JSON.stringify({ reciboId, metodo, accion, ...(referencia ? { referencia } : {}) }),
  });
}

/** ¿La respuesta trae un error? Estrecha el tipo para no repetir el `in` por todas partes. */
export function esError<T extends object>(r: T | { error: string }): r is { error: string } {
  return 'error' in r && typeof (r as { error: unknown }).error === 'string';
}
