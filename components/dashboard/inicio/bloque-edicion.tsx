'use client';

// ─────────────────────────────────────────────────────────────────────────────
// La edición en el Inicio: una pieza editorial propia, no una tarjeta más.
//
// ⚠️ Aquí no hay nombres ni textos de ediciones: llegan de `/api/inicio`, que solo los manda si la edición está
// publicada y aprobada. Así el paquete del navegador no adelanta la que viene. El arte de cada una es el suyo de
// siempre; el de las ediciones con fecha es
// `/editions/<slug>/inicio.webp` (3:1, con el dibujo a la derecha), detrás de la misma puerta.
// ─────────────────────────────────────────────────────────────────────────────

import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, X } from 'lucide-react';
import { ArteRayos } from '@/components/edicion/arte-rayos';
import { cn } from '@/lib/utils';
import type { EdicionInicio } from './use-datos-inicio';

/** La primera edición es anterior a la puerta: su arte es el dibujo de rayos, no una imagen. */
const SIN_IMAGEN = 'invierno-26';

export function BloqueEdicion({ edicion, onDescartar }: { edicion: EdicionInicio; onDescartar: () => void }) {
  // Quien cerró el aviso anterior de esta misma edición no la vuelve a ver aquí.
  const [yaCerrada] = useState(() => {
    try { return localStorage.getItem(`tentare:aviso-edicion:${edicion.slug}`) === '1'; } catch { return false; }
  });
  if (yaCerrada) return null;
  const rayos = edicion.slug === SIN_IMAGEN;
  // El color de fondo de cada arte, para que el velo no se note.
  const fondo = rayos ? '#051daa' : '#08130f';
  return (
    <section aria-label={`${edicion.marca} ${edicion.periodo}`} data-bloque-edicion={edicion.slug} className="relative">
      <Link
        href={edicion.href}
        className={cn('group relative isolate flex flex-col justify-end overflow-hidden rounded-[20px] text-white no-underline sm:min-h-[264px] sm:justify-center', rayos ? 'min-h-[240px]' : 'min-h-[360px]')}
        style={{ background: fondo }}
      >
        {rayos ? (
          <span aria-hidden className="absolute inset-0 -z-10 opacity-90 sm:left-1/4"><ArteRayos velocidad={0.6} /></span>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- WebP ya optimizada y detrás de la puerta de publicación; decorativa
          <img
            src={`/editions/${edicion.slug}/inicio.webp`}
            alt=""
            aria-hidden
            className="absolute inset-x-0 top-0 -z-10 h-[55%] w-full object-cover object-right sm:inset-y-0 sm:h-full"
          />
        )}
        {/* El texto se lee sobre cualquier arte: velo del color del fondo, desde abajo en el móvil y desde su lado en grande. */}
        <span aria-hidden className="absolute inset-0 -z-10 sm:hidden" style={{ background: `linear-gradient(to top, ${fondo} 45%, transparent 70%)` }} />
        <span aria-hidden className="absolute inset-0 -z-10 hidden sm:block" style={{ background: `linear-gradient(to right, ${fondo} 20%, transparent 65%)` }} />
        <span className="flex max-w-[460px] flex-col items-start gap-3 p-6 sm:p-9">
          <span className="text-[12px] font-medium uppercase tracking-[0.14em] text-white/70">{edicion.marca} · {edicion.periodo}</span>
          <span className="text-balance text-[30px] font-medium leading-[1.05] tracking-[-0.03em] sm:text-[40px]">{edicion.lema}</span>
          <span className="mt-2 inline-flex h-9 items-center gap-2 rounded-full bg-white px-4 text-[13px] font-medium text-[#0b0b0b] transition-transform group-hover:translate-x-0.5">
            Ver la edición<ArrowRight size={14} aria-hidden />
          </span>
        </span>
      </Link>
      <button type="button" onClick={onDescartar} aria-label={`Descartar: ${edicion.marca} ${edicion.periodo}`} className="zona-tactil absolute right-3 top-3 inline-flex size-7 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur-[4px] hover:bg-black/55">
        <X size={14} aria-hidden />
      </button>
    </section>
  );
}
