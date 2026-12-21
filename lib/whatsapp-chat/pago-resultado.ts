// Qué se le cuenta a la alumna por WhatsApp cuando el WEBHOOK de Stripe termina de procesar su pago. PURO.
//
// Regla: «confirmada» solo si la reserva existe confirmada Y la pagó este pago. En cualquier otro caso con el dinero ya cobrado
// (clase llena, cerrada, ya tenía plaza…) NO se manda una confirmación falsa: se dice con claridad que el pago está recibido, que
// no hay plaza y que el estudio lo revisa. El caso queda conciliado en `pagos_clase` (COMPENSADA con su motivo: la clase queda a su
// favor, avisa al mostrador) y NO se vuelve a cobrar nada.
import type { Clase } from './motor.ts';
import { cuandoCorto } from './dialogo.ts';

export type DesenlaceParaChat =
  | { tipo: 'confirmada' }
  | { tipo: 'en-espera' }
  | { tipo: 'sin-plaza' }
  /** El motor aún no lo ha resuelto (reintento pendiente): no se dice nada todavía. */
  | { tipo: 'pendiente' };

const linea = (c: Clase) => `*${c.tipo}*\n${cuandoCorto(c.inicioISO)}${c.ubicacion ? `\n📍 ${c.ubicacion}` : ''}`;

export function mensajePagoResultado(d: DesenlaceParaChat, c: Clase): string | null {
  switch (d.tipo) {
    case 'confirmada': return `✅ Pago recibido y reserva confirmada\n\n${linea(c)}`;
    case 'en-espera':
      return `Hemos recibido tu pago, pero la clase se llenó justo antes de confirmarlo. Estás en la lista de espera, SIN plaza todavía:\n\n${linea(c)}\n\n` +
        'Si se libera una plaza te avisamos. El estudio lo está revisando y no se te cobrará nada más.';
    case 'sin-plaza':
      return `Hemos recibido tu pago, pero NO hemos podido confirmar tu plaza en:\n\n${linea(c)}\n\n` +
        'El estudio revisará tu caso y te contactará para devolverte el importe o dejártelo a tu favor. No se te cobrará nada más.';
    case 'pendiente': return null;
  }
}

/** De lo que dijo el motor común (`destinoDelPago`) y de lo que hay en la base de datos, a lo que se le cuenta. */
export function desenlaceParaChat(p: {
  destino: { tipo: string; motivo?: string } | null;
  /** ¿Existe la reserva de ESTE pago (`res-web-<pi>`) y está confirmada? */
  reservaDeEstePagoConfirmada: boolean;
}): DesenlaceParaChat {
  const t = p.destino?.tipo;
  if (t === 'reintentar' || t === 'reintentar-sin-sitio') return { tipo: 'pendiente' };
  if (t === 'compensada') return p.destino?.motivo === 'EN_ESPERA' ? { tipo: 'en-espera' } : { tipo: 'sin-plaza' };
  // `reservada`, o sin fila de pago (pagos anteriores al registro): manda la base de datos, nunca la suposición.
  return p.reservaDeEstePagoConfirmada ? { tipo: 'confirmada' } : { tipo: 'sin-plaza' };
}
