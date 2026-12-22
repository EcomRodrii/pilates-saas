'use client';

// Las piezas comunes de «Rendimiento» (components/rendimiento/pantalla.tsx): tarjeta,
// pestañas, insignias, plazas y la lectura de sus rutas. Solo tokens del panel.
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { authHeader } from '@/lib/api-client';
import { cn, TZ_ESTUDIO } from '@/lib/utils';

/** `tarjeta-propia`: ya lleva su relleno, y la hoja del móvil no le suma otro (app/globals.css). */
export const TARJETA = 'tarjeta-propia rounded-t-card border border-border bg-card shadow-t-card';
/** Un enlace o botón de texto dentro de una tarjeta («Ver todas»). */
export const BOTON_TEXTO =
  'zona-tactil rounded-md text-[13px] font-semibold text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50';
/** El botón pequeño de una fila («Invitar», «Escribirle»). */
export const BOTON_FILA =
  'zona-tactil inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-[13px] font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50';

export function Tarjeta({ titulo, id, sub, derecha, children, className, sinRelleno }: {
  titulo?: ReactNode; id?: string; sub?: ReactNode; derecha?: ReactNode; children?: ReactNode; className?: string;
  /** La tabla o la lista llega hasta el borde. */
  sinRelleno?: boolean;
}) {
  return (
    <section aria-labelledby={titulo ? id : undefined} className={cn(TARJETA, 'min-w-0 overflow-hidden', className)}>
      {titulo && (
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 px-4 pt-4 sm:px-5">
          <div className="min-w-0 flex-1 basis-40">
            <h3 id={id} className="scroll-mt-24 text-[14px] font-semibold leading-5 text-foreground">{titulo}</h3>
            {sub && <p className="mt-0.5 text-[12.5px] text-muted-foreground text-pretty">{sub}</p>}
          </div>
          {derecha && <div className="flex shrink-0 items-center gap-3">{derecha}</div>}
        </div>
      )}
      <div className={cn(sinRelleno ? 'pt-3' : 'px-4 pb-4 pt-3 sm:px-5 sm:pb-5')}>{children}</div>
    </section>
  );
}

/** El título de un bloque de la pantalla, fuera de las tarjetas. */
export function TituloBloque({ id, children, sub, derecha }: { id?: string; children: ReactNode; sub?: ReactNode; derecha?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
      <div className="min-w-0">
        <h2 id={id} className="scroll-mt-24 text-[16px] font-semibold text-foreground">{children}</h2>
        {sub && <p className="text-[12.5px] text-muted-foreground text-pretty">{sub}</p>}
      </div>
      {derecha}
    </div>
  );
}

export type TonoInsignia = 'neutro' | 'exito' | 'aviso' | 'peligro' | 'info';
// Las clases que `panel-sistema.css` convierte en la insignia de cada estado (fondo vivo, tinta propia, punto lleno).
const COLOR_INSIGNIA: Record<TonoInsignia, { caja: string; punto: string }> = {
  neutro: { caja: 'bg-muted text-foreground', punto: 'bg-muted-foreground' },
  exito: { caja: 'bg-success/15 text-success', punto: 'bg-success' },
  aviso: { caja: 'bg-warning/15 text-warning', punto: 'bg-warning' },
  peligro: { caja: 'bg-destructive/15 text-destructive', punto: 'bg-destructive' },
  info: { caja: 'bg-info/15 text-info', punto: 'bg-info' },
};

/** Un estado en una palabra: el color acompaña al texto, nunca va solo. */
export function Insignia({ tono = 'neutro', punto, children }: { tono?: TonoInsignia; punto?: boolean; children: ReactNode }) {
  const c = COLOR_INSIGNIA[tono];
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[12px] font-semibold', c.caja)}>
      {punto && <span aria-hidden className={cn('size-1.5 rounded-full', c.punto)} />}
      {children}
    </span>
  );
}

/** Cuánto se ha llenado una clase: una marca por plaza y, si son muchas, una barra. */
export function Plazas({ reservadas, aforo }: { reservadas: number; aforo: number }) {
  if (aforo > 14) {
    return (
      <span aria-hidden className="block h-1.5 w-24 overflow-hidden rounded-full bg-muted">
        <span className="block h-full rounded-full bg-foreground" style={{ width: `${Math.min(100, (reservadas / aforo) * 100)}%` }} />
      </span>
    );
  }
  return (
    <span aria-hidden className="inline-flex gap-0.5">
      {Array.from({ length: aforo }, (_, i) => (
        <span key={i} className={cn('h-2 w-1.5 rounded-[2px]', i < reservadas ? 'bg-foreground' : 'bg-border')} />
      ))}
    </span>
  );
}

export function Iniciales({ nombre }: { nombre: string }) {
  const letras = nombre.trim().split(/\s+/).slice(0, 2).map(p => p[0] ?? '').join('').toUpperCase();
  return (
    <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-[11.5px] font-semibold text-foreground">{letras || '·'}</span>
  );
}

export interface Pestana<T extends string> { id: T; label: string; n?: number | null }

/** Flechas, Inicio y Fin entre pestañas, como manda su patrón. */
function moverFoco(e: KeyboardEvent<HTMLDivElement>) {
  const tabs = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  const i = tabs.indexOf(document.activeElement as HTMLButtonElement);
  if (i < 0) return;
  const destino = e.key === 'ArrowRight' ? (i + 1) % tabs.length : e.key === 'ArrowLeft' ? (i - 1 + tabs.length) % tabs.length
    : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : -1;
  if (destino < 0) return;
  e.preventDefault();
  tabs[destino].focus();
  tabs[destino].click();
}

/** Las pestañas de la sección, subrayadas. `prefijo` une cada pestaña con su panel. */
export function PestanasLinea<T extends string>({ pestanas, valor, onCambio, etiqueta, prefijo }: {
  pestanas: readonly Pestana<T>[]; valor: T; onCambio: (id: T) => void; etiqueta: string; prefijo: string;
}) {
  // En el móvil no caben todas: la activa se deja a la vista (moviendo solo la tira, no la página).
  const tira = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const t = tira.current;
    const a = t?.querySelector('[aria-selected="true"]')?.getBoundingClientRect();
    if (!t || !a) return;
    const c = t.getBoundingClientRect();
    if (a.left < c.left) t.scrollLeft -= c.left - a.left + 16;
    else if (a.right > c.right) t.scrollLeft += a.right - c.right + 16;
  }, [valor]);
  return (
    <div ref={tira} role="tablist" data-sin-estilo-shell aria-label={etiqueta} onKeyDown={moverFoco} className="flex gap-6 overflow-x-auto border-b border-border [scrollbar-width:none]">
      {pestanas.map(p => {
        const activa = p.id === valor;
        return (
          <button
            key={p.id}
            type="button"
            role="tab"
            id={`${prefijo}-tab-${p.id}`}
            aria-selected={activa}
            aria-controls={activa ? `${prefijo}-panel-${p.id}` : undefined}
            tabIndex={activa ? 0 : -1}
            onClick={() => onCambio(p.id)}
            className={cn(
              '-mb-px inline-flex min-h-11 shrink-0 items-center gap-2 border-b-2 text-[14px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring/50',
              activa ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {p.label}
            {p.n != null && p.n > 0 && <span className="rounded-full bg-muted px-1.5 text-[12px] tabular-nums text-foreground">{p.n}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** El filtro de una lista dentro de su tarjeta («Todas 6 · En seguimiento 4»). */
export function FiltroLista<T extends string>({ opciones, valor, onCambio, etiqueta }: {
  opciones: readonly Pestana<T>[]; valor: T; onCambio: (id: T) => void; etiqueta: string;
}) {
  return (
    <div role="group" aria-label={etiqueta} className="flex gap-1 overflow-x-auto border-b border-border p-2 [scrollbar-width:none]">
      {opciones.map(o => (
        <button
          key={o.id}
          type="button"
          aria-pressed={o.id === valor}
          onClick={() => onCambio(o.id)}
          className={cn(
            'zona-tactil inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
            o.id === valor ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {o.label}{o.n != null && <span className="tabular-nums">{o.n}</span>}
        </button>
      ))}
    </div>
  );
}

export const CELDA = 'px-4 py-3 align-middle sm:px-5';
export const CABECERA_TABLA = 'border-y border-border bg-muted/50 text-left text-[12px] font-semibold text-muted-foreground';

export function Esqueleto({ etiqueta, className }: { etiqueta: string; className?: string }) {
  return <div role="status" aria-label={etiqueta} className={cn(TARJETA, 'h-32 animate-pulse bg-muted', className)} />;
}

export function NoSePudo({ texto, onReintentar }: { texto: string; onReintentar: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 px-4 pb-4 sm:px-5">
      <p role="alert" className="text-[13px] text-muted-foreground">{texto}</p>
      <button type="button" className={BOTON_FILA} onClick={onReintentar}>Reintentar</button>
    </div>
  );
}

export interface Lectura<T> { datos: T | null; cargando: boolean; error: string | null; recargar: () => void }

/**
 * Lee una ruta de Rendimiento. Al cambiar de `url` (otro periodo) lo anterior se
 * queda en pantalla con `cargando`, y una respuesta que llega tarde no pisa a la nueva.
 * `url: null`: quien mira no tiene esa parte, y no se pregunta. `campo`: uno que la respuesta
 * lleva siempre; sin él no es lo que esta pantalla espera, y se dice en vez de pintar a medias.
 */
export function useLectura<T extends object>(url: string | null, campo: keyof T & string): Lectura<T> {
  const [estado, setEstado] = useState<{ clave: string; datos: T | null; error: string | null }>({ clave: '', datos: null, error: null });
  const [vuelta, setVuelta] = useState(0);
  const ultima = useRef('');
  const clave = url === null ? '' : `${url}#${vuelta}`;
  useEffect(() => {
    ultima.current = clave;
    if (url === null) return;
    void (async () => {
      let datos: T | null = null;
      let error: string | null = 'No se ha podido conectar. Comprueba tu conexión y vuelve a intentarlo.';
      try {
        const res = await fetch(url, { headers: { ...(await authHeader()) }, cache: 'no-store' });
        const cuerpo = await res.json().catch(() => null) as (T & { error?: string }) | null;
        if (res.ok && cuerpo && typeof cuerpo === 'object' && campo in cuerpo) { datos = cuerpo; error = null; }
        else error = typeof cuerpo?.error === 'string' && cuerpo.error ? cuerpo.error : 'No se ha podido cargar. Vuelve a intentarlo.';
      } catch { /* sin red: queda el error de arriba */ }
      if (ultima.current === clave) setEstado(prev => ({ clave, datos: datos ?? (error ? prev.datos : null), error }));
    })();
  }, [clave, url, campo]);
  const recargar = useCallback(() => setVuelta(v => v + 1), []);
  return { datos: estado.datos, cargando: url !== null && estado.clave !== clave, error: estado.clave === clave ? estado.error : null, recargar };
}

const FECHA_CORTA = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' });
/** «21 nov» de un día `YYYY-MM-DD`, sin que la zona horaria lo mueva. */
export const diaCorto = (dia: string): string => FECHA_CORTA.format(new Date(`${dia}T00:00:00Z`));

const CUANDO = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: TZ_ESTUDIO });
/** «mar 22, 19:00» en la hora del estudio. */
export const cuandoEs = (iso: string): string => CUANDO.format(new Date(iso));

/**
 * «Clases por llenar» mira las PRÓXIMAS clases (regla A4 de agenda.ts); las que «van medio
 * vacías» salen de las últimas semanas (A1-A3) y son recomendaciones. Sin decirlo, la misma
 * pantalla avisaba de cuatro clases medio vacías y debajo decía que no había ninguna floja.
 */
export const SUB_CLASES_POR_LLENAR = 'Próximas clases con sitio y menos reservas de las que suelen llevar a estas alturas.';
export const SIN_CLASES_POR_LLENAR = 'No hemos visto ninguna en las dos próximas semanas; se revisan cada día. Las que suelen ir medio vacías salen en las recomendaciones.';
