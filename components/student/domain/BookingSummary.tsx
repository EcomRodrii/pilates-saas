'use client';

import type { TonoPago } from '@/lib/student/como-se-paga';
import type { NombreIcono } from '@/components/student/ui/Icono';

/**
 * Cada tono con su cara. El fondo y la tinta salen de `.note--*`, que es el
 * componente de aviso que ya usan el recibo, la hoja de compra y la tienda — no
 * se repintan a mano aquí.
 */
export const CARA: Record<TonoPago, { icono: NombreIcono; clase: string }> = {
  ok: { icono: 'hecho', clase: 'note--ok' },
  coste: { icono: 'aviso', clase: 'note--warn' },
  bloqueo: { icono: 'cerrar', clase: 'note--danger' },
};
