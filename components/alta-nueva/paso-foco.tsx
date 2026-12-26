'use client';

// ─────────────────────────────────────────────────────────────────────────────
// «¿En qué te podemos ayudar?»: la pregunta de píldoras con la que acaba la
// configuración, antes de «Tus primeros pasos» (referencia medida en el admin de
// Shopify, 22-nov-2026: píldoras seleccionables de varias elecciones, «Continuar»
// y «Omitir» arriba a la derecha).
//
// No es decoración: lo que se elige se guarda en `studios.onb_prioridad`, la misma
// columna y las mismas opciones (`OPCIONES_FOCO`) que la pregunta del asistente de
// siempre, y es lo que `ordenarSeccionesHome` lee para subir esa sección en el
// Resumen. Opcional: «Omitir» no guarda nada y pasa a la siguiente pantalla. Si el
// guardado falla, se dice y NO se avanza como si hubiera salido.
// ─────────────────────────────────────────────────────────────────────────────

import { useEffect, useRef } from 'react';
import type { Studio } from '@/lib/types';
import { cn } from '@/lib/utils';
import { OPCIONES_FOCO } from '@/lib/onboarding/asistente-rapido';
import { useAyuda } from './logica-pasos';
import { CabeceraPaso, ErrorGuardado, LineaDePasos, NavPaso } from './piezas';

export function PasoFoco({ studio, onAtras, onListo }: { studio: Studio; onAtras: () => void; onListo: () => void }) {
  const { elegidas, alternar, trabajando: ocupado, error, guardar } = useAyuda({ studio, boton: 'Continuar' });
  const titulo = useRef<HTMLHeadingElement>(null);
  useEffect(() => { titulo.current?.focus(); }, []);

  async function continuar(e: React.FormEvent) {
    e.preventDefault();
    if (await guardar()) onListo();
  }

  return (
    <form noValidate onSubmit={continuar} className="mx-auto w-full max-w-[960px]">
      <LineaDePasos actual={6} />
      <CabeceraPaso
        etiqueta="Una última pregunta · opcional"
        titulo="¿En qué te podemos ayudar?"
        sub="Elige todo lo que quieras. Con esto subimos lo que más te importa en tu Resumen; lo puedes cambiar cuando quieras."
        masTarde={{ onClick: onListo, disabled: ocupado, texto: 'Omitir' }}
        tituloRef={titulo}
      />

      <fieldset className="mt-6 min-w-0">
        <legend className="sr-only">¿En qué te podemos ayudar?</legend>
        <div className="flex flex-wrap gap-2.5" data-testid="opciones-foco">
          {OPCIONES_FOCO.map((o) => {
            const on = elegidas.includes(o);
            return (
              <button
                key={o}
                type="button"
                aria-pressed={on}
                onClick={() => alternar(o)}
                className={cn(
                  'min-h-11 rounded-full px-5 text-[15px] font-medium transition-colors',
                  on ? 'bg-foreground text-background' : 'text-foreground ring-1 ring-inset ring-input hover:bg-muted',
                )}
              >
                {o}
              </button>
            );
          })}
        </div>
      </fieldset>

      <ErrorGuardado mensaje={error} />
      <NavPaso onAtras={onAtras} trabajando={ocupado} textoSiguiente="Continuar" />
    </form>
  );
}
