'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { ArrowLeft, UsersRound } from 'lucide-react';
import { cn } from '@/lib/utils';
import { MenuConfiguracionFuera } from '@/components/configuracion/shell/menu-configuracion-fuera';
import { ETIQUETA_ESTADO_USUARIO, type EstadoUsuario } from '@/lib/usuarios/reglas';

// Las piezas de «Usuarios y permisos», con la estructura de «Configuración › Usuarios» de Shopify:
// columna central, encabezado FUERA de la tarjeta, acciones arriba a la derecha. Los valores salen
// de los tokens `--pn-*` (app/estilos/panel-sistema.css); fuera del marco nuevo caen en los del tema.

export const TARJETA = 'overflow-hidden rounded-[var(--pn-radio-tarjeta,1rem)] bg-card shadow-[var(--pn-sombra-tarjeta,0_0_0_1px_var(--border))]';
const BOTON = 'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-[var(--pn-radio-pildora,9999px)] px-3.5 text-[length:var(--pn-letra,0.8125rem)] font-medium transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40 md:pointer-fine:min-h-8';
export const BOTON_PRINCIPAL = cn(BOTON, 'bg-primary text-primary-foreground hover:bg-primary/90');
export const BOTON_SUAVE = cn(BOTON, 'bg-[var(--pn-superficie-3,var(--muted))] text-foreground hover:bg-muted');
export const BOTON_PELIGRO = cn(BOTON, 'bg-destructive/10 text-destructive hover:bg-destructive/20');
export const CAMPO = 'h-10 w-full rounded-[var(--pn-radio-control,0.75rem)] border border-input bg-card px-3 text-base text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:h-9 md:text-[length:var(--pn-letra,0.8125rem)]';
export const ENCABEZADO_TABLA = 'bg-[var(--pn-superficie-2,var(--muted))] text-left text-[length:var(--pn-letra-s,0.75rem)] font-medium text-muted-foreground';

const COLOR_ESTADO: Record<EstadoUsuario, string> = {
  ACTIVO: 'bg-success/15 text-success',
  PENDIENTE: 'bg-info/15 text-info',
  SIN_ACCESO: 'bg-warning/15 text-warning',
  DE_BAJA: 'bg-muted text-muted-foreground',
};

export function EtiquetaEstado({ estado }: { estado: EstadoUsuario }) {
  return (
    <span className={cn('inline-block rounded-full px-2 py-0.5 text-[length:var(--pn-letra-s,0.75rem)] font-medium', COLOR_ESTADO[estado])}>
      {ETIQUETA_ESTADO_USUARIO[estado]}
    </span>
  );
}

export interface Miga { nombre: string; href: string }

/** La página: menú de Configuración, ‹ + miga, acciones arriba a la derecha y columna central. */
export function PaginaUsuarios({ titulo, etiqueta, migas, acciones, children }: {
  titulo: string; etiqueta?: ReactNode; migas?: Miga[]; acciones?: ReactNode; children: ReactNode;
}) {
  const atras = migas?.[migas.length - 1];
  return (
    <div className="mx-auto w-full max-w-[40rem] space-y-5 pb-16">
      <MenuConfiguracionFuera />
      <div className="flex min-h-10 flex-wrap items-center justify-between gap-2">
        {atras ? (
          <nav aria-label="Miga" className="flex min-w-0 items-center gap-2 text-[length:var(--pn-letra,0.8125rem)] text-muted-foreground">
            <Link href={atras.href} aria-label={`Volver a ${atras.nombre}`} className={cn(BOTON_SUAVE, 'size-10 px-0 md:pointer-fine:size-8')}>
              <ArrowLeft size={16} aria-hidden />
            </Link>
            <UsersRound size={14} className="shrink-0" aria-hidden />
            {migas!.map((m, i) => (
              <span key={m.href} className="flex min-w-0 items-center gap-2">
                {i > 0 && <span aria-hidden>/</span>}
                <Link href={m.href} className="truncate hover:underline">{m.nombre}</Link>
              </span>
            ))}
          </nav>
        ) : <span />}
        {acciones && <div className="flex flex-wrap items-center gap-2">{acciones}</div>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-[length:var(--pn-letra-xl,1.25rem)] font-semibold leading-tight text-foreground">{titulo}</h1>
        {etiqueta}
      </div>
      {children}
    </div>
  );
}

/** Encabezado fuera de la tarjeta (+ frase gris) y la tarjeta blanca debajo. */
export function Bloque({ titulo, frase, accion, children }: { titulo?: string; frase?: string; accion?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-2">
      {titulo && (
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-[length:var(--pn-letra-m,0.875rem)] font-semibold text-foreground">{titulo}</h2>
            {frase && <p className="text-[length:var(--pn-letra,0.8125rem)] text-muted-foreground">{frase}</p>}
          </div>
          {accion}
        </div>
      )}
      {children}
    </section>
  );
}

export function Cargando() {
  return <p role="status" className="p-6 text-sm text-muted-foreground"><MenuConfiguracionFuera />Cargando…</p>;
}

export function Fallo({ mensaje, reintentar }: { mensaje: string; reintentar: () => void }) {
  return (
    <div className={cn(TARJETA, 'space-y-3 p-6 text-center')}>
      <p role="alert" className="text-sm text-foreground">{mensaje}</p>
      <button type="button" onClick={reintentar} className={BOTON_SUAVE}>Reintentar</button>
    </div>
  );
}
