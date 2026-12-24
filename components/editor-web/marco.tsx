'use client';

// La armazón común del editor, como la del editor de temas de Shopify: barra
// con el selector de página en el centro, panel izquierdo, vista real en medio
// y panel derecho. Cada página (reservas, widgets, app) pone lo suyo dentro.

import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ExternalLink, Monitor, Redo2, Smartphone, Undo2 } from 'lucide-react';
import { anfitrionPortal } from '@/lib/panel-portal';
import { cn } from '@/lib/utils';
import { useAvisoAlSalir } from './aviso-al-salir';

export const PAGINAS = [
  { id: 'reservas', nombre: 'Página de reservas' },
  { id: 'widgets', nombre: 'Widgets de tu web' },
  { id: 'app', nombre: 'App de tus clientes' },
] as const;
export type PaginaEditor = (typeof PAGINAS)[number]['id'];

export const campo = 'w-full rounded-lg border border-border bg-background px-3 py-2 text-[13px]';
export const icono = 'grid size-8 place-items-center rounded-lg text-foreground hover:bg-muted disabled:opacity-35 disabled:hover:bg-transparent';

export interface PropsPagina {
  slug: string;
  onPagina: (p: PaginaEditor) => void;
}

export function Marco({ pagina, onPagina, modos, historia, movil, verHref, guardar, hayCambios, aviso, izquierda, derecha, children }: {
  pagina: PaginaEditor;
  onPagina: (p: PaginaEditor) => void;
  modos?: ReactNode;
  historia?: { puedeDeshacer: boolean; puedeRehacer: boolean; deshacer: () => void; rehacer: () => void };
  movil?: { activo: boolean; alternar: () => void };
  verHref: string;
  guardar: { onClick: () => void; disabled: boolean; guardando: boolean };
  hayCambios: boolean;
  aviso: { texto: string; error: boolean } | null;
  izquierda: ReactNode;
  derecha?: ReactNode;
  children: ReactNode;
}) {
  const router = useRouter();

  const sePuedeDejar = useAvisoAlSalir(hayCambios);

  return createPortal(
    <div className="fixed inset-0 z-[60] flex flex-col bg-muted text-foreground" data-testid="editor-web">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border bg-background px-3">
        <button type="button" onClick={() => { if (sePuedeDejar()) router.push('/configuracion?tab=web'); }} className={icono} aria-label="Salir del editor"><ArrowLeft size={18} /></button>
        {modos}
        <select
          aria-label="Página que editas" value={pagina}
          onChange={(e) => { if (sePuedeDejar()) onPagina(e.target.value as PaginaEditor); }}
          className="mx-auto h-8 min-w-0 rounded-lg border border-border bg-background px-2 text-[13px] font-semibold"
        >
          {PAGINAS.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
        </select>
        {movil && (
          <button type="button" onClick={movil.alternar} className={cn(icono, movil.activo && 'bg-muted')} aria-label={movil.activo ? 'Ver como escritorio' : 'Ver como móvil'} aria-pressed={movil.activo}>
            {movil.activo ? <Smartphone size={18} /> : <Monitor size={18} />}
          </button>
        )}
        {historia && (
          <>
            <button type="button" onClick={historia.deshacer} disabled={!historia.puedeDeshacer} className={icono} aria-label="Deshacer"><Undo2 size={18} /></button>
            <button type="button" onClick={historia.rehacer} disabled={!historia.puedeRehacer} className={icono} aria-label="Rehacer"><Redo2 size={18} /></button>
          </>
        )}
        <a href={verHref} target="_blank" rel="noreferrer" className={icono} aria-label="Ver la página"><ExternalLink size={18} /></a>
        <button
          type="button" onClick={guardar.onClick} disabled={guardar.disabled}
          className={cn('h-8 rounded-lg px-4 text-[13px] font-semibold', guardar.disabled ? '!bg-muted !text-muted-foreground' : '!bg-foreground !text-background')}
        >
          {guardar.guardando ? 'Guardando…' : 'Guardar'}
        </button>
      </header>

      <p role="status" className={cn('shrink-0 px-4 text-[12px]', aviso ? 'py-1.5' : 'sr-only', aviso?.error ? 'bg-destructive/10 text-destructive' : 'bg-background text-muted-foreground')}>
        {aviso?.texto ?? ''}
      </p>

      <div className="flex min-h-0 flex-1 flex-col gap-2 p-2 md:flex-row">
        <aside className={cn('max-h-[45%] shrink-0 overflow-y-auto rounded-xl border border-border bg-background md:max-h-none', pagina === 'reservas' ? 'md:w-[272px]' : 'md:w-[380px]')}>
          {izquierda}
        </aside>
        <main className="flex min-h-0 min-w-0 flex-1 justify-center">{children}</main>
        {derecha}
      </div>
    </div>,
    anfitrionPortal(),
  );
}
