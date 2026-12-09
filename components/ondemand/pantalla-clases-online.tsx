'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Play, Plus, Search, Trash2, X } from 'lucide-react';
import { PageHeader } from '@/components/ui/page-header';
import { Interruptor } from '@/components/ui/interruptor';
import { Toast, useToast } from '@/components/ui/toast';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DashboardSheet } from '@/components/ui/dashboard-sheet';
import { EmptyState } from '@/components/ui/empty-state';
import { useStudio } from '@/lib/studio-context';
import { idDeYouTube } from '@/lib/ondemand/enlaces';
import { DirectosPanel } from './directos-panel';
import { ACCESOS, MATERIALES, NIVELES, ZONAS, duracionLegible, etiquetaAcceso, miniaturaYouTube } from '@/lib/ondemand/etiquetas';
import {
  activarOnDemand, activarVideo, anadirVideo, borrarColeccion, borrarVideo, cargarAutorizadas, cargarClasesOnline,
  guardarColeccion, moverVideo, publicarColeccion, type BorradorColeccion, type BorradorVideo, type Coleccion, type Video,
} from '@/lib/ondemand/panel';

const VIDEO_VACIO: BorradorVideo = { enlace: '', titulo: '', descripcion: '', duracionMinutos: '', nivel: 'TODOS', material: '', zonas: [] };
const campo = 'w-full rounded-lg border border-border bg-background px-3 py-2 text-sm';

export function PantallaClasesOnline() {
  const { studio, planesTarifa, socios } = useStudio();
  const studioId = studio?.id ?? null;
  const toast = useToast();
  const [cargado, setCargado] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);
  const [colecciones, setColecciones] = useState<Coleccion[]>([]);
  const [videos, setVideos] = useState<Video[]>([]);
  const [activo, setActivo] = useState(false);
  const [editando, setEditando] = useState<BorradorColeccion | null>(null);
  const [personas, setPersonas] = useState<string[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [borrador, setBorrador] = useState<BorradorVideo>(VIDEO_VACIO);
  const [errorVideo, setErrorVideo] = useState<string | null>(null);
  const [busca, setBusca] = useState('');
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
    return () => { vivo = false; };
  }, [studioId, aplicar]);

  const videosDe = useCallback((id: string) => videos.filter((v) => v.coleccion_id === id), [videos]);
  const nombrePlanes = useMemo(() => planesTarifa.filter((p) => p.tipo !== 'PUNTUAL'), [planesTarifa]);
  const actual = editando?.id ? colecciones.find((c) => c.id === editando.id) ?? null : null;
  const enColeccion = actual ? videosDe(actual.id) : [];

  const avisar = (r: { ok: boolean; error?: string }, ok: string) => {
    if (r.ok) toast.show(ok); else toast.showError(r.error ?? 'No se ha guardado.');
    return r.ok;
  };

  async function cambiarActivo(valor: boolean) {
    if (!studioId) return;
    setOcupado(true);
    const r = await activarOnDemand(studioId, valor);
    setOcupado(false);
    if (avisar(r.ok ? r : { ok: false, error: r.error }, valor ? 'On Demand ya sale en la app de tus alumnas' : 'On Demand ya no sale en la app')) setActivo(valor);
  }

  async function abrir(c: Coleccion | null) {
    setBorrador(VIDEO_VACIO); setErrorVideo(null); setBusca('');
    if (!c) { setEditando({ tipo: 'COLECCION', titulo: '', descripcion: '', acceso: 'CUOTA', planIds: [] }); setPersonas([]); return; }
    setEditando({ id: c.id, tipo: c.tipo, titulo: c.titulo, descripcion: c.descripcion ?? '', acceso: c.acceso, planIds: c.plan_ids });
    setPersonas(c.acceso === 'PERSONAS' ? await cargarAutorizadas(c.id) : []);
  }

  async function guardar() {
    if (!studioId || !editando) return;
    setOcupado(true);
    const r = await guardarColeccion(studioId, editando, personas, colecciones.length);
    setOcupado(false);
    if (!r.ok) { toast.showError(r.error); return; }
    toast.show('Guardado');
    setEditando({ ...editando, id: r.datos });
    await recargar();
  }

  async function publicar(c: Coleccion, valor: boolean) {
    if (!studioId) return;
    if (valor && videosDe(c.id).filter((v) => v.activo).length === 0) { toast.showError('Añade al menos un vídeo antes de publicarla.'); return; }
    const r = await publicarColeccion(studioId, c.id, valor);
    if (avisar(r.ok ? r : { ok: false, error: r.error }, valor ? 'Publicada: ya la ven tus alumnas' : 'Vuelve a ser un borrador')) await recargar();
  }

  async function nuevoVideo() {
    if (!studioId || !actual) return;
    setOcupado(true);
    const orden = Math.max(0, ...enColeccion.map((v) => v.orden ?? 0)) + 1;
    const r = await anadirVideo(studioId, actual.id, borrador, orden);
    setOcupado(false);
    if (!r.ok) { setErrorVideo(r.error); return; }
    setErrorVideo(null); setBorrador(VIDEO_VACIO); toast.show('Vídeo añadido'); await recargar();
  }

  async function mover(i: number, delta: -1 | 1) {
    const a = enColeccion[i], b = enColeccion[i + delta];
    if (!studioId || !a || !b) return;
    const r = await moverVideo(studioId, a, b);
    if (!r.ok) toast.showError(r.error); await recargar();
  }

  async function confirmarBorrado() {
    if (!studioId || !aBorrar) return;
    const r = aBorrar.tipo === 'coleccion' ? await borrarColeccion(studioId, aBorrar.id) : await borrarVideo(studioId, aBorrar.id);
    setABorrar(null);
    if (!r.ok) { toast.showError(r.error); return; }
    toast.show('Borrado');
    if (aBorrar.tipo === 'coleccion') setEditando(null);
    await recargar();
  }

  const candidatas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    if (q.length < 2) return [];
    return socios.filter((s) => !personas.includes(s.id) && `${s.nombre} ${s.apellidos}`.toLowerCase().includes(q)).slice(0, 6);
  }, [busca, socios, personas]);
  const enlaceOk = borrador.enlace.trim() === '' || idDeYouTube(borrador.enlace) !== null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Clases online"
        description="Tus vídeos y tus clases en directo, dentro de la app de tus alumnas. Los vídeos se alojan en YouTube, sin coste."
        actions={<button type="button" onClick={() => void abrir(null)} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"><Plus className="size-4" aria-hidden />Nueva colección</button>}
      />

      <div className="flex items-start justify-between gap-4 rounded-xl border border-border p-4">
        <div>
          <p id="od-activo" className="text-sm font-medium">Mostrar «On Demand» en la app de las alumnas</p>
          <p className="mt-1 text-sm text-muted-foreground">Cada alumna ve solo lo que le toca según su plan. Lo que esté en borrador no lo ve nadie.</p>
        </div>
        <Interruptor on={activo} onChange={(v) => void cambiarActivo(v)} labelledBy="od-activo" ocupado={ocupado} />
      </div>

      {fallo && <p role="alert" className="text-sm text-destructive">{fallo}</p>}
      {cargado && !fallo && colecciones.length === 0 && (
        <EmptyState icono={Play} titulo="Aún no tienes colecciones" descripcion="Crea la primera, pega los enlaces de tus vídeos de YouTube y elige quién puede verla." />
      )}

      <ul className="divide-y divide-border rounded-xl border border-border">
        {colecciones.map((c) => {
          const n = videosDe(c.id).length;
          return (
            <li key={c.id} className="flex items-center gap-4 p-4">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{c.titulo}</p>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  {c.tipo === 'PROGRAMA' ? 'Programa' : 'Colección'} · {n === 1 ? '1 vídeo' : `${n} vídeos`} · {etiquetaAcceso(c.acceso, c.plan_ids.length, 0)}
                </p>
              </div>
              <span className="text-sm text-muted-foreground" id={`od-pub-${c.id}`}>{c.publicada ? 'Publicada' : 'Borrador'}</span>
              <Interruptor on={c.publicada} onChange={(v) => void publicar(c, v)} labelledBy={`od-pub-${c.id}`} />
              <button type="button" onClick={() => void abrir(c)} className="rounded-lg border border-border px-3 py-1.5 text-sm">Editar</button>
            </li>
          );
        })}
      </ul>

      {studioId && <DirectosPanel studioId={studioId} mostrarError={toast.showError} mostrarOk={toast.show} />}

      <DashboardSheet open={!!editando} onClose={() => setEditando(null)} label={editando?.id ? 'Editar colección' : 'Nueva colección'}
        sheetClassName="bg-card rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-2xl">
        {editando && (
          <div className="space-y-6 p-6">
            <div className="flex items-start justify-between">
              <h2 className="text-lg font-semibold">{editando.id ? 'Editar colección' : 'Nueva colección'}</h2>
              <button type="button" aria-label="Cerrar" onClick={() => setEditando(null)}><X className="size-5" aria-hidden /></button>
            </div>

            <div className="space-y-3">
              <label className="block text-sm font-medium">Nombre
                <input className={`${campo} mt-1`} value={editando.titulo} onChange={(e) => setEditando({ ...editando, titulo: e.target.value })} maxLength={120} placeholder="Espalda sana" />
              </label>
              <label className="block text-sm font-medium">Descripción (opcional)
                <textarea className={`${campo} mt-1`} rows={2} value={editando.descripcion} onChange={(e) => setEditando({ ...editando, descripcion: e.target.value })} maxLength={2000} />
              </label>
              <fieldset>
                <legend className="text-sm font-medium">Tipo</legend>
                <div className="mt-1 flex gap-4 text-sm">
                  {([['COLECCION', 'Colección (en cualquier orden)'], ['PROGRAMA', 'Programa (clases en orden)']] as const).map(([v, t]) => (
                    <label key={v} className="flex items-center gap-2"><input type="radio" name="od-tipo" checked={editando.tipo === v} onChange={() => setEditando({ ...editando, tipo: v })} />{t}</label>
                  ))}
                </div>
              </fieldset>
              <fieldset>
                <legend className="text-sm font-medium">¿Quién puede verla?</legend>
                <div className="mt-1 space-y-2">
                  {ACCESOS.map((a) => (
                    <label key={a.valor} className="flex items-start gap-2 text-sm">
                      <input type="radio" name="od-acceso" className="mt-1" checked={editando.acceso === a.valor} onChange={() => setEditando({ ...editando, acceso: a.valor })} />
                      <span><span className="font-medium">{a.titulo}</span><span className="block text-muted-foreground">{a.detalle}</span></span>
                    </label>
                  ))}
                </div>
              </fieldset>
              {editando.acceso === 'PLANES' && (
                <div className="space-y-1 rounded-lg border border-border p-3">
                  {nombrePlanes.length === 0 && <p className="text-sm text-muted-foreground">Aún no tienes planes ni bonos.</p>}
                  {nombrePlanes.map((p) => (
                    <label key={p.id} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={editando.planIds.includes(p.id)}
                        onChange={(e) => setEditando({ ...editando, planIds: e.target.checked ? [...editando.planIds, p.id] : editando.planIds.filter((x) => x !== p.id) })} />
                      {p.nombre}
                    </label>
                  ))}
                </div>
              )}
              {editando.acceso === 'PERSONAS' && (
                <div className="space-y-2 rounded-lg border border-border p-3">
                  <div className="relative"><Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" aria-hidden />
                    <input className={`${campo} pl-9`} placeholder="Busca una alumna" aria-label="Buscar alumna" value={busca} onChange={(e) => setBusca(e.target.value)} /></div>
                  {candidatas.map((s) => (
                    <button key={s.id} type="button" className="block w-full rounded-md px-2 py-1 text-left text-sm hover:bg-muted" onClick={() => { setPersonas([...personas, s.id]); setBusca(''); }}>{s.nombre} {s.apellidos}</button>
                  ))}
                  <ul className="flex flex-wrap gap-2">
                    {personas.map((id) => { const s = socios.find((x) => x.id === id); return (
                      <li key={id} className="flex items-center gap-1 rounded-full bg-muted px-3 py-1 text-sm">{s ? `${s.nombre} ${s.apellidos}` : 'Alumna'}
                        <button type="button" aria-label="Quitar" onClick={() => setPersonas(personas.filter((x) => x !== id))}><X className="size-3" aria-hidden /></button></li>
                    ); })}
                  </ul>
                </div>
              )}
              <div className="flex items-center justify-between pt-1">
                {editando.id ? <button type="button" onClick={() => setABorrar({ tipo: 'coleccion', id: editando.id!, nombre: editando.titulo })} className="text-sm text-destructive">Borrar colección</button> : <span />}
                <button type="button" disabled={ocupado} onClick={() => void guardar()} className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50">{editando.id ? 'Guardar cambios' : 'Crear y añadir vídeos'}</button>
              </div>
            </div>

            {actual && (
              <div className="space-y-3 border-t border-border pt-5">
                <h3 className="font-medium">Vídeos</h3>
                <ul className="space-y-2">
                  {enColeccion.map((v, i) => (
                    <li key={v.id} className="flex items-center gap-3">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {v.youtube_id && <img src={miniaturaYouTube(v.youtube_id)} alt="" className="h-12 w-20 rounded-md object-cover" />}
                      <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{v.titulo}</p><p className="text-xs text-muted-foreground">{[duracionLegible(v.duracion_minutos), v.material].filter(Boolean).join(' · ')}</p></div>
                      <button type="button" aria-label="Subir" disabled={i === 0} onClick={() => void mover(i, -1)}><ArrowUp className="size-4" aria-hidden /></button>
                      <button type="button" aria-label="Bajar" disabled={i === enColeccion.length - 1} onClick={() => void mover(i, 1)}><ArrowDown className="size-4" aria-hidden /></button>
                      <Interruptor on={v.activo !== false} ariaLabel={`Mostrar ${v.titulo}`} onChange={(val) => { if (studioId) void activarVideo(studioId, v.id, val).then((r) => { if (!r.ok) toast.showError(r.error); return recargar(); }); }} />
                      <button type="button" aria-label={`Borrar ${v.titulo}`} onClick={() => setABorrar({ tipo: 'video', id: v.id, nombre: v.titulo })}><Trash2 className="size-4 text-destructive" aria-hidden /></button>
                    </li>
                  ))}
                </ul>
                <div className="space-y-2 rounded-lg border border-dashed border-border p-3">
                  <p className="text-sm font-medium">Añadir un vídeo</p>
                  <input className={campo} placeholder="Pega el enlace de YouTube" aria-label="Enlace de YouTube" value={borrador.enlace} onChange={(e) => setBorrador({ ...borrador, enlace: e.target.value })} />
                  {!enlaceOk && <p className="text-xs text-destructive">Ese enlace no parece de YouTube.</p>}
                  <input className={campo} placeholder="Título" aria-label="Título del vídeo" value={borrador.titulo} onChange={(e) => setBorrador({ ...borrador, titulo: e.target.value })} />
                  <div className="grid grid-cols-3 gap-2">
                    <input className={campo} placeholder="Minutos" inputMode="numeric" aria-label="Duración en minutos" value={borrador.duracionMinutos} onChange={(e) => setBorrador({ ...borrador, duracionMinutos: e.target.value })} />
                    <select className={campo} aria-label="Nivel" value={borrador.nivel} onChange={(e) => setBorrador({ ...borrador, nivel: e.target.value })}>{NIVELES.map((n) => <option key={n.valor} value={n.valor}>{n.titulo}</option>)}</select>
                    <select className={campo} aria-label="Material" value={borrador.material} onChange={(e) => setBorrador({ ...borrador, material: e.target.value })}><option value="">Material</option>{MATERIALES.map((m) => <option key={m}>{m}</option>)}</select>
                  </div>
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Zonas del cuerpo">
                    {ZONAS.map((z) => { const on = borrador.zonas.includes(z); return (
                      <button key={z} type="button" aria-pressed={on} onClick={() => setBorrador({ ...borrador, zonas: on ? borrador.zonas.filter((x) => x !== z) : [...borrador.zonas, z] })}
                        className={`rounded-full px-3 py-1 text-xs ${on ? 'bg-foreground text-background' : 'bg-muted'}`}>{z}</button>
                    ); })}
                  </div>
                  {errorVideo && <p role="alert" className="text-sm text-destructive">{errorVideo}</p>}
                  <button type="button" disabled={ocupado || !enlaceOk} onClick={() => void nuevoVideo()} className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50">Añadir vídeo</button>
                  <p className="text-xs text-muted-foreground">Un vídeo «No listado» de YouTube no sale en buscadores, pero quien tenga el enlace puede compartirlo.</p>
                </div>
              </div>
            )}
          </div>
        )}
      </DashboardSheet>

      <ConfirmDialog open={!!aBorrar} onOpenChange={(v) => { if (!v) setABorrar(null); }} destructivo titulo={`¿Borrar «${aBorrar?.nombre ?? ''}»?`}
        descripcion={aBorrar?.tipo === 'coleccion' ? 'Sus vídeos dejan de verse; no se borran de YouTube.' : 'Dejará de verse en la app. No se borra de YouTube.'}
        textoConfirmar="Borrar" onConfirm={() => void confirmarBorrado()} />
      {toast.message && <Toast message={toast.message} variant={toast.variant} onDismiss={toast.dismiss} />}
    </div>
  );
}
