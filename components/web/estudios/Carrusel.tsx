'use client';
// Fila de tarjetas que se desliza; con ratón, flechas para avanzar de tres en tres.
import { useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

const FLECHA = 'absolute top-[38%] z-10 hidden h-10 w-10 items-center justify-center rounded-full border border-[#d9d9d9] bg-white shadow-md hover:bg-[#f7faf8] lg:flex';

export function Carrusel({ etiqueta, flechas, children }: { etiqueta: string; flechas: boolean; children: React.ReactNode }) {
  const fila = useRef<HTMLUListElement>(null);
  const mueve = (sentido: 1 | -1) => fila.current?.scrollBy({ left: sentido * fila.current.clientWidth, behavior: 'smooth' });
  return (
    <div className="relative">
      <ul ref={fila} aria-label={etiqueta} className="-m-1 flex snap-x snap-mandatory scroll-px-1 gap-4 overflow-x-auto p-1 pb-3 [scrollbar-width:thin]">{children}</ul>
      {flechas && (
        <>
          <button type="button" aria-label="Estudios anteriores" onClick={() => mueve(-1)} className={`${FLECHA} -left-5`}><ChevronLeft size={20} aria-hidden /></button>
          <button type="button" aria-label="Más estudios" onClick={() => mueve(1)} className={`${FLECHA} -right-5`}><ChevronRight size={20} aria-hidden /></button>
        </>
      )}
    </div>
  );
}
