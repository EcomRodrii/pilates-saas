'use client';

// Primer paso de «Crear clase», con el método de Momence (20-dic-2026): cómo se
// repite (una sola vez o cada semana) y desde dónde se empieza: un tipo de clase
// que ya existe —la «plantilla» de Momence, con buscador— o desde cero.
//
// Lo que NO se copia de Momence: su elección entre seis clases de producto
// (taller, curso, retiro, semestre…) que en Tentare no existen como tales, y la
// plantilla obligatoria para lo recurrente. Aquí cualquier tipo sirve para las
// dos cosas, y «desde cero» también.

import { useId, useState } from 'react';
import { CalendarDays, ChevronRight, Plus, Repeat, Search } from 'lucide-react';
import { detalleDeTipo, filtrarTipos } from '@/lib/calendario/nueva-clase';
import { cn } from '@/lib/utils';
import type { TipoClase } from '@/lib/types';

/** A partir de cuántos tipos se ofrece el buscador. */
const TIPOS_SIN_BUSCADOR = 5;

export type ModoNuevaClase = 'una' | 'semanal';

export function EmpezarNuevaClase({
  tipos, modo, onModo, puedeRepetir, puedeCrearDesdeCero, onElegirTipo, onDesdeCero,
}: {
  /** Solo los que se pueden programar (sin archivados). */
  tipos: TipoClase[];
  modo: ModoNuevaClase;
  onModo: (modo: ModoNuevaClase) => void;
  puedeRepetir: boolean;
  puedeCrearDesdeCero: boolean;
  onElegirTipo: (id: string) => void;
  onDesdeCero: () => void;
}) {
  const uid = useId();
  const [busqueda, setBusqueda] = useState('');
  const visibles = filtrarTipos(tipos, busqueda);

  return (
    <div className="space-y-3">
      {puedeRepetir && (
        <section aria-labelledby={`${uid}-modo`} className="space-y-3 rounded-2xl border border-border bg-card p-4">
          <h3 id={`${uid}-modo`} className="text-[14px] font-semibold leading-5 text-foreground">¿Se repite?</h3>
          <div role="radiogroup" aria-labelledby={`${uid}-modo`} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <OpcionModo
              testId="crear-clase-suelta"
              activa={modo === 'una'}
              onClick={() => onModo('una')}
              icono={<CalendarDays size={16} aria-hidden />}
              titulo="Una sola vez"
              texto="Un día concreto: una clase suelta, un taller, una extra."
            />
            <OpcionModo
              testId="crear-clase-fija"
              activa={modo === 'semanal'}
              onClick={() => onModo('semanal')}
              icono={<Repeat size={16} aria-hidden />}
              titulo="Cada semana"
              texto="Misma hora cada semana. Tus clientes pueden tenerla como clase fija."
            />
          </div>
        </section>
      )}

      <section aria-labelledby={`${uid}-desde`} className="space-y-3 rounded-2xl border border-border bg-card p-4">
        <div className="space-y-0.5">
          <h3 id={`${uid}-desde`} className="text-[14px] font-semibold leading-5 text-foreground">Empieza con un tipo de clase</h3>
          <p className="text-xs leading-relaxed text-muted-foreground text-pretty">
            Trae la duración, las plazas y las reglas de reserva. Luego cambias lo que quieras solo para esta clase.
          </p>
        </div>

        {tipos.length > TIPOS_SIN_BUSCADOR && (
          <label className="relative block">
            <span className="sr-only">Buscar tipos de clase</span>
            <Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={busqueda}
              onChange={e => setBusqueda(e.target.value)}
              placeholder="Buscar tipos de clase…"
              className="h-9 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
            />
          </label>
        )}

        {tipos.length === 0 ? (
          <p className="text-sm text-muted-foreground text-pretty">
            {puedeCrearDesdeCero ? 'Aún no tienes ningún tipo de clase: crea el primero desde cero.' : 'Aún no hay tipos de clase. Pide a la propietaria que cree uno.'}
          </p>
        ) : visibles.length === 0 ? (
          <p className="text-sm text-muted-foreground">Ningún tipo de clase se llama así.</p>
        ) : (
          <ul className="-mx-1 divide-y divide-border">
            {visibles.map(t => (
              <li key={t.id}>
                <button
                  type="button"
                  data-testid="empezar-con-tipo"
                  onClick={() => onElegirTipo(t.id)}
                  className="flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <span aria-hidden className="size-3 shrink-0 rounded-full" style={{ backgroundColor: t.color }} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-foreground">{t.nombre}</span>
                    <span className="block truncate text-xs text-muted-foreground">{detalleDeTipo(t)}</span>
                  </span>
                  <ChevronRight size={16} aria-hidden className="shrink-0 text-muted-foreground" />
                </button>
              </li>
            ))}
          </ul>
        )}

        {puedeCrearDesdeCero && (
          <button
            type="button"
            data-testid="crear-desde-cero"
            onClick={onDesdeCero}
            className="flex w-full items-center gap-3 rounded-xl border border-dashed border-border px-3 py-3 text-left transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
          >
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground"><Plus size={16} aria-hidden /></span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-foreground">Crear desde cero</span>
              <span className="block text-xs text-muted-foreground text-pretty">Le pones nombre y duración aquí mismo y se guarda como tipo de clase.</span>
            </span>
          </button>
        )}
      </section>
    </div>
  );
}

function OpcionModo({ activa, onClick, icono, titulo, texto, testId }: {
  activa: boolean; onClick: () => void; icono: React.ReactNode; titulo: string; texto: string; testId: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={activa}
      data-testid={testId}
      onClick={onClick}
      className={cn(
        'flex items-start gap-2.5 rounded-xl border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-ring',
        activa ? 'border-foreground bg-muted/60 ring-1 ring-foreground' : 'border-border bg-card hover:bg-muted',
      )}
    >
      <span className="mt-0.5 text-foreground">{icono}</span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-foreground">{titulo}</span>
        <span className="block text-xs text-muted-foreground text-pretty">{texto}</span>
      </span>
    </button>
  );
}
