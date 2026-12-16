'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Heart, Play } from 'lucide-react';
import { Interruptor } from '@/components/ui/interruptor';
import { Toast, useToast } from '@/components/ui/toast';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { useStudio } from '@/lib/studio-context';
import { duracionLegible, etiquetaAcceso, miniaturaYouTube } from '@/lib/ondemand/etiquetas';
import { activarOnDemand, borrarColeccion, borrarVideo, cargarClasesOnline, type BorradorVideo, type Coleccion, type Video } from '@/lib/ondemand/panel';
import { Directos } from './directos';
import { FormColeccion } from './form-coleccion';
import { FormVideo } from './form-video';
import { InformesOnDemand, pedirInforme } from './informes';
import { Etiqueta, Tarjeta, botonPrincipal, botonSuave } from './piezas';
import type { Informe } from '@/lib/ondemand/informes';

const VISTAS = [
  { vista: 'videos', href: '/ondemand', titulo: 'Vídeos' },
  { vista: 'programas', href: '/ondemand?vista=programas', titulo: 'Programas' },
  { vista: 'directos', href: '/ondemand?vista=directos', titulo: 'Directos' },
  { vista: 'informes', href: '/ondemand?vista=informes', titulo: 'Informes On Demand' },
];

type Abierto = { que: 'video'; borrador: BorradorVideo } | { que: 'coleccion'; id: string | null; volverA?: BorradorVideo } | { que: 'directo' } | null;

const borradorDe = (v: Video | null, coleccionId = ''): BorradorVideo => v
  ? { id: v.id, coleccionId: v.coleccion_id ?? '', publicado: v.activo !== false, enlace: v.youtube_id ? `https://youtu.be/${v.youtube_id}` : '', titulo: v.titulo,
      descripcion: v.descripcion ?? '', duracionMinutos: v.duracion_minutos ? String(v.duracion_minutos) : '', nivel: v.nivel ?? 'TODOS', material: v.material ?? '', zonas: v.zonas ?? [] }
  : { coleccionId, publicado: true, enlace: '', titulo: '', descripcion: '', duracionMinutos: '', nivel: 'TODOS', material: '', zonas: [] };

export function PantallaClasesOnline() {
  const { studio } = useStudio();
  const studioId = studio?.id ?? null;
  const pedida = useSearchParams().get('vista');
  const vista = VISTAS.find((v) => v.vista === pedida)?.vista ?? 'videos';
  const toast = useToast();
  const [cargado, setCargado] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);
  const [colecciones, setColecciones] = useState<Coleccion[]>([]);
  const [videos, setVideos] = useState<Video[]>([]);
  const [activo, setActivo] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  // Lo que está abierto pertenece a la vista en la que se abrió: al cambiar de vista en el menú, se cierra.
  const [abiertoEn, setAbiertoEn] = useState<{ vista: string; que: Abierto }>({ vista, que: null });
  const abierto = abiertoEn.vista === vista ? abiertoEn.que : null;
  const abrir = (que: Abierto) => setAbiertoEn({ vista, que });
  const [filtro, setFiltro] = useState<'todos' | 'publicados' | 'borradores'>('todos');
  const [busca, setBusca] = useState('');
  const [cifras, setCifras] = useState<Informe['videos']>([]);
  const [aBorrar, setABorrar] = useState<{ tipo: 'coleccion' | 'video'; id: string; nombre: string } | null>(null);

  const aplicar = useCallback((r: Awaited<ReturnType<typeof cargarClasesOnline>>) => {
    if (!r.ok) { setFallo(r.error); setCargado(true); return; }
    setFallo(null); setColecciones(r.datos.colecciones); setVideos(r.datos.videos); setActivo(r.datos.activo); setCargado(true);
  }, []);
  const recargar = useCallback(async () => {
    if (studioId) aplicar(await cargarClasesOnline(studioId));
  }, [studioId, aplicar]);
  useEffect(() => {
    if (!studioId) return;
    let vivo = true;
    void cargarClasesOnline(studioId).then((r) => { if (vivo) aplicar(r); });
    void pedirInforme(90).then((i) => { if (vivo && i) setCifras(i.videos); });
    return () => { vivo = false; };
  }, [studioId, aplicar]);

  async function cambiarActivo(valor: boolean) {
    if (!studioId) return;
    setOcupado(true);
    const r = await activarOnDemand(studioId, valor);
    setOcupado(false);
    if (!r.ok) { toast.showError(r.error); return; }
    setActivo(valor);
    toast.show(valor ? 'On Demand ya sale en la app de tus clientes' : 'On Demand ya no sale en la app');
  }

  async function confirmarBorrado() {
    if (!studioId || !aBorrar) return;
    const r = aBorrar.tipo === 'coleccion' ? await borrarColeccion(studioId, aBorrar.id) : await borrarVideo(studioId, aBorrar.id);
    setABorrar(null);
    if (!r.ok) { toast.showError(r.error); return; }
    toast.show('Borrado');
    abrir(null);
    await recargar();
  }

  const coleccionDe = (v: Video) => colecciones.find((c) => c.id === v.coleccion_id) ?? null;
  const seVe = (v: Video) => v.activo !== false && coleccionDe(v)?.publicada === true;
  const lista = videos.filter((v) => (filtro === 'todos' || (filtro === 'publicados') === seVe(v)) && v.titulo.toLowerCase().includes(busca.trim().toLowerCase()));
  const nuevoOrden = (coleccionId: string) => Math.max(0, ...videos.filter((v) => v.coleccion_id === coleccionId).map((v) => v.orden ?? 0)) + 1;

  let contenido;
  if (studioId && abierto?.que === 'video') {
    const b = abierto.borrador;
    contenido = (
      <FormVideo key={b.id ?? 'nuevo'} studioId={studioId} inicial={b} colecciones={colecciones} orden={nuevoOrden(b.coleccionId)}
        onVolver={() => abrir(null)} onGuardado={() => { toast.show('Vídeo guardado'); abrir(null); void recargar(); }}
        onBorrar={b.id ? () => setABorrar({ tipo: 'video', id: b.id!, nombre: b.titulo }) : undefined}
        onColeccion={(c, aMedias) => abrir({ que: 'coleccion', id: c?.id ?? null, volverA: aMedias })} />
    );
  } else if (studioId && abierto?.que === 'coleccion') {
    const c = colecciones.find((x) => x.id === abierto.id) ?? null;
    // Si se vino desde un vídeo a medio rellenar, se vuelve a él sin perder lo escrito.
    const volverA = abierto.volverA;
    const volver = (id?: string) => abrir(volverA ? { que: 'video', borrador: { ...volverA, coleccionId: id ?? volverA.coleccionId } } : null);
    contenido = (
      <FormColeccion key={c?.id ?? 'nueva'} studioId={studioId} coleccion={c} orden={colecciones.length}
        videos={videos.filter((v) => v.coleccion_id === c?.id)} onVolver={() => volver()} onCambio={() => void recargar()}
        onGuardado={(id) => {
          toast.show('Guardado');
          // Recién creado se queda abierto, para añadirle los vídeos.
          void recargar().then(() => (volverA ? volver(id) : abrir(c ? null : { que: 'coleccion', id })));
        }}
        onBorrar={c ? () => setABorrar({ tipo: 'coleccion', id: c.id, nombre: c.titulo }) : undefined}
        onVideo={(v) => abrir({ que: 'video', borrador: borradorDe(v, c?.id) })} />
    );
  } else if (vista === 'informes') {
    contenido = <InformesOnDemand />;
  } else {
    const titulo = VISTAS.find((v) => v.vista === vista)!.titulo;
    contenido = (
      <div className="space-y-4">
        {!(vista === 'directos' && abierto?.que === 'directo') && (
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="flex-1 text-xl font-semibold">{titulo}</h1>
            {vista === 'videos' && <button type="button" className={botonPrincipal} onClick={() => abrir({ que: 'video', borrador: borradorDe(null) })}>Añadir vídeo</button>}
            {vista === 'programas' && <button type="button" className={botonPrincipal} onClick={() => abrir({ que: 'coleccion', id: null })}>Nuevo programa</button>}
            {vista === 'directos' && <button type="button" className={botonPrincipal} onClick={() => abrir({ que: 'directo' })}>Nuevo directo</button>}
          </div>
        )}
        {fallo && <p role="alert" className="text-sm text-destructive">{fallo}</p>}

        {vista === 'videos' && <>
          <Tarjeta>
            <div className="flex items-start justify-between gap-4">
              <div>
                <p id="od-activo" className="text-sm font-medium">Mostrar «On Demand» en la app de tus clientes</p>
                <p className="mt-0.5 text-sm text-muted-foreground">Cada cliente ve solo lo que le toca según su plan.</p>
              </div>
              <Interruptor on={activo} onChange={(v) => void cambiarActivo(v)} labelledBy="od-activo" ocupado={ocupado} />
            </div>
          </Tarjeta>
          {cargado && !fallo && videos.length === 0 ? (
            <EmptyState icono={Play} titulo="Aún no tienes vídeos" descripcion="Pega el enlace de tu primer vídeo de YouTube y elige quién puede verlo." />
          ) : (
            <Tarjeta sinRelleno>
              <div className="flex flex-wrap items-center gap-1 border-b border-border p-2">
                {(['todos', 'publicados', 'borradores'] as const).map((f) => (
                  <button key={f} type="button" aria-pressed={filtro === f} onClick={() => setFiltro(f)} className={`rounded-lg px-3 py-1.5 text-sm capitalize ${filtro === f ? 'bg-muted font-medium' : 'text-muted-foreground'}`}>{f}</button>
                ))}
                <input aria-label="Buscar vídeo" placeholder="Buscar" value={busca} onChange={(e) => setBusca(e.target.value)} className="ml-auto w-40 rounded-lg border border-border bg-card px-3 py-1.5 text-sm" />
              </div>
              <div className="overflow-x-auto"><table className="w-full text-sm">
                <thead className="bg-muted/50 text-left text-xs text-muted-foreground"><tr>{['Vídeo', 'Estado', 'Programa', 'Quién lo ve', 'Duración', 'Reproducciones (90 días)', 'Me gusta'].map((t) => <th key={t} className="px-3 py-2 font-medium">{t}</th>)}</tr></thead>
                <tbody className="divide-y divide-border">{lista.map((v) => {
                  const c = coleccionDe(v);
                  const n = cifras.find((x) => x.id === v.id);
                  return (
                    <tr key={v.id} className="hover:bg-muted/40">
                      <td className="px-3 py-2"><button type="button" onClick={() => abrir({ que: 'video', borrador: borradorDe(v) })} className="flex items-center gap-3 text-left font-medium">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {v.youtube_id && <img src={miniaturaYouTube(v.youtube_id)} alt="" className="h-10 w-16 rounded-md object-cover" />}{v.titulo}</button></td>
                      <td className="px-3 py-2">{seVe(v) ? <Etiqueta tono="verde">Publicado</Etiqueta> : <Etiqueta tono="azul">Borrador</Etiqueta>}</td>
                      <td className="px-3 py-2">{c?.titulo ?? '—'}</td>
                      <td className="px-3 py-2">{c ? etiquetaAcceso(c.acceso, c.plan_ids.length, 0) : 'Nadie'}</td>
                      <td className="px-3 py-2">{duracionLegible(v.duracion_minutos) || '—'}</td>
                      <td className="px-3 py-2 tabular-nums">{n?.reproducciones ?? 0}</td>
                      <td className="px-3 py-2"><span className="flex items-center gap-1"><Heart className="size-3.5" aria-hidden />{n?.meGusta ?? 0}</span></td>
                    </tr>
                  );
                })}</tbody>
              </table></div>
              {cargado && lista.length === 0 && <p className="p-4 text-sm text-muted-foreground">Ningún vídeo con ese filtro.</p>}
            </Tarjeta>
          )}
        </>}

        {vista === 'programas' && (cargado && !fallo && colecciones.length === 0 ? (
          <EmptyState icono={Play} titulo="Aún no tienes programas" descripcion="Un programa agrupa vídeos en orden y decide quién puede verlos." />
        ) : (
          <Tarjeta sinRelleno>
            <ul className="divide-y divide-border">{colecciones.map((c) => {
              const n = videos.filter((v) => v.coleccion_id === c.id).length;
              return (
                <li key={c.id} className="flex items-center gap-3 p-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{c.titulo}</p>
                    <p className="text-xs text-muted-foreground">{c.tipo === 'PROGRAMA' ? 'Programa' : 'Colección'} · {n === 1 ? '1 vídeo' : `${n} vídeos`} · {etiquetaAcceso(c.acceso, c.plan_ids.length, 0)}</p>
                  </div>
                  {c.publicada ? <Etiqueta tono="verde">Publicado</Etiqueta> : <Etiqueta tono="azul">Borrador</Etiqueta>}
                  <button type="button" onClick={() => abrir({ que: 'coleccion', id: c.id })} className={botonSuave}>Editar</button>
                </li>
              );
            })}</ul>
          </Tarjeta>
        ))}

        {vista === 'directos' && studioId && <Directos studioId={studioId} nuevo={abierto?.que === 'directo'} onNuevo={(si) => abrir(si ? { que: 'directo' } : null)} mostrarOk={toast.show} mostrarError={toast.showError} />}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Con el menú lateral a sangre las vistas viven en el menú y estas pestañas se esconden. */}
      {!abierto && (
        <nav data-vistas-en-menu aria-label="Vistas de Clases online" className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl bg-muted p-1">
          {VISTAS.map((v) => <Link key={v.vista} href={v.href} aria-current={vista === v.vista ? 'page' : undefined} className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium ${vista === v.vista ? 'bg-card shadow-sm' : 'text-muted-foreground'}`}>{v.titulo}</Link>)}
        </nav>
      )}
      {contenido}
      <ConfirmDialog open={!!aBorrar} onOpenChange={(v) => { if (!v) setABorrar(null); }} destructivo titulo={`¿Borrar «${aBorrar?.nombre ?? ''}»?`}
        descripcion={aBorrar?.tipo === 'coleccion' ? 'Sus vídeos dejan de verse; no se borran de YouTube.' : 'Dejará de verse en la app. No se borra de YouTube.'}
        textoConfirmar="Borrar" onConfirm={() => void confirmarBorrado()} />
      {toast.message && <Toast message={toast.message} variant={toast.variant} onDismiss={toast.dismiss} />}
    </div>
  );
}
