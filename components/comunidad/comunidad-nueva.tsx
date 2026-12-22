'use client';

// Comunidad en el panel nuevo (8-dic-2026, maqueta aprobada): una lista que se recorre de un vistazo, crear en
// una ventana con la vista del móvil al lado, y cada publicación en un lateral con sus comentarios. Los datos y
// las escrituras son los de siempre (`comunidad-feed.tsx`); aquí solo se pinta.

import { useEffect, useId, useState } from 'react';
import { CalendarDays, Heart, ImagePlus, Pencil, Pin, PinOff, Trash2, X, EyeOff, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { DashboardDrawer } from '@/components/ui/dashboard-drawer';
import { Interruptor } from '@/components/ui/interruptor';
import { MenuAcciones, type AccionMenu } from '@/components/ui/menu-acciones';
import { PageHeader } from '@/components/ui/page-header';
import { BotonVivo } from '@/components/dashboard/vivo';
import { authHeader } from '@/lib/api-client';
import { SEGMENTOS_AUDIENCIA, etiquetaSegmento } from '@/lib/marketing/segmentos';
import type { DestinatariosCampana, PostComunidad } from '@/lib/types';
import { cn } from '@/lib/utils';
import {
  eventoDraftAOpts, eventoDraftVacio, isoADatetimeLocal, timeAgo,
  type BorradorEvento, type OpcionesPublicar,
} from '@/components/comunidad/feed-panel';

const CAPA_GLOBAL = process.env.NEXT_PUBLIC_APP_CAPA_GLOBAL === 'on';
const PAGINA = 20;
const TARJETA = 'rounded-[var(--pn-radio-tarjeta,1rem)] border border-border bg-card';
const INSIGNIA = 'inline-block whitespace-nowrap rounded-full px-2 text-[12px] font-medium';
const CAMPO = 'w-full rounded-[var(--pn-radio-control,0.75rem)] border border-border bg-card px-3 py-2 text-[13px] text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50';

type Filtro = 'todas' | 'fijadas' | 'eventos' | 'fuera';
type Recuento = Partial<Record<DestinatariosCampana, number>>;

const fechaEvento = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const textoEvento = (p: PostComunidad) =>
  ['Evento', p.eventoFecha ? fechaEvento.format(new Date(p.eventoFecha)) : 'sin fecha', p.eventoLugar, p.eventoAforo ? `${p.eventoAforo} plazas` : null]
    .filter(Boolean).join(' · ');
const publico = (p: PostComunidad, recuento: Recuento) =>
  [etiquetaSegmento(p.audiencia), recuento[p.audiencia]].filter((x) => x !== undefined).join(' · ');
const seVeFuera = (p: PostComunidad) => Boolean(p.visibleFuera) && p.audiencia === 'TODAS';

export interface PropsComunidadNueva {
  /** Con su título (la página de Comunidad); dentro de Mensajería no lo lleva. */
  cabecera: boolean;
  posts: PostComunidad[];
  cargado: boolean;
  nombreEstudio: string;
  iniciales: string;
  logo?: string | null;
  slug?: string | null;
  recuento: Recuento;
  comentariosDe: (post: PostComunidad) => number;
  liked: Set<string>;
  puedeTocar: (post: PostComunidad) => boolean;
  imagenUrl: string | null;
  subiendoImagen: boolean;
  errorImagen: string | null;
  onElegirImagen: (file: File) => void;
  onQuitarImagen: () => void;
  onPublicar: (texto: string, opts: OpcionesPublicar) => void;
  onEditar: (id: string, texto: string, opts: Partial<OpcionesPublicar>) => void;
  onFijar: (post: PostComunidad) => void;
  onBorrar: (id: string) => void;
  onDejarFuera: (id: string) => void;
  onLike: (id: string) => void;
  hilo: (post: PostComunidad) => React.ReactNode;
  vacio: (escribir: () => void) => React.ReactNode;
}

export function ComunidadNueva(p: PropsComunidadNueva) {
  const [filtro, setFiltro] = useState<Filtro>('todas');
  const [busqueda, setBusqueda] = useState('');
  const [visibles, setVisibles] = useState(PAGINA);
  const [abiertaId, setAbiertaId] = useState<string | null>(null);
  const [editor, setEditor] = useState<'nueva' | PostComunidad | null>(null);
  const [seguidores, setSeguidores] = useState<number | null>(null);
  // La fecha de corte se fija al montar: pintar no puede depender del reloj de cada render.
  const [hace30] = useState(() => Date.now() - 30 * 86_400_000);

  useEffect(() => {
    if (!CAPA_GLOBAL) return;
    let vivo = true;
    void (async () => {
      try {
        const res = await fetch('/api/comunidad/seguidores', { headers: await authHeader() });
        const d = res.ok ? (await res.json()) as { total?: number } : null;
        if (vivo && typeof d?.total === 'number') setSeguidores(d.total);
      } catch { /* sin la cifra */ }
    })();
    return () => { vivo = false; };
  }, []);

  const abierta = p.posts.find((x) => x.id === abiertaId) ?? null;
  const delMes = p.posts.filter((x) => new Date(x.creadoEn).getTime() >= hace30);
  const cifras: [string, number][] = [
    ['Publicaciones · 30 días', delMes.length],
    ['Me gusta', delMes.reduce((n, x) => n + x.likes, 0)],
    ['Comentarios', delMes.reduce((n, x) => n + p.comentariosDe(x), 0)],
    ...(seguidores === null ? [] : [['Te siguen fuera', seguidores] as [string, number]]),
  ];
  const q = busqueda.trim().toLowerCase();
  const lista = p.posts.filter((x) =>
    (filtro === 'todas' || (filtro === 'fijadas' && x.fijado) || (filtro === 'eventos' && x.tipo === 'EVENTO') || (filtro === 'fuera' && seVeFuera(x)))
    && (!q || x.texto.toLowerCase().includes(q)));

  const acciones = (x: PostComunidad): AccionMenu[] => [
    { texto: x.fijado ? 'Desfijar' : 'Fijar arriba', icono: x.fijado ? PinOff : Pin, onClick: () => p.onFijar(x) },
    { texto: 'Editar', icono: Pencil, onClick: () => { setAbiertaId(null); setEditor(x); } },
    ...(seVeFuera(x) ? [{ texto: 'Dejar de enseñar fuera', icono: EyeOff, onClick: () => p.onDejarFuera(x.id) }] : []),
    { texto: 'Borrar', icono: Trash2, peligro: true, separar: true, onClick: () => { setAbiertaId(null); p.onBorrar(x.id); } },
  ];

  // Sueltos, sin caja alrededor: así la cabecera del móvil les aplica sus medidas y «Crear» es el «+».
  const botones = (
    <>
      {p.slug && (
        <Button variant="outline" size="sm" className="max-sm:hidden" nativeButton={false} render={<a href={`/portal/${p.slug}/comunidad`} target="_blank" rel="noreferrer" />}>
          Ver como cliente
        </Button>
      )}
      <BotonVivo Icono={Plus} onClick={() => setEditor('nueva')} label="Crear publicación" />
    </>
  );

  return (
    <div className="space-y-4" data-testid="comunidad-nueva">
      {p.cabecera ? <PageHeader title="Comunidad" actions={botones} /> : <div className="flex flex-wrap justify-end gap-2">{botones}</div>}

      {!p.cargado && <div className={cn(TARJETA, 'h-64 animate-pulse')} />}
      {p.cargado && p.posts.length === 0 && p.vacio(() => setEditor('nueva'))}

      {p.cargado && p.posts.length > 0 && (
        <>
          <dl className={cn(TARJETA, 'grid grid-cols-2 divide-border sm:flex sm:divide-x')}>
            {cifras.map(([nombre, valor]) => (
              <div key={nombre} className="flex-1 px-4 py-3">
                <dt className="text-[12px] text-muted-foreground">{nombre}</dt>
                <dd className="text-[20px] font-semibold tabular-nums text-foreground">{valor}</dd>
              </div>
            ))}
          </dl>

          <div className={cn(TARJETA, 'overflow-hidden')}>
            <div className="flex flex-wrap items-center gap-1 border-b border-border px-3 py-2">
              {([['todas', 'Todas'], ['fijadas', 'Fijadas'], ['eventos', 'Eventos'], ...(CAPA_GLOBAL ? [['fuera', 'Fuera']] : [])] as [Filtro, string][]).map(([id, texto]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={filtro === id}
                  onClick={() => { setFiltro(id); setVisibles(PAGINA); }}
                  className={cn('h-7 rounded-lg px-3 text-[13px]', filtro === id ? 'bg-muted font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground')}
                >
                  {texto}
                </button>
              ))}
              <input type="search" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar" aria-label="Buscar publicaciones" className={cn(CAMPO, 'ml-auto h-7 w-44 py-0')} />
            </div>

            <table className="w-full text-[13px]">
              <thead className="bg-muted/50 text-left text-[12px] text-muted-foreground">
                <tr>
                  <th className="px-4 py-1.5 font-normal">Publicación</th>
                  <th className="hidden px-3 py-1.5 font-normal md:table-cell">Quién lo ve</th>
                  {CAPA_GLOBAL && <th className="hidden px-3 py-1.5 font-normal lg:table-cell">Dónde</th>}
                  <th className="hidden px-3 py-1.5 whitespace-nowrap text-right font-normal sm:table-cell">Me gusta</th>
                  <th className="hidden px-3 py-1.5 text-right font-normal sm:table-cell">Comentarios</th>
                  <th><span className="sr-only">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {lista.slice(0, visibles).map((x) => (
                  <tr key={x.id} data-post={x.id} onClick={() => setAbiertaId(x.id)} className="cursor-pointer border-t border-border hover:bg-muted/40">
                    <td className="w-full max-w-0 px-4 py-3">
                      <div className="flex items-center gap-3">
                        <Miniatura post={x} />
                        <div className="min-w-0">
                          <button type="button" onClick={(e) => { e.stopPropagation(); setAbiertaId(x.id); }} className="block max-w-full truncate text-left font-semibold text-foreground">
                            {x.texto}
                          </button>
                          <p className="flex items-center gap-2 text-[12px] text-muted-foreground">
                            {x.fijado && <span className={cn(INSIGNIA, 'bg-warning/10 text-warning')}>Fijada</span>}
                            <span className="truncate">{x.tipo === 'EVENTO' ? textoEvento(x) : timeAgo(x.creadoEn)}</span>
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="hidden px-3 md:table-cell"><span className={cn(INSIGNIA, 'bg-muted text-muted-foreground')}>{publico(x, p.recuento)}</span></td>
                    {CAPA_GLOBAL && (
                      <td className="hidden whitespace-nowrap px-3 lg:table-cell">
                        {seVeFuera(x) ? <span className={cn(INSIGNIA, 'bg-info/10 text-info')}>También fuera</span> : <span className="text-[12px] text-muted-foreground">Solo tu app</span>}
                      </td>
                    )}
                    <td className="hidden px-3 text-right tabular-nums sm:table-cell">{x.likes}</td>
                    <td className="hidden px-3 text-right tabular-nums sm:table-cell">{p.comentariosDe(x)}</td>
                    <td className="pr-3" onClick={(e) => e.stopPropagation()}>
                      {p.puedeTocar(x) && <MenuAcciones acciones={acciones(x)} etiqueta="Acciones de la publicación" />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {lista.length === 0 && <p className="border-t border-border px-4 py-8 text-center text-[13px] text-muted-foreground">Ninguna publicación coincide.</p>}
            {lista.length > visibles && (
              <div className="border-t border-border p-2 text-center">
                <Button variant="ghost" size="sm" onClick={() => setVisibles((v) => v + PAGINA)}>Ver más</Button>
              </div>
            )}
          </div>
        </>
      )}

      <DashboardDrawer
        open={abierta !== null}
        onClose={() => setAbiertaId(null)}
        label="Publicación"
        flotante
        sheetClassName="relative m-0 flex h-full w-full flex-col overflow-hidden bg-card shadow-2xl sm:m-3 sm:h-[calc(100%-1.5rem)] sm:w-[420px] sm:rounded-[var(--pn-radio-tarjeta,1rem)]"
      >
        {abierta && (
          <>
            <div className="flex items-center justify-between border-b border-border px-5 py-3">
              <h2 className="text-[14px] font-semibold text-foreground">Publicación</h2>
              <Button variant="ghost" size="icon-sm" aria-label="Cerrar" onClick={() => setAbiertaId(null)}><X /></Button>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              <p className="flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
                <span>{abierta.autorNombre} · {timeAgo(abierta.creadoEn)} · {publico(abierta, p.recuento)}</span>
                {CAPA_GLOBAL && seVeFuera(abierta) && <span className={cn(INSIGNIA, 'bg-info/10 text-info')}>También fuera</span>}
              </p>
              {abierta.imagenUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- foto del bucket público del estudio.
                <img src={abierta.imagenUrl} alt="" className="max-h-72 w-full rounded-[var(--pn-radio-control,0.75rem)] object-cover" />
              )}
              {abierta.tipo === 'EVENTO' && <p className="text-[13px] font-semibold text-foreground">{textoEvento(abierta)}</p>}
              <p className="whitespace-pre-line break-words text-[13px] leading-relaxed text-foreground">{abierta.texto}</p>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" aria-pressed={p.liked.has(abierta.id)} aria-label={`Me gusta (${abierta.likes})`} onClick={() => p.onLike(abierta.id)}>
                  <Heart className={cn(p.liked.has(abierta.id) && 'fill-current')} /> {abierta.likes}
                </Button>
                {p.puedeTocar(abierta) && acciones(abierta).map((a) => (
                  <Button key={a.texto} variant="outline" size="sm" className={cn(a.peligro && 'text-destructive')} onClick={a.onClick}>{a.texto}</Button>
                ))}
              </div>
              {p.hilo(abierta)}
            </div>
          </>
        )}
      </DashboardDrawer>

      {editor !== null && <Editor {...p} post={editor === 'nueva' ? null : editor} onCerrar={() => { setEditor(null); p.onQuitarImagen(); }} />}
    </div>
  );
}

function Miniatura({ post }: { post: PostComunidad }) {
  const clase = 'hidden size-12 shrink-0 flex-col items-center justify-center rounded-[10px] bg-muted text-muted-foreground sm:flex';
  // eslint-disable-next-line @next/next/no-img-element -- foto del bucket público del estudio.
  if (post.imagenUrl) return <img src={post.imagenUrl} alt="" className="hidden size-12 shrink-0 rounded-[10px] object-cover sm:block" />;
  if (post.tipo === 'EVENTO' && post.eventoFecha) {
    const d = new Date(post.eventoFecha);
    return (
      <span aria-hidden className={clase}>
        <span className="text-[11px] leading-3">{d.toLocaleDateString('es-ES', { weekday: 'short' })}</span>
        <b className="text-[17px] leading-5 text-foreground">{d.getDate()}</b>
      </span>
    );
  }
  return <span aria-hidden className={clase}>Aa</span>;
}

/** Crear o editar. Al editar no se cambia la foto ni si sale fuera: lo primero no se puede y lo segundo solo se apaga. */
function Editor({ post, onCerrar, ...p }: PropsComunidadNueva & { post: PostComunidad | null; onCerrar: () => void }) {
  const id = useId();
  const [texto, setTexto] = useState(post?.texto ?? '');
  const [audiencia, setAudiencia] = useState<DestinatariosCampana>(post?.audiencia ?? 'TODAS');
  const [fuera, setFuera] = useState(false);
  const [evento, setEvento] = useState<BorradorEvento>(() => post?.tipo === 'EVENTO'
    ? { activo: true, fecha: post.eventoFecha ? isoADatetimeLocal(post.eventoFecha) : '', lugar: post.eventoLugar ?? '', aforo: post.eventoAforo ? String(post.eventoAforo) : '' }
    : eventoDraftVacio());
  const imagen = post ? post.imagenUrl : p.imagenUrl;
  const saleFuera = fuera && audiencia === 'TODAS';
  const puede = Boolean(texto.trim()) && !(evento.activo && !evento.fecha) && !p.subiendoImagen;

  function guardar() {
    if (!puede) return;
    const datos = eventoDraftAOpts(evento);
    if (post) {
      const { tipo: _tipo, ...delEvento } = datos;
      p.onEditar(post.id, texto.trim(), { audiencia, ...(post.tipo === 'EVENTO' ? delEvento : {}) });
    } else {
      p.onPublicar(texto.trim(), { ...datos, audiencia, imagenUrl: p.imagenUrl, visibleFuera: saleFuera });
    }
    onCerrar();
  }

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onCerrar(); }}>
      <DialogContent showCloseButton={false} className="flex max-h-[90vh] max-w-[920px] flex-col gap-0 overflow-hidden rounded-[var(--pn-radio-dialogo,1.5rem)] p-0">
        <div className="flex items-center justify-between border-b border-border px-5 py-3">
          <DialogTitle className="text-[14px] font-semibold">{post ? 'Editar publicación' : 'Crear publicación'}</DialogTitle>
          <Button variant="ghost" size="icon-sm" aria-label="Cerrar" onClick={onCerrar}><X /></Button>
        </div>
        <div className="grid min-h-0 flex-1 overflow-y-auto md:grid-cols-[1fr_320px]">
          <div className="space-y-4 p-5">
            <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={6} autoFocus aria-label="Texto de la publicación" placeholder="Comparte algo con tu comunidad…" className={cn(CAMPO, 'resize-y')} />
            {!post && (
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" nativeButton={false} render={<label />}>
                  <ImagePlus /> {p.imagenUrl ? 'Cambiar foto' : 'Foto'}
                  <input type="file" accept="image/*" className="sr-only" aria-label="Añadir una imagen a la publicación" onChange={(e) => { const f = e.target.files?.[0]; if (f) p.onElegirImagen(f); e.target.value = ''; }} />
                </Button>
                {p.imagenUrl && <Button variant="ghost" size="sm" onClick={p.onQuitarImagen}>Quitar foto</Button>}
                <Button variant="outline" size="sm" aria-pressed={evento.activo} onClick={() => setEvento((v) => ({ ...v, activo: !v.activo }))}>
                  <CalendarDays /> {evento.activo ? 'Quitar evento' : 'Evento'}
                </Button>
                {p.subiendoImagen && <span className="text-[12px] text-muted-foreground">Subiendo la foto…</span>}
              </div>
            )}
            {p.errorImagen && <p role="alert" className="text-[12px] text-destructive">{p.errorImagen}</p>}
            {evento.activo && (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-[12px] text-muted-foreground sm:col-span-2">Fecha y hora
                  <input type="datetime-local" value={evento.fecha} onChange={(e) => setEvento((v) => ({ ...v, fecha: e.target.value }))} className={CAMPO} />
                </label>
                <label className="text-[12px] text-muted-foreground">Lugar
                  <input value={evento.lugar} onChange={(e) => setEvento((v) => ({ ...v, lugar: e.target.value }))} className={CAMPO} />
                </label>
                <label className="text-[12px] text-muted-foreground">Aforo
                  <input type="number" min={1} value={evento.aforo} onChange={(e) => setEvento((v) => ({ ...v, aforo: e.target.value }))} className={CAMPO} />
                </label>
              </div>
            )}
            <label className="block text-[13px] font-semibold text-foreground">Quién lo ve
              <select value={audiencia} onChange={(e) => setAudiencia(e.target.value as DestinatariosCampana)} className={cn(CAMPO, 'mt-1.5 h-9 font-normal')}>
                {/* Un segmento que no está en la lista (una etiqueta) se conserva al editar. */}
                {!SEGMENTOS_AUDIENCIA.some((s) => s.id === audiencia) && <option value={audiencia}>{etiquetaSegmento(audiencia)}</option>}
                {SEGMENTOS_AUDIENCIA.map((s) => (
                  <option key={s.id} value={s.id}>{s.etiqueta}{p.recuento[s.id] === undefined ? '' : ` · ${p.recuento[s.id]}`}</option>
                ))}
              </select>
            </label>
            {CAPA_GLOBAL && !post && audiencia === 'TODAS' && (
              <div className="flex items-start justify-between gap-4 border-t border-border pt-4">
                <div>
                  <p id={`${id}-fuera`} className="text-[13px] font-semibold text-foreground">También en la app Tentare</p>
                  <p id={`${id}-que`} className="text-[12px] leading-relaxed text-muted-foreground">En tu ficha y para quien te siga, aunque no sea cliente. No pongas nombres ni caras sin permiso.</p>
                </div>
                <Interruptor on={fuera} onChange={setFuera} labelledBy={`${id}-fuera`} describedBy={`${id}-que`} />
              </div>
            )}
          </div>

          <div aria-label="Así se verá en el móvil" role="group" className="hidden justify-center border-l border-border bg-muted/50 p-4 md:flex">
            <div className="h-[500px] w-[260px] overflow-hidden rounded-[36px] border-[7px] border-foreground bg-card px-3.5 pt-8">
              <div className="flex items-center gap-2">
                {p.logo
                  // eslint-disable-next-line @next/next/no-img-element -- logo del estudio.
                  ? <img src={p.logo} alt="" className="size-8 rounded-full object-cover" />
                  : <span aria-hidden className="flex size-8 items-center justify-center rounded-full bg-muted text-[12px] font-semibold">{p.iniciales}</span>}
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold text-foreground">{p.nombreEstudio}</p>
                  <p className="text-[11px] text-muted-foreground">{post ? timeAgo(post.creadoEn) : 'ahora'}</p>
                </div>
              </div>
              {imagen && (
                // eslint-disable-next-line @next/next/no-img-element -- foto del bucket público del estudio.
                <img src={imagen} alt="" className="mt-3 h-36 w-full rounded-2xl object-cover" />
              )}
              {evento.activo && evento.fecha && (
                <p className="mt-3 text-[12px] font-semibold text-foreground">{[fechaEvento.format(new Date(evento.fecha)), evento.lugar].filter(Boolean).join(' · ')}</p>
              )}
              <p className="mt-3 line-clamp-[10] whitespace-pre-line break-words text-[13px] text-foreground">{texto || 'Lo que escribas aparecerá aquí.'}</p>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-border px-5 py-3">
          <p className="mr-auto text-[12px] text-muted-foreground">
            {post ? 'Guardar no vuelve a avisar a nadie.'
              : `Para ${p.recuento[audiencia] ?? '…'} clientes${saleFuera ? ' y quien te siga' : ''}. El aviso llega a quien los tenga activados.`}
          </p>
          <Button variant="outline" size="sm" onClick={onCerrar}>Cancelar</Button>
          <Button size="sm" disabled={!puede} onClick={guardar}>{post ? 'Guardar' : 'Publicar'}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
