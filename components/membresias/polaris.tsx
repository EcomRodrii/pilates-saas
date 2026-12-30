'use client';

// Piezas comunes de Membresías con el sistema del panel (Polaris): tira de cifras, tarjetas, vacíos, insignias y la
// página de crear/editar. Los colores son los tokens de siempre (`bg-card`, `text-foreground`…), que dentro del marco
// nuevo apuntan a los `--pn-*`; radios y sombras salen de `app/estilos/panel-sistema.css`.

import { useEffect, useRef, useState, type ElementType, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Cifra, Cifras, Vacio as VacioMovil } from '@/components/movil/piezas';
import { usePanelMovil } from '@/lib/panel/panel-movil';
import { cn } from '@/lib/utils';

export const tarjetaPn = 'rounded-[var(--pn-radio-tarjeta,1rem)] border border-border bg-card shadow-[var(--pn-sombra-tarjeta,0_1px_2px_rgba(0,0,0,0.05))]';
/** El botón negro: panel-sistema.css le pone color, forma y altura dentro del marco nuevo. */
export const botonPrimario = 'zona-tactil inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full bg-primary px-4 text-[13px] font-medium text-primary-foreground disabled:cursor-not-allowed disabled:opacity-40 md:min-h-8';
/** La píldora clara de las acciones secundarias. */
export const botonSecundario = 'zona-tactil inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-[13px] font-medium text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50 md:min-h-8';
export const campoPn = 'w-full min-h-11 rounded-[var(--pn-radio-control,0.75rem)] border border-border bg-card px-3 text-base text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring md:min-h-9 md:text-[13px]';

export type TonoInsignia = 'exito' | 'info' | 'aviso' | 'peligro' | 'neutro';
const INSIGNIA: Record<TonoInsignia, string> = {
  exito: 'bg-[var(--pn-exito-insignia,#aafb6a)] text-[var(--pn-exito-texto,#214b03)]',
  info: 'bg-[var(--pn-info-insignia,#7de3fe)] text-[var(--pn-info-texto,#01596f)]',
  aviso: 'bg-[var(--pn-aviso-insignia,#ffe332)] text-[var(--pn-aviso-texto,#574100)]',
  peligro: 'bg-[var(--pn-peligro-insignia,#ffe6e5)] text-[var(--pn-peligro-texto,#7e100c)]',
  neutro: 'bg-muted text-muted-foreground',
};

export function Insignia({ tono, children, ...resto }: { tono: TonoInsignia; children: ReactNode } & React.HTMLAttributes<HTMLSpanElement>) {
  return (
    <span {...resto} className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-[var(--pn-radio-interior,0.5rem)] px-2 py-0.5 text-[12px] font-medium', INSIGNIA[tono])}>
      {children}
    </span>
  );
}

export interface Metrica {
  etiqueta: string;
  valor: ReactNode;
  pie?: ReactNode;
  onClick?: () => void;
  activa?: boolean;
  testid?: string;
}

/** La tira de cifras de encima de una lista: sin tarjetas, separadas por una raya. */
export function TiraMetricas({ metricas }: { metricas: Metrica[] }) {
  if (usePanelMovil()) {
    return (
      <Cifras>
        {metricas.map(m => (
          <Cifra
            key={m.etiqueta} que={m.etiqueta} neutra puesta={m.activa} alPulsar={m.onClick}
            cuanto={<span className="mv-cifra-texto" data-testid={m.testid}>{m.valor}</span>} variacion={m.pie}
          />
        ))}
      </Cifras>
    );
  }
  return (
    <div className="grid grid-cols-2 gap-y-3 lg:flex lg:divide-x lg:divide-border" data-pm-tira>
      {metricas.map(m => {
        const cuerpo = (
          <>
            <span className="block text-[12px] font-medium text-muted-foreground">{m.etiqueta}</span>
            <span data-testid={m.testid} className="mt-0.5 block text-[16px] font-semibold tabular-nums text-foreground">{m.valor}</span>
            {m.pie && <span className="block text-[12px] text-muted-foreground">{m.pie}</span>}
          </>
        );
        const clase = cn('min-w-0 flex-1 rounded-[var(--pn-radio-interior,0.5rem)] px-3 py-1.5 text-left', m.activa && 'bg-muted');
        return m.onClick
          ? <button key={m.etiqueta} type="button" onClick={m.onClick} aria-pressed={m.activa} className={cn(clase, 'zona-tactil transition-colors hover:bg-muted')}>{cuerpo}</button>
          : <div key={m.etiqueta} className={clase}>{cuerpo}</div>;
      })}
    </div>
  );
}

/** Estado vacío: centrado, título, una frase y los botones. */
export function Vacio({ Icono, titulo, texto, children, suelto }: {
  Icono: ElementType<{ className?: string; strokeWidth?: number; 'aria-hidden'?: boolean }>; titulo: string; texto: ReactNode; children?: ReactNode;
  /** Sin tarjeta alrededor (una lista que no encuentra nada). */
  suelto?: boolean;
}) {
  if (usePanelMovil()) return <VacioMovil titulo={titulo} accion={children && <div className="mv-adapta">{children}</div>}>{texto}</VacioMovil>;
  return (
    <div className={cn('px-6 py-14 text-center', !suelto && tarjetaPn)}>
      <Icono aria-hidden className={cn('mx-auto text-muted-foreground', suelto ? 'size-5' : 'size-12')} strokeWidth={1.5} />
      <p className="mt-4 text-[14px] font-semibold text-foreground">{titulo}</p>
      <p className="mx-auto mt-1 max-w-md text-[13px] text-muted-foreground text-pretty">{texto}</p>
      {children && <div className="mt-4 flex flex-wrap items-center justify-center gap-2">{children}</div>}
    </div>
  );
}

/** Un bloque de formulario: el encabezado fuera y la tarjeta debajo. */
export function Bloque({ titulo, nota, pie, children }: { titulo?: string; nota?: string; pie?: ReactNode; children: ReactNode }) {
  return (
    <section>
      {titulo && <h2 className="text-[13px] font-semibold text-foreground">{titulo}</h2>}
      {nota && <p className="mt-0.5 text-[13px] text-muted-foreground">{nota}</p>}
      <div className={cn(tarjetaPn, 'overflow-hidden', titulo && 'mt-2')}>
        <div className="space-y-4 p-4">{children}</div>
        {pie && <p className="border-t border-border bg-muted px-4 py-3 text-[12px] text-muted-foreground text-pretty">{pie}</p>}
      </div>
    </section>
  );
}

/** Un bloque de la columna derecha: sin tarjeta, separado por líneas. */
export function Lateral({ titulo, children }: { titulo?: string; children: ReactNode }) {
  return (
    <section className="border-b border-border pb-4 last:border-0">
      {titulo && <h2 className="mb-2 text-[13px] font-semibold text-foreground">{titulo}</h2>}
      {children}
    </section>
  );
}

/**
 * Mientras hay algo que se perdería (`sucio`) o algo en vuelo (`ocupado`), no se sale sin querer: un enlace del menú
 * pregunta (u, ocupado, no hace nada), ⌘K no abre el buscador y el navegador avisa al cerrar la pestaña.
 * `alSalirAqui` se llama cuando, sin nada que perder, se pulsa un enlace de esta misma pantalla (la vista ya abierta).
 */
export function useGuardaSalida(sucio: boolean, ocupado: boolean, alSalirAqui: () => void) {
  // `null` = nadie está saliendo.
  const [destino, setDestino] = useState<string | null>(null);
  const salirAqui = useRef(alSalirAqui);
  useEffect(() => { salirAqui.current = alSalirAqui; });
  useEffect(() => {
    const retener = sucio || ocupado;
    const cerrar = (e: BeforeUnloadEvent) => { if (retener) e.preventDefault(); };
    const enlace = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const a = (e.target as HTMLElement).closest?.('a[href^="/"]');
      if (!a || a.getAttribute('target') === '_blank') return;
      const href = a.getAttribute('href') as string;
      if (!retener) { if (href.split('?')[0] === window.location.pathname) salirAqui.current(); return; }
      e.preventDefault();
      e.stopPropagation();
      if (!ocupado) setDestino(href);
    };
    const tecla = (e: KeyboardEvent) => {
      if (retener && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener('beforeunload', cerrar);
    document.addEventListener('click', enlace, true);
    window.addEventListener('keydown', tecla, true);
    return () => {
      window.removeEventListener('beforeunload', cerrar);
      document.removeEventListener('click', enlace, true);
      window.removeEventListener('keydown', tecla, true);
    };
  }, [sucio, ocupado]);
  return [destino, setDestino] as const;
}

/**
 * Crear o editar, a página entera: ‹ miga arriba, barra flotante «Cambios no guardados · Descartar · Guardar», columna
 * central y columna derecha.
 *
 * Lleva `role="dialog"` NO modal: sigue siendo «lo que se está haciendo encima de la lista», y así el tutorial de la
 * pantalla se aparta solo (`hayDialogoAbierto`). Con cambios, salir pregunta antes: por la flecha, por «Descartar»,
 * por un enlace del menú y al cerrar la pestaña. Con el guardado en vuelo no se sale: su error no tendría dónde salir.
 */
export function PaginaEdicion({ etiqueta, seccion, miga, sucio, guardando, textoGuardar, puedeGuardar = true, onGuardar, onSalir, pie, lateral, testid, enviarConIntro, children }: {
  etiqueta: string;
  seccion: string;
  miga: string;
  sucio: boolean;
  guardando: boolean;
  textoGuardar: string;
  puedeGuardar?: boolean;
  onGuardar: () => void;
  onSalir: () => void;
  /** Lo que acompaña a la barra: el error del servidor o el porqué de no poder guardar. */
  pie?: ReactNode;
  lateral: ReactNode;
  testid?: string;
  /** El cuerpo es un formulario: Intro en un campo guarda. */
  enviarConIntro?: boolean;
  children: ReactNode;
}) {
  const router = useRouter();
  // `destino` = a dónde iba quien pulsó; '' = volver a la lista.
  const [destino, setDestino] = useGuardaSalida(sucio, guardando, onSalir);
  const salir = () => { if (guardando) return; if (sucio) setDestino(''); else onSalir(); };

  useEffect(() => { window.scrollTo(0, 0); document.querySelector('main')?.scrollTo(0, 0); }, []);

  const Rejilla = enviarConIntro ? 'form' : 'div';

  return (
    <div data-testid={testid} data-pantalla-formulario="" role="dialog" aria-modal="false" aria-label={etiqueta} data-tour="paquetes-vista" className="pb-24">
      <div data-cabecera-formulario="" className="sticky top-0 z-20 -mx-1 bg-[var(--background)] px-1 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={salir} aria-label={`Volver a ${seccion}`} className={cn(botonSecundario, 'size-11 !px-0 md:size-8')}>
          <ArrowLeft size={15} aria-hidden />
        </button>
        <p className="min-w-0 truncate text-[13px] text-muted-foreground">{seccion} / <span className="font-medium text-foreground">{miga}</span></p>
        <div data-acciones-edicion="" className="ml-auto flex items-center gap-1.5 rounded-[var(--pn-radio-control,0.75rem)] bg-foreground p-1 pl-3 text-background max-md:w-full max-md:pl-1">
          <span className="mr-1 hidden text-[13px] font-medium sm:inline">{sucio ? 'Cambios no guardados' : 'Sin cambios'}</span>
          <button type="button" onClick={salir} disabled={guardando} className="zona-tactil min-h-9 rounded-[var(--pn-radio-interior,0.5rem)] bg-background/15 px-2.5 text-[13px] font-semibold hover:bg-background/25 disabled:opacity-40 max-md:min-h-11 max-md:flex-1 max-md:text-[15px] md:min-h-7">
            Descartar
          </button>
          <button type="button" onClick={onGuardar} data-sin-cambios={!sucio || undefined} disabled={!puedeGuardar || guardando} aria-busy={guardando} className="zona-tactil inline-flex min-h-9 items-center gap-1.5 rounded-[var(--pn-radio-interior,0.5rem)] bg-background px-2.5 text-[13px] font-semibold text-foreground disabled:opacity-40 aria-busy:opacity-100 max-md:min-h-11 max-md:flex-[2] max-md:justify-center max-md:text-[15px] md:min-h-7">
            {guardando && <Loader2 size={13} className="animate-spin" aria-hidden />}
            {guardando ? 'Guardando…' : textoGuardar}
          </button>
        </div>
      </div>
      {pie}
      </div>
      <Rejilla noValidate={enviarConIntro} onSubmit={enviarConIntro ? (e: React.FormEvent) => { e.preventDefault(); onGuardar(); } : undefined} className="mx-auto mt-3 grid w-full max-w-[951px] items-start gap-6 lg:grid-cols-[minmax(0,656fr)_minmax(220px,253fr)] lg:gap-10">
        <div className="min-w-0 space-y-5">{children}</div>
        <aside className="min-w-0 space-y-4">{lateral}</aside>
        {enviarConIntro && <button type="submit" hidden aria-hidden tabIndex={-1} />}
      </Rejilla>
      <ConfirmDialog
        open={destino !== null} onOpenChange={o => { if (!o) setDestino(null); }}
        titulo="¿Descartar los cambios?"
        descripcion="Lo que has escrito se perderá."
        textoConfirmar="Descartar" textoCancelar="Seguir editando" destructivo
        onConfirm={() => { const a = destino; setDestino(null); onSalir(); if (a) router.push(a); }}
      />
    </div>
  );
}
