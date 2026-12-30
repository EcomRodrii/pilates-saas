'use client';

import { X } from 'lucide-react';
import { DashboardDrawer } from '@/components/ui/dashboard-drawer';
import { usePanelMovil } from '@/lib/panel/panel-movil';
import { cn } from '@/lib/utils';
const ayudaCls = 'text-[12px] leading-4 text-muted-foreground';

// El marco de los formularios de crear/editar al estilo Shopify: hoja flotante con esquinas redondeadas, cabecera y pie
// fijos, tarjetas sobre gris y, si hay, una vista previa a la derecha (arriba en el móvil). Lo usan el tipo de clase, la
// sala, el equipo y la clienta; cada uno pone sus tarjetas y sus botones.

export function MarcoFormulario({ open, onClose, etiqueta, miga, titulo, descripcion, aside, ancho = 'medio', errorGuardar, atajo, onAtajo, pie, children }: {
  open: boolean;
  onClose: () => void;
  /** Nombre accesible del diálogo. */
  etiqueta: string;
  miga: string;
  titulo: string;
  descripcion?: string;
  /** Vista previa o resumen: a la derecha en pantalla ancha, arriba en el móvil. */
  aside?: React.ReactNode;
  ancho?: 'medio' | 'amplio';
  errorGuardar?: string | null;
  /** Texto tras «⌘ + Intro para …». */
  atajo?: string;
  /** ⌘/Ctrl + Intro. */
  onAtajo?: () => void;
  pie: React.ReactNode;
  children: React.ReactNode;
}) {
  const movil = usePanelMovil();
  return (
    <DashboardDrawer
      open={open}
      onClose={onClose}
      label={etiqueta}
      portal
      flotante={!movil}
      desdeAbajo={movil}
      backdropClassName={movil ? 'mv mv-velo' : undefined}
      sheetClassName={movil ? 'mv-hoja mv-hoja-grande' : cn(
        'relative flex h-full w-full flex-col overflow-hidden bg-[var(--pn-superficie-3,var(--background))] shadow-[-20px_0_60px_-20px_rgba(0,0,0,0.3)]',
        'sm:m-3 sm:h-[calc(100%-1.5rem)] sm:rounded-[var(--pn-radio-dialogo,1.5rem)]',
        ancho === 'amplio' ? 'sm:w-[min(1040px,calc(100vw-1.5rem))]' : 'sm:w-[min(760px,calc(100vw-1.5rem))]',
      )}
    >
      <div
        className={cn('flex min-h-0 flex-1 flex-col', movil && 'mv-adapta mv-formulario')}
        onKeyDown={e => { if (onAtajo && (e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); onAtajo(); } }}
      >
        <div className="flex items-start gap-3 bg-card px-5 pb-3 pt-[max(1rem,env(safe-area-inset-top))] shadow-[0_1px_0_0_var(--border)] sm:px-7 sm:pt-4">
          <div className="min-w-0 flex-1">
            {!movil && <p className={ayudaCls}>{miga}</p>}
            <h2 className="text-[20px] font-semibold leading-7 tracking-[-0.02em] text-foreground">{titulo}</h2>
            {descripcion && <p className="mt-0.5 text-[13px] leading-5 text-muted-foreground">{descripcion}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="-mr-2 grid size-11 shrink-0 place-items-center rounded-[10px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X size={16} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-7 sm:py-5">
          <div className={cn('mx-auto flex w-full flex-col gap-4', aside ? 'max-w-[980px] lg:flex-row lg:items-start' : 'max-w-[680px]')}>
            {aside && (
              <aside className={cn(movil ? 'order-last' : 'order-first', 'lg:sticky lg:top-0 lg:order-last lg:w-[320px] lg:shrink-0')}>{aside}</aside>
            )}
            <div className="form-escalon min-w-0 flex-1 space-y-4">{children}</div>
          </div>
        </div>

        <div className="bg-card px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-1px_0_0_var(--border)] sm:px-7">
          {errorGuardar && (
            <p role="alert" className="mb-2.5 text-[13px] text-destructive">
              No se ha guardado. {errorGuardar}
            </p>
          )}
          <div className={cn('mx-auto grid grid-cols-2 items-center gap-2 sm:flex sm:justify-end', aside ? 'max-w-[980px]' : 'max-w-[680px]')}>
            {atajo && (
              <p className="mr-auto hidden text-[12px] leading-4 text-muted-foreground lg:block">
                <kbd className="rounded bg-muted px-1 font-sans">⌘</kbd> + <kbd className="rounded bg-muted px-1 font-sans">Intro</kbd> para {atajo}
              </p>
            )}
            {pie}
          </div>
        </div>
      </div>
    </DashboardDrawer>
  );
}
