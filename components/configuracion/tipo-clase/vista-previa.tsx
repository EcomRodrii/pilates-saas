'use client';

import { imagenDeClase } from '@/lib/imagenes-por-defecto';
import { NIVEL_LABELS, plazasSiPropias, type ClaseForm } from '@/lib/configuracion/tipo-clase-form';
import { cn } from '@/lib/utils';

// «Así la verá tu cliente»: lo que se está configurando con su forma real, en los tres sitios donde se ve. Cambia
// mientras se escribe.

export function VistaPrevia({ form, fotoUrl, logoUrl, bannerNuevo, esNueva, onEditarImagenes, className }: {
  form: ClaseForm;
  fotoUrl?: string | null;
  logoUrl?: string | null;
  /** Al crear: el banner de Tentare que se ha elegido (aún no hay clase a la que subir uno propio). */
  bannerNuevo?: string | null;
  esNueva?: boolean;
  onEditarImagenes?: () => void;
  className?: string;
}) {
  const nombre = form.nombre.trim() || 'Tu clase';
  const plazas = plazasSiPropias(form.aforoPorDefecto);
  const partes = [NIVEL_LABELS[form.nivel], `${form.duracionMinutos || '—'} min`];
  if (plazas) partes.push(plazas);
  const aforo = parseInt(form.aforoPorDefecto, 10);
  const banner = bannerNuevo ?? imagenDeClase({ fotoUrl, nombre: form.nombre });
  return (
    <section data-slot="card" className={cn('rounded-2xl bg-card p-4 sm:p-5', className)} aria-label="Vista previa">
      <h3 className="mb-3 text-[13px] font-semibold leading-5 text-foreground">Así la verá tu cliente</h3>

      <p className="mb-1.5 text-[12px] leading-4 text-muted-foreground">En la agenda</p>
      <div
        className="rounded-xl px-3 py-2"
        style={{ backgroundColor: `color-mix(in srgb, ${form.color} 55%, #fff)`, borderLeft: `3px solid ${form.color}` }}
      >
        <p className="truncate text-[13px] font-semibold leading-5 text-[#101010]">{nombre}</p>
        <p className="text-[12px] leading-4 text-[#303030]">09:00 · {Number.isFinite(aforo) ? `0/${aforo}` : 'plazas de la sala'}</p>
      </div>

      <p className="mb-1.5 mt-4 text-[12px] leading-4 text-muted-foreground">En su horario</p>
      <div className="flex items-center gap-3 rounded-xl bg-[var(--pn-superficie-2,var(--muted))] p-2.5">
        {logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- puede ser una URL de Storage o pegada; next/image exigiría allowlist de dominios
          <img src={logoUrl} alt="" className="h-9 w-9 shrink-0 rounded-[10px] object-cover" />
        ) : (
          <span className="h-9 w-9 shrink-0 rounded-[10px] border border-dashed border-border bg-card" aria-hidden="true" />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold leading-5 text-foreground">{nombre}</p>
          <p className="truncate text-[12px] leading-4 text-muted-foreground">{partes.join(' · ')}</p>
        </div>
        <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: form.color }} aria-hidden="true" />
      </div>

      {/* El banner solo en pantalla ancha: en el móvil la vista previa va arriba del todo y no debe empujar el formulario. */}
      <div className="hidden lg:block">
        <p className="mb-1.5 mt-4 text-[12px] leading-4 text-muted-foreground">Al abrir la clase</p>
        {/* eslint-disable-next-line @next/next/no-img-element -- respaldo local ya optimizado, sin pasar por next/image */}
        <img src={banner} alt="" className="h-24 w-full rounded-xl object-cover" />
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="text-[12px] leading-4 text-muted-foreground">
          {esNueva
            ? 'Tu logo lo subes al crearla, con «Editar». El banner, ya aquí.'
            : 'Arriba, en el horario. Abajo, al abrir la clase.'}
        </p>
        {onEditarImagenes && (
          <button
            type="button"
            onClick={onEditarImagenes}
            className="text-[12px] font-medium text-foreground underline underline-offset-2 hover:opacity-80"
          >
            {logoUrl || fotoUrl ? 'Cambiar logo o banner' : 'Poner logo y banner'}
          </button>
        )}
      </div>
    </section>
  );
}
