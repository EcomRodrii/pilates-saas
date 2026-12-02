'use client';

import { useId } from 'react';
import { ChevronDown, Minus, Plus } from 'lucide-react';
import { Collapsible, CollapsibleTrigger, CollapsiblePanel } from '@/components/ui/collapsible';
import { cn } from '@/lib/utils';

// Las piezas del formulario de un tipo de clase, con la anatomía del «Agregar producto» del admin de Shopify
// (medida en vivo el 2-dic-2026): tarjetas blancas sobre fondo gris, etiqueta encima del campo, campos de 32 px
// con el contorno de sombra de los controles, opciones en negro cuando están elegidas y las secciones largas
// plegadas con sus ajustes dichos en fichas. Los valores salen de `--pn-*` (app/estilos/panel-sistema.css) y cada
// uno lleva su alternativa para el modo oscuro, donde esos tokens no existen.

/** El contorno de un control: la sombra del sistema, o el borde de siempre fuera del marco nuevo. */
const CONTORNO = 'shadow-[var(--pn-sombra-control,0_0_0_1px_var(--input))]';
const CONTORNO_HOVER = 'hover:shadow-[var(--pn-sombra-control-hover,0_0_0_1px_var(--input))]';

export const campoCls = cn(
  'block h-8 w-full rounded-[10px] border-0 bg-card px-3 text-[13px] leading-5 text-foreground outline-0 transition-shadow',
  CONTORNO, CONTORNO_HOVER,
  'placeholder:text-muted-foreground disabled:opacity-60',
  'focus-visible:shadow-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--pn-foco,var(--ring))]',
  '[@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:text-base',
);

export const areaCls = cn(campoCls, 'h-auto min-h-[84px] resize-none py-2');

/** El botón principal: negro, como el de Shopify. */
export const botonPrincipal = 'inline-flex h-8 items-center justify-center gap-1.5 rounded-[10px] bg-primary px-4 text-[13px] font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--pn-foco,var(--ring))] [@media(pointer:coarse)]:h-11';
export const botonSecundario = cn(
  'inline-flex h-8 items-center justify-center gap-1.5 rounded-[10px] border-0 bg-card px-4 text-[13px] font-medium text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--pn-foco,var(--ring))] [@media(pointer:coarse)]:h-11',
  CONTORNO,
);

const ayudaCls = 'text-[12px] leading-4 text-muted-foreground';

/** Una tarjeta del formulario. */
export function Tarjeta({ titulo, descripcion, derecha, className, children }: {
  titulo?: string;
  descripcion?: string;
  derecha?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section data-slot="card" className={cn('rounded-2xl bg-card p-4 sm:p-5', className)}>
      {(titulo || derecha) && (
        <header className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            {titulo && <h3 className="text-[13px] font-semibold leading-5 text-foreground">{titulo}</h3>}
            {descripcion && <p className={cn(ayudaCls, 'mt-0.5')}>{descripcion}</p>}
          </div>
          {derecha}
        </header>
      )}
      <div className="space-y-4">{children}</div>
    </section>
  );
}

/** Etiqueta encima, ayuda debajo de ella y el control; el error, al pie. */
export function Campo({ label, ayuda, hint, error, children }: {
  label: string;
  ayuda?: React.ReactNode;
  hint?: React.ReactNode;
  error?: string | null;
  children: React.ReactNode;
}) {
  const id = useId();
  return (
    <div>
      <p className="mb-1 flex items-center gap-1.5 text-[13px] font-[450] leading-5 text-foreground">
        {label}
        {hint}
      </p>
      {ayuda && <p className={cn(ayudaCls, 'mb-1.5')} id={`${id}-ayuda`}>{ayuda}</p>}
      {children}
      {error && (
        <p role="alert" className="mt-1.5 text-[12px] font-medium leading-4 text-destructive">{error}</p>
      )}
    </div>
  );
}

/** Opciones excluyentes (duración, nivel, sí/no): la elegida va en negro. */
export function Fichas<T extends string | number>({ opciones, value, onChange, etiquetaGrupo, repartidas = false }: {
  opciones: { valor: T; label: string }[];
  value: T | null;
  onChange: (v: T) => void;
  etiquetaGrupo: string;
  /** En una rejilla que reparte el ancho (el nivel), en vez de ajustarse al texto. */
  repartidas?: boolean;
}) {
  return (
    <div
      role="group"
      aria-label={etiquetaGrupo}
      className={cn(repartidas ? 'grid grid-cols-2 gap-1.5 sm:grid-cols-4' : 'flex flex-wrap gap-1.5')}
    >
      {opciones.map(o => {
        const activa = value === o.valor;
        return (
          <button
            key={String(o.valor)}
            type="button"
            aria-pressed={activa}
            onClick={() => onChange(o.valor)}
            className={cn(
              'h-8 rounded-[10px] px-3 text-[13px] font-medium transition-colors [@media(pointer:coarse)]:h-11',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--pn-foco,var(--ring))]',
              repartidas && 'justify-center',
              activa
                ? 'bg-primary text-primary-foreground'
                : cn('bg-card text-foreground hover:bg-muted', CONTORNO),
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Un número con sus botones de menos y más. Vacío es un valor: lo dice quien llama con `vacio`. */
export function Paso({ value, onChange, min = 1, max = 300, inicio, etiqueta, vacio }: {
  value: string;
  onChange: (v: string) => void;
  min?: number;
  max?: number;
  /** A qué número salta el «+» cuando el campo está vacío. */
  inicio: number;
  etiqueta: string;
  /** Lo que significa dejarlo vacío («Las de la sala»): sale como una ficha que lo vuelve a dejar así. */
  vacio?: string;
}) {
  const n = parseInt(value, 10);
  const hay = Number.isFinite(n);
  const poner = (v: number) => onChange(String(Math.min(max, Math.max(min, v))));
  const boton = 'flex h-full w-8 items-center justify-center text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40 [@media(pointer:coarse)]:w-11';
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className={cn('flex h-8 items-center rounded-[10px] bg-card [@media(pointer:coarse)]:h-11', CONTORNO)}>
        <button type="button" aria-label="Una menos" disabled={!hay || n <= min} onClick={() => poner(n - 1)} className={boton}>
          <Minus size={14} aria-hidden="true" />
        </button>
        <input
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          value={value}
          placeholder="—"
          onChange={e => onChange(e.target.value)}
          aria-label={etiqueta}
          className="h-full w-14 bg-transparent text-center text-[13px] text-foreground outline-0 [appearance:textfield] focus-visible:outline-2 focus-visible:outline-[var(--pn-foco,var(--ring))] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none [@media(pointer:coarse)]:text-base"
        />
        <button type="button" aria-label="Una más" disabled={hay && n >= max} onClick={() => poner(hay ? n + 1 : inicio)} className={boton}>
          <Plus size={14} aria-hidden="true" />
        </button>
      </div>
      {vacio && (
        <button
          type="button"
          aria-pressed={!hay}
          onClick={() => onChange('')}
          className={cn(
            'h-8 rounded-[10px] px-3 text-[13px] font-medium transition-colors [@media(pointer:coarse)]:h-11',
            !hay ? 'bg-primary text-primary-foreground' : cn('bg-card text-foreground hover:bg-muted', CONTORNO),
          )}
        >
          {vacio}
        </button>
      )}
    </div>
  );
}

/** Una regla que por defecto pone el estudio: se lee su valor real y «Personalizar» la abre ya rellena. */
export function CampoHeredado({ label, ayuda, hint, heredado, onHeredar, onPersonalizar, resumenEstudio, error, children }: {
  label: string;
  ayuda?: React.ReactNode;
  hint?: React.ReactNode;
  heredado: boolean;
  onHeredar: () => void;
  onPersonalizar: () => void;
  resumenEstudio: string;
  error?: string | null;
  children: React.ReactNode;
}) {
  return (
    <Campo label={label} ayuda={ayuda} hint={hint} error={heredado ? null : error}>
      {heredado ? (
        <div className="flex items-center justify-between gap-3 rounded-[10px] bg-[var(--pn-superficie-2,var(--muted))] px-3 py-2">
          <p className="min-w-0 text-[13px] leading-5 text-muted-foreground">
            <span className="font-medium text-foreground">Ajuste del estudio:</span> {resumenEstudio}
          </p>
          {/* El nombre accesible lleva el campo: con ocho reglas heredadas, ocho «Personalizar» iguales no se distinguen. */}
          <button
            type="button"
            onClick={onPersonalizar}
            aria-label={`Personalizar: ${label}`}
            className="shrink-0 rounded-lg px-2 py-1 text-[13px] font-medium text-foreground underline underline-offset-2 transition-colors hover:bg-muted"
          >
            Personalizar
          </button>
        </div>
      ) : (
        <div className="space-y-1.5">
          {children}
          <button
            type="button"
            onClick={onHeredar}
            aria-label={`Volver al ajuste del estudio: ${label}`}
            className="block text-[12px] text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline"
          >
            Volver al ajuste del estudio
          </button>
        </div>
      )}
    </Campo>
  );
}

/** Una regla que se lee pero no se cambia (las tres que acaban en dinero, para quien no es la propietaria). */
export function CampoSoloLectura({ label, valor }: { label: string; valor: string }) {
  return (
    <Campo label={label}>
      <div className="rounded-[10px] bg-[var(--pn-superficie-2,var(--muted))] px-3 py-2">
        <p className="text-[13px] leading-5 text-foreground">{valor}</p>
        <p className={cn(ayudaCls, 'mt-0.5')}>Lo decide la propietaria.</p>
      </div>
    </Campo>
  );
}

/** Un ajuste dicho en una ficha. `propio`: lo ha cambiado esta clase y ya no es el del estudio. */
export interface FichaResumen { texto: string; propio?: boolean }

export function FichasResumen({ fichas }: { fichas: readonly FichaResumen[] }) {
  return (
    <span className="mt-2 flex flex-wrap gap-1.5">
      {fichas.map(f => (
        <span
          key={f.texto}
          className={cn(
            'inline-flex h-6 items-center rounded-lg px-2 text-[12px] leading-4',
            f.propio
              ? 'bg-[var(--pn-info-fondo,var(--muted))] font-medium text-[var(--pn-info-texto,var(--foreground))]'
              : 'bg-[var(--pn-superficie-3,var(--muted))] text-foreground',
          )}
        >
          {f.texto}
        </span>
      ))}
    </span>
  );
}

/**
 * Una sección larga, plegada en su tarjeta: el título y, debajo, sus ajustes dichos en fichas (azules los que esta
 * clase cambia). Plegar comprime, no esconde. El botón empieza por el título: así se encuentra por su nombre.
 */
export function SeccionPlegable({ titulo, fichas, ayuda, defaultOpen = false, children }: {
  titulo: string;
  fichas?: readonly FichaResumen[];
  ayuda?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Collapsible defaultOpen={defaultOpen} data-slot="card" className="rounded-2xl bg-card">
      <CollapsibleTrigger className="flex w-full items-start gap-3 rounded-2xl p-4 text-left text-foreground hover:text-foreground sm:p-5 [&>svg]:mt-1 [&>svg]:ml-auto [&>svg]:shrink-0 [&>svg]:text-muted-foreground">
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-semibold leading-5 text-foreground">{titulo}</span>
          {fichas && fichas.length > 0 && <FichasResumen fichas={fichas} />}
        </span>
        <ChevronDown aria-hidden="true" />
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <div className="space-y-4 border-t border-border px-4 pb-5 pt-4 sm:px-5">
          {ayuda && <p className={ayudaCls}>{ayuda}</p>}
          {children}
        </div>
      </CollapsiblePanel>
    </Collapsible>
  );
}

/** Colores de la paleta + selector libre + hexadecimal. `usos` dice cuántas veces ya se usa cada color (punto discreto). */
export function SelectorColor({ value, onChange, paleta, usos, etiqueta }: {
  value: string;
  onChange: (c: string) => void;
  paleta: readonly string[];
  usos?: (c: string) => number;
  etiqueta: string;
}) {
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        {paleta.map(c => {
          const elegido = value.toLowerCase() === c.toLowerCase();
          const n = usos?.(c) ?? 0;
          return (
            <button
              key={c}
              type="button"
              aria-label={`Color ${c}`}
              aria-pressed={elegido}
              title={n > 0 ? 'Ya lo usa otra' : undefined}
              onClick={() => onChange(c)}
              className={cn(
                'relative flex h-7 w-7 items-center justify-center rounded-full transition-transform hover:scale-110 [@media(pointer:coarse)]:h-9 [@media(pointer:coarse)]:w-9',
                elegido ? 'shadow-[0_0_0_2px_var(--card),0_0_0_4px_var(--pn-boton,#101010)]' : 'shadow-[0_0_0_1px_#00000024]',
              )}
              style={{ backgroundColor: c }}
            >
              {elegido && <span className="h-2 w-2 rounded-full bg-[#101010]" aria-hidden="true" />}
              {!elegido && n > 0 && <span className="h-1.5 w-1.5 rounded-full bg-black/35" aria-hidden="true" />}
            </button>
          );
        })}
      </div>
      <div className="mt-2 flex items-center gap-2">
        <input
          type="color"
          value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#c9ced6'}
          onChange={e => onChange(e.target.value)}
          className="h-8 w-8 shrink-0 cursor-pointer rounded-[10px] border-0 bg-card p-0.5 shadow-[var(--pn-sombra-control,0_0_0_1px_var(--input))] [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"
          aria-label={`${etiqueta} (selector)`}
        />
        <input
          className={cn(campoCls, 'w-28 font-mono')}
          value={value}
          onChange={e => onChange(e.target.value)}
          maxLength={7}
          aria-label={`${etiqueta} en hexadecimal`}
        />
      </div>
    </div>
  );
}
