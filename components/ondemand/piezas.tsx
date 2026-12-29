'use client';

import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';

// Las piezas de las pantallas de Clases online, con la anatomía de las de Shopify: tarjetas, cabecera con las
// acciones arriba a la derecha y formularios en dos columnas.

export const campo = 'mt-1 w-full rounded-lg border border-border bg-card px-3 py-2 text-sm font-normal';
export const botonPrincipal = 'inline-flex items-center gap-2 rounded-lg bg-primary px-3.5 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50';
export const botonSuave = 'inline-flex items-center gap-2 rounded-lg bg-muted px-3.5 py-2 text-sm font-medium disabled:opacity-50';

export function Tarjeta({ titulo, children, sinRelleno }: { titulo?: string; children: ReactNode; sinRelleno?: boolean }) {
  return (
    <section className={`overflow-hidden rounded-xl border border-border bg-card shadow-sm ${sinRelleno ? '' : 'space-y-3 p-4'}`}>
      {titulo && <h2 className={`text-sm font-semibold ${sinRelleno ? 'px-4 pt-4 pb-2' : ''}`}>{titulo}</h2>}
      {children}
    </section>
  );
}

export function Etiqueta({ tono = 'gris', children }: { tono?: 'verde' | 'azul' | 'gris'; children: ReactNode }) {
  const t = { verde: 'bg-success/10 text-success', azul: 'bg-info/10 text-info', gris: 'bg-muted text-muted-foreground' }[tono];
  return <span className={`inline-block whitespace-nowrap rounded-lg px-2 py-0.5 text-xs font-medium ${t}`}>{children}</span>;
}

export function Formulario({ titulo, onVolver, onGuardar, ocupado, error, principal, lateral, onBorrar }: {
  titulo: string; onVolver: () => void; onGuardar: () => void; ocupado: boolean; error: string | null;
  principal: ReactNode; lateral: ReactNode; onBorrar?: () => void;
}) {
  return (
    <form data-pantalla-formulario="" className="space-y-4" onSubmit={(e) => { e.preventDefault(); onGuardar(); }}>
      <div data-cabecera-formulario="" className="flex flex-wrap items-center gap-2 max-md:sticky max-md:top-0 max-md:z-20 max-md:bg-background max-md:py-2">
        <button type="button" aria-label="Volver" onClick={onVolver} className="rounded-lg p-1.5 hover:bg-muted max-md:grid max-md:size-11 max-md:place-items-center"><ArrowLeft className="size-5" aria-hidden /></button>
        <h1 className="min-w-0 flex-1 truncate text-xl font-semibold">{titulo}</h1>
        <button type="button" onClick={onVolver} className={`${botonSuave} max-md:min-h-11`}>Descartar</button>
        <button type="submit" disabled={ocupado} className={`${botonPrincipal} max-md:min-h-11`}>Guardar</button>
      </div>
      {error && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-4">{principal}</div>
        <div className="space-y-4">{lateral}</div>
      </div>
      {onBorrar && <button type="button" onClick={onBorrar} className="text-sm text-destructive">Borrar</button>}
    </form>
  );
}
