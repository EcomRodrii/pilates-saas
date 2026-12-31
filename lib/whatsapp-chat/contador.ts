// Mensajes de servicio ENTREGADOS por número y mes: Meta regala un cupo al mes por número y cobra a partir de ahí. Aquí solo
// las reglas, PURAS; guardar y contar está en `contador-servidor.ts`.
// https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/ (leído el 25-12-2026).

/** Lo que Meta regala al mes por número. */
export const CUPO_META = 1000;
/** El bot no pasa de aquí: los últimos 5 del cupo quedan para mandar el enlace a la app a quien escriba después. */
export const TOPE_SERVICIO_DEFECTO = 995;
export const AVISO_SERVICIO = 950;
/**
 * Meta reinicia el cupo a las 00:00 de la zona de la CUENTA DE MENSAJERÍA, que Tentare no conoce todavía: se usa la de
 * España. Pendiente de comprobar con una cuenta real (docs/WHATSAPP-RESERVAS.md).
 */
export const ZONA_FACTURACION = 'Europe/Madrid';

export function mesFacturacion(fecha: Date, zona = ZONA_FACTURACION): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit' }).format(fecha).slice(0, 7);
}

export interface EstadoMensajeMeta {
  status?: string;
  timestamp?: string;
  pricing?: { category?: string; type?: string };
}

/**
 * ¿Este aviso de Meta gasta cupo? Solo un mensaje ENTREGADO (o ya leído) de la categoría de servicio. Las plantillas llevan
 * otra categoría y van aparte; lo que entra por un anuncio (`free_entry_point`) no descuenta. Que el mismo mensaje llegue
 * como entregado y como leído no cuenta dos veces: la fila es única por su id.
 */
export function cuentaComoServicio(s: EstadoMensajeMeta): boolean {
  return (s.status === 'delivered' || s.status === 'read')
    && s.pricing?.category === 'service' && s.pricing.type !== 'free_entry_point';
}

/** Vacío o no válido = el máximo. Se puede bajar, nunca subir. «0» es válido: no contestar nada en automático. */
export function leerTope(v: string | undefined): number {
  const n = Number(v?.trim() || NaN);
  return Number.isInteger(n) && n >= 0 ? Math.min(n, TOPE_SERVICIO_DEFECTO) : TOPE_SERVICIO_DEFECTO;
}

export interface EstadoContador { usados: number; tope: number; avisar: boolean; agotado: boolean }

export function estadoContador(usados: number, tope: number): EstadoContador {
  // El aviso es a los 950; con un tope más bajo, al 95 % de ese tope.
  const umbral = Math.min(AVISO_SERVICIO, Math.floor(tope * 0.95));
  return { usados, tope, avisar: usados >= umbral, agotado: usados >= tope };
}
