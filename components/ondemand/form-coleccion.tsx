'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { useStudio } from '@/lib/studio-context';
import { ACCESOS, duracionLegible, miniaturaYouTube } from '@/lib/ondemand/etiquetas';
import { cargarAutorizadas, guardarColeccion, moverVideo, publicarColeccion, type BorradorColeccion, type Coleccion, type Video } from '@/lib/ondemand/panel';
import { Formulario, Tarjeta, botonSuave, campo } from './piezas';

export function FormColeccion({ studioId, coleccion, videos, orden, onVolver, onGuardado, onBorrar, onVideo, onCambio }: {
  studioId: string; coleccion: Coleccion | null; videos: Video[]; orden: number;
  onVolver: () => void; onGuardado: (id: string) => void; onBorrar?: () => void; onVideo: (v: Video | null) => void; onCambio: () => void;
}) {
  const { planesTarifa, socios } = useStudio();
  const [c, setC] = useState<BorradorColeccion>(() => coleccion
    ? { id: coleccion.id, tipo: coleccion.tipo, titulo: coleccion.titulo, descripcion: coleccion.descripcion ?? '', acceso: coleccion.acceso, planIds: coleccion.plan_ids }
    : { tipo: 'PROGRAMA', titulo: '', descripcion: '', acceso: 'CUOTA', planIds: [] });
  const [publicada, setPublicada] = useState(coleccion?.publicada ?? false);
  const [personas, setPersonas] = useState<string[]>([]);
  const [busca, setBusca] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const poner = (cambios: Partial<BorradorColeccion>) => setC({ ...c, ...cambios });

  useEffect(() => {
    if (coleccion?.acceso === 'PERSONAS') void cargarAutorizadas(coleccion.id).then(setPersonas);
  }, [coleccion?.id, coleccion?.acceso]);

  const planes = useMemo(() => planesTarifa.filter((p) => p.tipo !== 'PUNTUAL'), [planesTarifa]);
  const candidatos = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return q.length < 2 ? [] : socios.filter((s) => !personas.includes(s.id) && `${s.nombre} ${s.apellidos}`.toLowerCase().includes(q)).slice(0, 6);
  }, [busca, socios, personas]);

  async function guardar() {
    if (publicada && !videos.some((v) => v.activo !== false)) { setError('Añade al menos un vídeo publicado antes de publicarlo. Guárdalo como borrador.'); return; }
    setOcupado(true);
    const r = await guardarColeccion(studioId, c, personas, orden);
    if (!r.ok) { setOcupado(false); setError(r.error); return; }
    if (publicada !== (coleccion?.publicada ?? false)) {
      const p = await publicarColeccion(studioId, r.datos, publicada);
      if (!p.ok) { setOcupado(false); setError(p.error); return; }
    }
    setOcupado(false);
    onGuardado(r.datos);
  }

  async function mover(i: number, delta: -1 | 1) {
    const a = videos[i], b = videos[i + delta];
    if (!a || !b) return;
    const r = await moverVideo(studioId, a, b);
    if (!r.ok) setError(r.error);
    onCambio();
  }

  return (
    <Formulario titulo={coleccion ? coleccion.titulo : 'Nuevo programa'} onVolver={onVolver} onGuardar={() => void guardar()} ocupado={ocupado} error={error} onBorrar={onBorrar}
      principal={<>
        <Tarjeta>
          <label className="block text-sm font-medium">Nombre<input className={campo} value={c.titulo} maxLength={120} onChange={(e) => poner({ titulo: e.target.value })} placeholder="Espalda sana" /></label>
          <label className="block text-sm font-medium">Descripción<textarea className={campo} rows={3} value={c.descripcion} maxLength={2000} onChange={(e) => poner({ descripcion: e.target.value })} /></label>
          <fieldset className="flex flex-wrap gap-4 text-sm">
            <legend className="mb-1 font-medium">Tipo</legend>
            {([['PROGRAMA', 'Programa (clases en orden)'], ['COLECCION', 'Colección (en cualquier orden)']] as const).map(([valor, texto]) => (
              <label key={valor} className="flex items-center gap-2"><input type="radio" name="od-tipo" checked={c.tipo === valor} onChange={() => poner({ tipo: valor })} />{texto}</label>
            ))}
          </fieldset>
        </Tarjeta>
        <Tarjeta titulo="Vídeos">
          {!coleccion ? <p className="text-sm text-muted-foreground">Guarda primero y después añade los vídeos.</p> : <>
            <ol className="divide-y divide-border">
              {videos.map((v, i) => (
                <li key={v.id} className="flex items-center gap-3 py-2">
                  <span className="w-4 text-xs text-muted-foreground">{i + 1}</span>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {v.youtube_id && <img src={miniaturaYouTube(v.youtube_id)} alt="" className="h-10 w-16 rounded-md object-cover" />}
                  <button type="button" onClick={() => onVideo(v)} className="min-w-0 flex-1 text-left">
                    <span className="block truncate text-sm font-medium">{v.titulo}</span>
                    <span className="text-xs text-muted-foreground">{[duracionLegible(v.duracion_minutos), v.activo === false ? 'Borrador' : null].filter(Boolean).join(' · ')}</span>
                  </button>
                  <button type="button" aria-label={`Subir ${v.titulo}`} disabled={i === 0} onClick={() => void mover(i, -1)} className="disabled:opacity-30"><ArrowUp className="size-4" aria-hidden /></button>
                  <button type="button" aria-label={`Bajar ${v.titulo}`} disabled={i === videos.length - 1} onClick={() => void mover(i, 1)} className="disabled:opacity-30"><ArrowDown className="size-4" aria-hidden /></button>
                </li>
              ))}
            </ol>
            <button type="button" className={botonSuave} onClick={() => onVideo(null)}>Añadir vídeo</button>
          </>}
        </Tarjeta>
      </>}
      lateral={<>
        <Tarjeta titulo="Estado">
          <select className={campo} aria-label="Estado" value={publicada ? 'si' : 'no'} onChange={(e) => setPublicada(e.target.value === 'si')}>
            <option value="si">Publicado</option><option value="no">Borrador</option>
          </select>
        </Tarjeta>
        <Tarjeta titulo="Quién lo ve">
          {ACCESOS.map((a) => (
            <label key={a.valor} className="flex items-start gap-2 text-sm">
              <input type="radio" name="od-acceso" className="mt-1" checked={c.acceso === a.valor} onChange={() => poner({ acceso: a.valor })} />
              <span><span className="font-medium">{a.titulo}</span><span className="block text-xs text-muted-foreground">{a.detalle}</span></span>
            </label>
          ))}
          {c.acceso === 'PLANES' && (
            <div className="space-y-1 border-t border-border pt-3">
              {planes.length === 0 && <p className="text-sm text-muted-foreground">Aún no tienes planes ni bonos.</p>}
              {planes.map((p) => (
                <label key={p.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={c.planIds.includes(p.id)} onChange={(e) => poner({ planIds: e.target.checked ? [...c.planIds, p.id] : c.planIds.filter((x) => x !== p.id) })} />{p.nombre}
                </label>
              ))}
            </div>
          )}
          {c.acceso === 'PERSONAS' && (
            <div className="space-y-2 border-t border-border pt-3">
              <input className={campo} placeholder="Busca un cliente" aria-label="Buscar cliente" value={busca} onChange={(e) => setBusca(e.target.value)} />
              {candidatos.map((s) => (
                <button key={s.id} type="button" className="max-md:min-h-11 block w-full rounded-md px-2 py-1 text-left text-sm hover:bg-muted" onClick={() => { setPersonas([...personas, s.id]); setBusca(''); }}>{s.nombre} {s.apellidos}</button>
              ))}
              <ul className="flex flex-wrap gap-2">
                {personas.map((id) => { const s = socios.find((x) => x.id === id); return (
                  <li key={id} className="flex items-center gap-1 rounded-lg bg-muted px-2 py-1 text-sm">{s ? `${s.nombre} ${s.apellidos}` : 'Cliente'}
                    <button type="button" aria-label="Quitar" onClick={() => setPersonas(personas.filter((x) => x !== id))}><X className="size-3" aria-hidden /></button></li>
                ); })}
              </ul>
            </div>
          )}
        </Tarjeta>
      </>}
    />
  );
}
