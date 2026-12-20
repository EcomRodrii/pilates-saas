'use client';

// Las piezas de formulario que comparten «Nueva clase», «Editar clase» y
// «Nueva clase fija» del calendario. Vivían dentro de la página; salen aquí
// para que el formulario de nueva clase (su propio fichero, con su estado) no
// tenga que copiarlas. Mismo marcado que tenían.

import { useId, isValidElement, cloneElement, type ReactElement, type ReactNode } from 'react';
import { useCampoAsociado } from '@/components/ui/use-campo-asociado';
import { cn } from '@/lib/utils';

// Con el dedo los campos van a 16 px: por debajo, iOS amplía la página al
// enfocarlos (lo medía el e2e de la clase semanal). Con ratón, los 14 px de
// siempre. `min-w-0`: en Safari un `<input type="date">` mide su ancho natural.
export const inputCls = 'w-full min-w-0 rounded-xl border border-border bg-card px-3.5 py-2.5 text-base pointer-fine:text-sm font-medium text-foreground focus:outline-none focus:border-muted-foreground transition-colors';
export const selectCls = 'w-full min-w-0 rounded-xl border border-border bg-card px-3.5 py-2.5 text-base pointer-fine:text-sm font-medium text-foreground focus:outline-none focus:border-muted-foreground transition-colors appearance-none';

/** Etiqueta de campo: frase normal, como en Polaris, no versalitas. */
export const etiquetaCls = 'text-[13px] font-medium leading-5 text-foreground';

// ─── Aviso de aforo mayor que la sala ─────────────────────────────────────────

export function AvisoAforoSala({ salas, salaId, aforo }: {
  salas: { id: string; nombre: string; capacidad: number }[];
  salaId: string;
  aforo: number;
}) {
  const sala = salas.find(s => s.id === salaId);
  if (!sala || !Number.isFinite(aforo) || aforo <= sala.capacidad) return null;
  return (
    <p role="alert" className="mt-1.5 text-[11px] leading-snug text-[var(--warning)]">
      «{sala.nombre}» tiene {sala.capacidad} plaza{sala.capacidad === 1 ? '' : 's'}.
      Con {aforo} estarías vendiendo {aforo - sala.capacidad} más de las que caben.
    </p>
  );
}

// ─── FormField wrapper ────────────────────────────────────────────────────────

export function FormField({
  label,
  description,
  children,
}: {
  label: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  const { htmlFor, control } = useCampoAsociado(children);
  const descAutoId = useId();
  const idDesc = description ? `${descAutoId}-desc` : undefined;
  const controlDescrito = idDesc && isValidElement(control)
    ? cloneElement(control as ReactElement<{ 'aria-describedby'?: string }>, { 'aria-describedby': idDesc })
    : control;

  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className={etiquetaCls}>{label}</label>
      {description && (
        <p id={idDesc} className="text-xs leading-relaxed text-muted-foreground text-balance">
          {description}
        </p>
      )}
      {controlDescrito}
    </div>
  );
}

// ─── Sección de formulario ────────────────────────────────────────────────────
//
// Un bloque con título y, si hace falta, una frase que explica para qué sirve
// (las «Card» de Polaris dentro de un cajón). Ordena el formulario por preguntas
// —qué, cuándo, dónde, cuántas— en vez de una lista de campos sin agrupar.

export function SeccionFormulario({
  titulo, descripcion, accion, children, testId,
}: {
  titulo: string;
  descripcion?: ReactNode;
  /** Un enlace o botón pequeño a la derecha del título. */
  accion?: ReactNode;
  children: ReactNode;
  testId?: string;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} data-testid={testId} className="space-y-3 rounded-2xl border border-border bg-card p-4">
      <div className="space-y-0.5">
        <div className="flex items-baseline justify-between gap-3">
          <h3 id={id} className="text-[14px] font-semibold leading-5 text-foreground">{titulo}</h3>
          {accion}
        </div>
        {descripcion && <p className="text-xs leading-relaxed text-muted-foreground text-pretty">{descripcion}</p>}
      </div>
      {children}
    </section>
  );
}

// ─── DiaPill ─────────────────────────────────────────────────────────────────

export function DiaPill({ label, nombre, active, onClick }: { label: string; nombre: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      // La letra sola («M», «X») no dice qué día es a un lector de pantalla, ni
      // si está marcado.
      aria-label={nombre}
      aria-pressed={active}
      className={cn(
        // Con el dedo, 44 px de alto y el ancho que le toque en la fila de siete;
        // con ratón, el círculo de 36 px de siempre.
        'h-11 w-full rounded-full text-[13px] font-bold transition-colors pointer-fine:h-9 pointer-fine:w-9 pointer-fine:text-[12px]',
        active ? 'bg-brand text-brand-foreground' : 'bg-muted text-muted-foreground hover:bg-border'
      )}
    >
      {label}
    </button>
  );
}

export const DIA_PILLS: { label: string; nombre: string; day: number }[] = [
  { label: 'L', nombre: 'Lunes', day: 1 }, { label: 'M', nombre: 'Martes', day: 2 }, { label: 'X', nombre: 'Miércoles', day: 3 },
  { label: 'J', nombre: 'Jueves', day: 4 }, { label: 'V', nombre: 'Viernes', day: 5 }, { label: 'S', nombre: 'Sábado', day: 6 },
  { label: 'D', nombre: 'Domingo', day: 0 },
];
