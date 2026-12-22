'use client';

import { useState } from 'react';
import { ChevronDown, Circle, CircleCheck } from 'lucide-react';
import { cn } from '@/lib/utils';
import { nivelSeguridad, type PasoSeguridad } from '@/lib/auth/cuenta-seguridad-reglas';
import { Tarjeta } from './piezas';

export function NivelSeguridad({ pasos }: { pasos: PasoSeguridad[] }) {
  const hechos = pasos.filter(p => p.hecho).length;
  const faltan = pasos.length - hechos;
  // Con todo hecho se pliega sola; si la persona la toca, manda ella.
  const [abierto, setAbierto] = useState<boolean | null>(null);
  const visible = abierto ?? faltan > 0;
  return (
    <Tarjeta>
      <button
        type="button" onClick={() => setAbierto(!visible)} aria-expanded={visible}
        className="flex min-h-12 w-full items-center gap-2 py-2.5 text-left focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <ChevronDown size={16} aria-hidden className={cn('shrink-0 transition-transform', !visible && '-rotate-90')} />
        <span className="min-w-0 flex-1 text-[13px] font-semibold text-foreground">
          Nivel de seguridad {nivelSeguridad(pasos)}
          {faltan > 0 && ` · ${faltan} ${faltan === 1 ? 'paso' : 'pasos'} para reforzar tu cuenta`}
        </span>
        <span className="shrink-0 text-[13px] text-muted-foreground">{hechos} de {pasos.length} completados</span>
      </button>
      {visible && (
        <ul className="space-y-2 border-t border-border py-3 pl-6">
          {pasos.map(p => (
            <li key={p.id} className="flex items-start gap-2 text-[13px]">
              {p.hecho
                ? <CircleCheck size={15} className="mt-0.5 shrink-0 text-success" aria-label="Hecho" />
                : <Circle size={15} className="mt-0.5 shrink-0 text-muted-foreground" aria-label="Pendiente" />}
              <a href={`#${p.id}`} className={cn('hover:underline', p.hecho ? 'text-muted-foreground line-through' : 'text-foreground')}>{p.texto}</a>
            </li>
          ))}
        </ul>
      )}
    </Tarjeta>
  );
}
