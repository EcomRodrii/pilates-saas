'use client';
import { Button } from '@/components/student/ui/Button';
import { Icono } from '@/components/student/ui/Icono';
import type { Disponibilidad } from '@/lib/student/tipos';
/** CTA persistente de la ficha de clase. El texto refleja la disponibilidad; offline se bloquea. */
export function BookingButton({ estado, online, onReservar, onEspera, onCancelar }: { estado: Disponibilidad; online: boolean; onReservar: () => void; onEspera: () => void; onCancelar: () => void }) {
  if (!online) return <Button full disabled>Sin conexión: no se puede reservar</Button>;
  if (estado === 'reservada') return <Button full variant="secondary" style={{ height: 52 }} onClick={onCancelar}>Reservada ✓ · Gestionar</Button>;
  if (estado === 'lista-espera') return <Button full variant="secondary" style={{ height: 52 }} onClick={onCancelar}>En lista de espera · Salir</Button>;
  if (estado === 'por-aprobar') return <Button full variant="secondary" style={{ height: 52 }} onClick={onCancelar}>Pendiente de confirmar · Gestionar</Button>;
  if (estado === 'completa') return <Button full onClick={onEspera}>Unirme a la lista de espera</Button>;
  if (estado === 'no-disponible') return <Button full disabled>Clase completa</Button>;
  // «Reservar ahora», como en el horario y en el último paso de pagar. Que quedan pocas ya lo dice el chip de
  // plazas de arriba.
  return (
    <Button full className="boton-cta" onClick={onReservar}>
      Reservar ahora
      <span aria-hidden className="boton-cta__flecha"><Icono nombre="flecha-derecha" tamano={20} /></span>
    </Button>
  );
}
