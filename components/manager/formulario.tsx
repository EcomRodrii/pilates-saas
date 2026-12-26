'use client';

// Los formularios de Tentare Manager en una hoja: tarjetas blancas sobre gris, una fila por dato (qué es a la izquierda, lo
// puesto a la derecha) y el botón ARRIBA, junto a la ✕, donde no lo tapa el teclado. El botón está siempre encendido: al
// pulsarlo sin acabar, dice qué falta y lo marca, en vez de quedarse gris sin explicarlo.

import { useEffect, useId, useLayoutEffect, useRef, type ComponentProps, type MouseEvent, type ReactNode } from 'react';
import { ChevronsUpDown, type LucideIcon } from 'lucide-react';
import { Interruptor } from '@/components/ui/interruptor';
import { AccionDeHoja } from './hojas';

/** «Falta la hora.», «Faltan los apellidos.», «Faltan la clase, la sala y la hora.» */
export const textoFalta = (que: readonly string[]): string =>
  `${que.length > 1 || /^l[oa]s /.test(que[0]) ? 'Faltan' : 'Falta'} ${new Intl.ListFormat('es').format(que)}.`;

export function FormularioDeHoja({ boton, que, abajo, guardando, error, alEnviar, children }: {
  boton: string;
  /** Para quien no ve el título de la hoja: «Crear», y además «clase». */
  que?: string;
  /** El botón al final, a todo lo ancho: cuando lo que hace pide leer antes lo de arriba. */
  abajo?: boolean;
  guardando: boolean;
  /** Lo que falta o por qué no se ha guardado: arriba, a la vista. */
  error: string | null;
  alEnviar: () => void;
  children: ReactNode;
}) {
  const id = useId();
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (error) ref.current?.scrollTo({ top: 0, behavior: 'smooth' }); }, [error]);
  const suyo = { type: 'submit', disabled: guardando, 'aria-busy': guardando || undefined } as const;
  return (
    <form ref={ref} id={id} noValidate className="gm-formulario-hoja" onSubmit={(e) => { e.preventDefault(); if (!guardando) alEnviar(); }}>
      {!abajo && <AccionDeHoja><button {...suyo} form={id} className="gm-pildora">{boton}{que && <span className="sr-only"> {que}</span>}</button></AccionDeHoja>}
      {error && <p className="gm-formulario-error" role="alert">{error}</p>}
      {children}
      {abajo && <div className="gm-formulario-pie"><button {...suyo} className="gm-boton">{boton}</button></div>}
    </form>
  );
}

/** Filas que van juntas. */
export function Grupo({ children }: { children: ReactNode }) {
  return <div className="gm-grupo">{children}</div>;
}

/** Con ratón, un campo de fecha u hora solo se abre por su icono, que aquí no se ve. Con el dedo se abre solo. */
function abrirSelector(e: MouseEvent<HTMLInputElement>) {
  if (window.matchMedia('(pointer: coarse)').matches) return;
  try { e.currentTarget.showPicker(); } catch { /* sin selector propio: se escribe */ }
}

/**
 * Algo que se elige: la fila entera abre la rueda, el calendario o el menú del propio teléfono. El control de verdad está
 * encima, transparente, y lo que se lee es `valor`.
 */
export function FilaElegir({ Icono, nombre, valor, vacio = 'Elegir', falta, control }: {
  Icono: LucideIcon; nombre: string; valor: string | null; vacio?: string; falta?: boolean;
  control: ({ tipo: 'lista'; opciones: ReadonlyArray<{ id: string; nombre: string }>; ninguna: string } | { tipo: 'date' | 'time'; min?: string })
    & { value: string; disabled?: boolean; alCambiar: (valor: string) => void };
}) {
  const comun = {
    className: 'gm-renglon-control', 'aria-label': nombre, 'aria-invalid': falta || undefined, value: control.value, disabled: control.disabled,
    onChange: (e: { target: { value: string } }) => control.alCambiar(e.target.value),
  };
  return (
    <div className="gm-renglon" data-falta={falta || undefined}>
      <Icono aria-hidden size={20} />
      <span className="gm-renglon-nombre" aria-hidden>{nombre}</span>
      <span className="gm-renglon-valor" data-vacio={!valor || undefined} aria-hidden>{valor ?? vacio}</span>
      <ChevronsUpDown aria-hidden size={16} />
      {control.tipo === 'lista' ? (
        <select {...comun}>
          <option value="">{control.ninguna}</option>
          {control.opciones.map((o) => <option key={o.id} value={o.id}>{o.nombre}</option>)}
        </select>
      ) : <input {...comun} type={control.tipo} min={control.min} onClick={abrirSelector} />}
    </div>
  );
}

/** Al abrir la hoja, el foco va a este campo y el teclado sale ya (`showModal` mira el atributo, que React no escribe). */
function useFocoAlAbrir(primero: boolean) {
  const campo = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => { campo.current?.toggleAttribute('autofocus', primero); }, [primero]);
  return campo;
}

/** Algo que se escribe. Se toca la fila entera. */
export function FilaTexto({ nombre, falta, primero = false, alCambiar, ...campo }: {
  nombre: string; falta?: boolean; primero?: boolean; alCambiar: (valor: string) => void;
} & Omit<ComponentProps<'input'>, 'onChange' | 'ref'>) {
  const ref = useFocoAlAbrir(primero);
  return (
    <label className="gm-renglon" data-falta={falta || undefined}>
      <span className="gm-renglon-nombre" data-columna="">{nombre}</span>
      <input {...campo} ref={ref} aria-invalid={falta || undefined} onChange={(e) => alCambiar(e.target.value)} />
    </label>
  );
}

/** Un sí o un no. */
export function FilaInterruptor({ nombre, puesto, falta, alCambiar }: { nombre: string; puesto: boolean; falta?: boolean; alCambiar: (puesto: boolean) => void }) {
  return (
    <div className="gm-renglon" data-falta={falta || undefined}>
      <span className="gm-renglon-nombre" data-entero="">{nombre}</span>
      <Interruptor on={puesto} ariaLabel={nombre} onChange={alCambiar} />
    </div>
  );
}

const CIFRAS = [0, 1, 2, 3] as const;
/** Cuatro casillas para un PIN. Se escribe en un solo campo, que va encima y no se ve. */
export function CasillasPin({ nombre, valor, oculto, primero = false, alCambiar }: {
  nombre: string; valor: string;
  /** Puntos en vez de cifras: al pedirlo, con gente delante. */
  oculto?: boolean;
  primero?: boolean;
  alCambiar: (texto: string) => void;
}) {
  const campo = useFocoAlAbrir(primero);
  return (
    <div className="gm-casillas">
      {CIFRAS.map((i) => (
        <span key={i} aria-hidden data-puesta={i < valor.length || undefined} data-toca={i === Math.min(valor.length, 3) || undefined}>
          {i < valor.length ? (oculto ? '•' : valor[i]) : ''}
        </span>
      ))}
      <input ref={campo} aria-label={nombre} inputMode="numeric" autoComplete="off" value={valor} onChange={(e) => alCambiar(e.target.value)} />
    </div>
  );
}
