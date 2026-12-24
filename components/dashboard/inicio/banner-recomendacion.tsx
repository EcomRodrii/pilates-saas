'use client';

// El anuncio de una recomendación («¿Sabías que…?»): la primera tarjeta del motor que la trae
// (`lib/inicio/motor.ts`), así que solo sale cuando los datos del estudio la justifican.

import Image from 'next/image';
import Link from 'next/link';
import { X } from 'lucide-react';
import type { TarjetaContextual } from '@/lib/inicio/motor';

const IMAGEN: Partial<Record<string, string>> = {
  'compartir-enlace': 'apertura', 'clase-de-prueba': 'clase-prueba', 'recuperar-clientas': 'clientas', automatizaciones: 'mensajes',
};
const PRINCIPAL = 'zona-tactil inline-flex h-9 items-center rounded-full bg-foreground px-4 text-[13px] font-semibold text-background transition-opacity hover:opacity-90';

export function BannerRecomendacion({ tarjeta, onAparcar, onCompartir }: {
  tarjeta: TarjetaContextual;
  onAparcar: ((id: string, accion: 'posponer' | 'descartar') => void) | null;
  onCompartir: () => void;
}) {
  const imagen = IMAGEN[tarjeta.id];
  return (
    <aside aria-label="Recomendación" data-recomendacion={tarjeta.id}
      className="relative flex flex-col-reverse overflow-hidden rounded-[20px] border border-border bg-[color-mix(in_srgb,var(--success)_8%,var(--card))] sm:flex-row sm:items-stretch">
      <div className="flex min-w-0 flex-1 flex-col items-start justify-center gap-3 p-5 sm:p-7">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Recomendación</p>
        <p className="text-balance text-[18px] font-semibold leading-[1.3] tracking-[-0.015em] text-foreground sm:text-[20px]">{tarjeta.sabias}</p>
        <div className="flex flex-wrap items-center gap-3">
          {tarjeta.accion.href
            ? <Link href={tarjeta.accion.href} className={PRINCIPAL}>{tarjeta.accion.label}</Link>
            : <button type="button" onClick={onCompartir} className={PRINCIPAL}>{tarjeta.accion.label}</button>}
          {tarjeta.posponible && onAparcar && (
            <button type="button" onClick={() => onAparcar(tarjeta.id, 'posponer')} className="zona-tactil text-[13px] text-muted-foreground hover:text-foreground">
              Más tarde
            </button>
          )}
        </div>
      </div>
      {imagen && (
        <span className="relative block aspect-[2/1] sm:aspect-auto sm:w-[300px] sm:shrink-0">
          <Image src={`/inicio/${imagen}.webp`} alt="" fill sizes="(min-width: 640px) 300px, 90vw" className="object-cover" />
        </span>
      )}
      {tarjeta.descartable && onAparcar && (
        <button type="button" onClick={() => onAparcar(tarjeta.id, 'descartar')} aria-label={`Descartar: ${tarjeta.titulo}`}
          className="zona-tactil absolute right-3 top-3 inline-flex size-7 items-center justify-center rounded-full bg-white/85 text-[#1b1b1b]/70 shadow-[0_2px_8px_#0000001f]">
          <X size={14} aria-hidden />
        </button>
      )}
    </aside>
  );
}
