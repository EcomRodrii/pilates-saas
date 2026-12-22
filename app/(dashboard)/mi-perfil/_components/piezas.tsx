'use client';

// Las piezas de «Cuenta y seguridad»: encabezado fuera de la tarjeta, tarjeta, filas,
// píldoras. Medidas y colores del panel (`--pn-*`, app/estilos/panel-sistema.css).

import { cn } from '@/lib/utils';

export function Bloque({ titulo, frase, children, pie }: { titulo?: string; frase?: string; children: React.ReactNode; pie?: string }) {
  return (
    <section className="space-y-2">
      {titulo && (
        <div>
          <h2 className="text-[14px] font-semibold text-foreground">{titulo}</h2>
          {frase && <p className="text-[13px] text-muted-foreground">{frase}</p>}
        </div>
      )}
      <Tarjeta>{children}</Tarjeta>
      {pie && <p className="text-[13px] text-muted-foreground">{pie}</p>}
    </section>
  );
}

export function Tarjeta({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div data-slot="card" className={cn('rounded-2xl border border-border bg-card px-4', className)}>{children}</div>;
}

export function Fila({ icono, titulo, detalle, insignia, children }: {
  icono?: React.ReactNode; titulo: React.ReactNode; detalle?: React.ReactNode; insignia?: React.ReactNode; children?: React.ReactNode;
}) {
  return (
    <div className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5">
      {icono && <span className="flex size-5 shrink-0 items-center justify-center text-muted-foreground" aria-hidden>{icono}</span>}
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-foreground">{titulo}{insignia}</p>
        {detalle && <p className="text-[12px] text-muted-foreground [overflow-wrap:anywhere]">{detalle}</p>}
      </div>
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </div>
  );
}

const TONOS = { exito: 'bg-success/10 text-success', info: 'bg-info/10 text-info', neutro: 'bg-muted text-muted-foreground' } as const;

export function Insignia({ tono = 'neutro', children }: { tono?: keyof typeof TONOS; children: React.ReactNode }) {
  return <span className={cn('inline-flex items-center gap-1 rounded-full px-2 text-[12px] font-medium leading-5', TONOS[tono])}>{children}</span>;
}

/** Botón secundario: la píldora clara. */
export const pildora =
  'inline-flex min-h-8 items-center justify-center gap-1.5 rounded-full bg-[var(--pn-superficie-3,var(--muted))] px-3.5 text-[13px] font-medium text-foreground transition-colors hover:bg-[var(--pn-borde-fuerte,var(--border))] focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60 [@media(pointer:coarse)]:min-h-11';

export function Mensaje({ msg }: { msg: { texto: string; error: boolean } | null }) {
  if (!msg) return null;
  return <p role={msg.error ? 'alert' : 'status'} className={cn('text-[12px]', msg.error ? 'text-destructive' : 'text-success')}>{msg.texto}</p>;
}

export const fechaHora = (iso: string) =>
  new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }).format(new Date(iso));

export const fechaLarga = (iso: string) =>
  new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Madrid' }).format(new Date(iso));
