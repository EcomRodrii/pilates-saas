'use client';

// La reserva de Bio es el widget de /reservar en una hoja: un solo camino de reserva y de cobro que mantener.

import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

export function HojaReserva({ href, abierta, onCerrar }: { href: string; abierta: boolean; onCerrar: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (!abierta) { d.close(); return; }
    d.showModal();
    const antes = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = antes; };
  }, [abierta]);
  return (
    <dialog ref={ref} onClose={onCerrar} aria-label="Reservar"
      className="m-0 mt-auto h-[92dvh] max-h-none w-full max-w-none overflow-hidden rounded-t-2xl bg-white p-0 backdrop:bg-black/50 sm:m-auto sm:max-w-[520px] sm:rounded-2xl">
      <div className="flex h-full flex-col">
        <div className="flex justify-end border-b border-black/5 bg-white p-1">
          <button type="button" aria-label="Cerrar" onClick={onCerrar} className="grid size-11 place-items-center rounded-full text-[#111]"><X size={20} aria-hidden /></button>
        </div>
        {/* Cerrar solo la oculta: lo que la alumna llevaba escrito sigue ahí al volver. */}
        <iframe src={href} title="Reservar" allow="payment" className="min-h-0 w-full flex-1 border-0" />
      </div>
    </dialog>
  );
}
