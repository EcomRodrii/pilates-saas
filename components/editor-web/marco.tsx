'use client';

// Un solo marco y una sola cabecera. Los paneles visitados conservan su estado.
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ExternalLink, Monitor, Redo2, Smartphone, Undo2 } from 'lucide-react';
import { anfitrionPortal } from '@/lib/panel-portal';
import { cn } from '@/lib/utils';
import { DestinoDePortal } from '@/components/ui/destino-portal';
import { useEditorComun } from './contexto-editor';
import { PAGINAS, enlaceDelEditor, type PaginaEditor, type SeccionApp } from '@/lib/editor-web/navegacion';
export { PAGINAS, type PaginaEditor } from '@/lib/editor-web/navegacion';

export const campo = 'w-full rounded-lg border border-border bg-background px-3 py-2 text-[13px]';
export const icono = 'grid size-8 place-items-center rounded-lg text-foreground hover:bg-muted disabled:opacity-35 disabled:hover:bg-transparent';
export interface PropsPagina { slug: string; onPagina: (p: PaginaEditor, seccion?: SeccionApp) => void; }
interface PropsMarco {
  pagina: PaginaEditor; onPagina: PropsPagina['onPagina']; modos?: ReactNode;
  historia?: { puedeDeshacer: boolean; puedeRehacer: boolean; deshacer: () => void; rehacer: () => void };
  movil?: { activo: boolean; alternar: () => void }; verHref: string;
  guardar: { onClick: () => void; disabled: boolean; guardando: boolean; texto?: string }; hayCambios: boolean;
  secundario?: ReactNode;
  aviso: { texto: string; error: boolean } | null; izquierda: ReactNode; derecha?: ReactNode; children: ReactNode;
}
type DatosCabecera = Pick<PropsMarco, 'modos' | 'historia' | 'movil' | 'verHref' | 'guardar' | 'secundario'>;
function crearCabeceras() {
  const datos = new Map<PaginaEditor, DatosCabecera>();
  const oyentes = new Set<() => void>();
  return {
    leer: (pagina: PaginaEditor) => datos.get(pagina),
    suscribir: (f: () => void) => { oyentes.add(f); return () => { oyentes.delete(f); }; },
    poner: (pagina: PaginaEditor, valor: DatosCabecera) => { datos.set(pagina, valor); oyentes.forEach(f => f()); },
  };
}
const Cabeceras = createContext<ReturnType<typeof crearCabeceras> | null>(null);

export function MarcoRaiz({ children }: { children: ReactNode }) {
  const editor = useEditorComun();
  const [cabeceras] = useState(crearCabeceras);
  const raiz = useRef<HTMLDivElement>(null);
  // z-50, como las hojas y diálogos del panel: se montan en `body` después que el editor y
  // así quedan encima. Con z-[60] se abrían debajo y no había forma de cerrarlos.
  return createPortal(<Cabeceras.Provider value={cabeceras}>
    <div ref={raiz} className="fixed inset-0 z-50 flex flex-col bg-muted text-foreground" data-testid="editor-web"
      style={{ paddingTop: 'env(safe-area-inset-top, 0px)', paddingBottom: 'env(safe-area-inset-bottom, 0px)', paddingLeft: 'env(safe-area-inset-left, 0px)', paddingRight: 'env(safe-area-inset-right, 0px)' }}
      onClickCapture={e => {
        if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        const enlace = (e.target as Element).closest('a');
        if (!enlace || enlace.target === '_blank') return;
        const destino = enlaceDelEditor(enlace.href, window.location.origin);
        if (!destino || !editor.disponibles.includes(destino.pagina)) return;
        e.preventDefault(); editor.cambiar(destino.pagina, destino.seccion);
      }}>
      <DestinoDePortal destino={raiz}>
        <CabeceraEditor />
        {children}
      </DestinoDePortal>
    </div>
  </Cabeceras.Provider>, anfitrionPortal());
}
const PESTANAS: readonly { id: string; nombre: string; paginas: readonly PaginaEditor[] }[] = [
  { id: 'app', nombre: 'Aplicación', paginas: ['app'] },
  { id: 'widget', nombre: 'Widget', paginas: ['widgets', 'reservas'] },
  { id: 'bio', nombre: 'Bio', paginas: ['bio'] },
];
function CabeceraEditor() {
  const editor = useEditorComun();
  const cabeceras = useContext(Cabeceras)!;
  const datos = useSyncExternalStore(cabeceras.suscribir, () => cabeceras.leer(editor.activa), () => undefined);
  return (
      <header className="flex min-h-14 shrink-0 flex-wrap items-center justify-end gap-2 border-b border-border bg-background px-3 py-2 md:flex-nowrap">
        <button type="button" onClick={editor.salir} className={icono} aria-label="Salir del editor"><ArrowLeft size={18} /></button>
        {datos?.modos}
        {/* Tres entradas a la vista: nadie encontraba el widget dentro de un desplegable. */}
        <nav aria-label="Qué editas" className="order-last flex w-full min-w-0 flex-col items-center gap-1 md:order-none md:mx-auto md:w-auto md:flex-1">
          <div className="flex gap-1">
            {PESTANAS.filter((p) => p.id !== 'bio' || editor.disponibles.includes('bio')).map((p) => {
              const aqui = p.paginas.includes(editor.activa);
              const destino = p.paginas.find((x) => editor.disponibles.includes(x));
              return <button key={p.id} type="button" autoFocus={aqui} aria-current={aqui ? 'page' : undefined} disabled={!destino}
                onClick={() => { if (!aqui && destino) editor.cambiar(destino); }}
                className={cn('h-11 shrink-0 rounded-lg px-4 text-[13px] font-semibold md:h-8', aqui ? 'bg-foreground !text-background' : 'text-muted-foreground hover:bg-muted')}>
                {p.nombre}
              </button>;
            })}
          </div>
          {(editor.activa === 'widgets' || editor.activa === 'reservas') && (
            <div role="group" aria-label="Widget" className="flex gap-1 rounded-lg bg-muted p-0.5">
              {([['widgets', 'Poner en mi web'], ['reservas', 'Diseñar las reservas']] as const).map(([id, nombre]) => (
                <button key={id} type="button" aria-pressed={editor.activa === id} disabled={!editor.disponibles.includes(id)} onClick={() => editor.cambiar(id)}
                  className={cn('h-9 shrink-0 rounded-md px-3 text-[12.5px] font-medium md:h-7', editor.activa === id ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground')}>
                  {nombre}
                </button>
              ))}
            </div>
          )}
        </nav>
        <select
          tabIndex={-1}
          aria-label="Página que editas" value={editor.activa}
          onChange={(e) => editor.cambiar(e.target.value as PaginaEditor)}
          className="sr-only"
        >
          {PAGINAS.filter((p) => p.id !== 'bio' || editor.disponibles.includes('bio')).map((p) => <option key={p.id} value={p.id} disabled={!editor.disponibles.includes(p.id)}>{p.nombre}</option>)}
        </select>
        {datos?.movil && (
          <button type="button" onClick={datos.movil.alternar} className={cn(icono, datos.movil.activo && 'bg-muted')} aria-label={datos.movil.activo ? 'Ver como escritorio' : 'Ver como móvil'} aria-pressed={datos.movil.activo}>
            {datos.movil.activo ? <Smartphone size={18} /> : <Monitor size={18} />}
          </button>
        )}
        {datos?.historia && (
          <>
            <button type="button" onClick={datos.historia.deshacer} disabled={!datos.historia.puedeDeshacer} className={icono} aria-label="Deshacer"><Undo2 size={18} /></button>
            <button type="button" onClick={datos.historia.rehacer} disabled={!datos.historia.puedeRehacer} className={icono} aria-label="Rehacer"><Redo2 size={18} /></button>
          </>
        )}
        <a href={datos?.verHref ?? '#'} target="_blank" rel="noreferrer" className={icono} aria-label="Ver la página"><ExternalLink size={18} /></a>
        {datos?.secundario}
        <button
          type="button" onClick={datos?.guardar.onClick} disabled={!datos || datos.guardar.disabled}
          className={cn('h-8 rounded-lg px-4 text-[13px] font-semibold', !datos || datos.guardar.disabled ? '!bg-muted !text-muted-foreground' : '!bg-foreground !text-background')}
        >
          {datos?.guardar.guardando ? 'Guardando…' : datos?.guardar.texto ?? 'Guardar'}
        </button>
      </header>

  );
}
export function Marco({ pagina, modos, historia, movil, verHref, guardar, secundario, hayCambios, aviso, izquierda, derecha, children }: PropsMarco) {
  const editor = useEditorComun();
  const cabeceras = useContext(Cabeceras)!;
  const visible = editor.activa === pagina;
  const marcarPendiente = editor.pendiente;
  useEffect(() => { marcarPendiente(pagina, hayCambios); }, [marcarPendiente, pagina, hayCambios]);
  // El almacén solo repinta la cabecera; no fuerza a remontar los formularios.
  useLayoutEffect(() => { cabeceras.poner(pagina, { modos, historia, movil, verHref, guardar, secundario }); });
  return <section className="min-h-0 flex-1 flex-col" data-modo-editor={pagina} data-cambios-pendientes={hayCambios}
    style={{ display: visible ? 'flex' : 'none' }} aria-hidden={!visible} inert={!visible}>
    <p role={aviso?.error ? 'alert' : 'status'} className={cn('shrink-0 px-4 text-[12px]', aviso ? 'py-1.5' : 'sr-only', aviso?.error ? 'bg-destructive/10 text-destructive' : 'bg-background text-muted-foreground')}>{aviso?.texto ?? ''}</p>
    <div className="flex min-h-0 flex-1 flex-col gap-2 p-2 md:flex-row">
      {izquierda != null && <aside className={cn('max-h-[45%] shrink-0 overflow-y-auto rounded-xl border border-border bg-background md:max-h-none', pagina === 'reservas' || pagina === 'bio' ? 'md:w-[272px]' : pagina === 'app' ? 'md:w-[232px]' : 'md:w-[380px]')}>{izquierda}</aside>}
      <main className={cn('flex min-h-0 min-w-0 flex-1 justify-center', derecha ? 'order-3 md:order-none' : '')}>{children}</main>{derecha}
    </div>
  </section>;
}
