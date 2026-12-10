'use client';

import { useState } from 'react';
import { idDeYouTube } from '@/lib/ondemand/enlaces';
import { MATERIALES, NIVELES, ZONAS, etiquetaAcceso, miniaturaYouTube } from '@/lib/ondemand/etiquetas';
import { guardarVideo, type BorradorVideo, type Coleccion } from '@/lib/ondemand/panel';
import { Formulario, Tarjeta, botonSuave, campo } from './piezas';

export function FormVideo({ studioId, inicial, colecciones, orden, onVolver, onGuardado, onBorrar, onColeccion }: {
  studioId: string; inicial: BorradorVideo; colecciones: Coleccion[]; orden: number;
  onVolver: () => void; onGuardado: () => void; onBorrar?: () => void; onColeccion: (c: Coleccion | null, aMedias: BorradorVideo) => void;
}) {
  const [v, setV] = useState(inicial);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const youtube = idDeYouTube(v.enlace);
  const coleccion = colecciones.find((c) => c.id === v.coleccionId) ?? null;
  const poner = (cambios: Partial<BorradorVideo>) => setV({ ...v, ...cambios });

  async function guardar() {
    setOcupado(true);
    const r = await guardarVideo(studioId, v, orden);
    setOcupado(false);
    if (!r.ok) { setError(r.error); return; }
    onGuardado();
  }

  return (
    <Formulario titulo={v.id ? v.titulo || 'Vídeo' : 'Nuevo vídeo'} onVolver={onVolver} onGuardar={() => void guardar()} ocupado={ocupado} error={error} onBorrar={onBorrar}
      principal={<>
        <Tarjeta>
          <label className="block text-sm font-medium">Título<input className={campo} value={v.titulo} maxLength={120} onChange={(e) => poner({ titulo: e.target.value })} placeholder="Cuello suelto" /></label>
          <label className="block text-sm font-medium">Descripción<textarea className={campo} rows={3} value={v.descripcion} maxLength={2000} onChange={(e) => poner({ descripcion: e.target.value })} placeholder="Qué se trabaja y para quién es" /></label>
        </Tarjeta>
        <Tarjeta titulo="Vídeo">
          <label className="block text-sm font-medium">Enlace de YouTube<input className={campo} value={v.enlace} onChange={(e) => poner({ enlace: e.target.value })} placeholder="https://youtu.be/…" /></label>
          {v.enlace.trim() !== '' && !youtube
            ? <p className="text-xs text-destructive">Ese enlace no parece de YouTube.</p>
            : <p className="text-xs text-muted-foreground">Súbelo a YouTube como «Oculto» y pega aquí el enlace. Quien tenga el enlace puede compartirlo.</p>}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {youtube && <img src={miniaturaYouTube(youtube)} alt="Miniatura del vídeo" className="aspect-video w-full rounded-lg bg-muted object-cover" />}
        </Tarjeta>
        <Tarjeta titulo="Detalles">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block text-sm font-medium">Duración (min)<input className={campo} inputMode="numeric" value={v.duracionMinutos} onChange={(e) => poner({ duracionMinutos: e.target.value })} /></label>
            <label className="block text-sm font-medium">Nivel<select className={campo} value={v.nivel} onChange={(e) => poner({ nivel: e.target.value })}>{NIVELES.map((n) => <option key={n.valor} value={n.valor}>{n.titulo}</option>)}</select></label>
            <label className="block text-sm font-medium">Material<select className={campo} value={v.material} onChange={(e) => poner({ material: e.target.value })}><option value="">Sin material</option>{MATERIALES.map((m) => <option key={m}>{m}</option>)}</select></label>
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Zonas del cuerpo">
            {ZONAS.map((z) => { const on = v.zonas.includes(z); return (
              <button key={z} type="button" aria-pressed={on} onClick={() => poner({ zonas: on ? v.zonas.filter((x) => x !== z) : [...v.zonas, z] })}
                className={`rounded-lg px-3 py-1 text-xs font-medium ${on ? 'bg-foreground text-background' : 'bg-muted'}`}>{z}</button>
            ); })}
          </div>
        </Tarjeta>
      </>}
      lateral={<>
        <Tarjeta titulo="Estado">
          <select className={campo} aria-label="Estado" value={v.publicado ? 'si' : 'no'} onChange={(e) => poner({ publicado: e.target.value === 'si' })}>
            <option value="si">Publicado</option><option value="no">Borrador</option>
          </select>
          {v.publicado && coleccion && !coleccion.publicada && <p className="text-xs text-muted-foreground">«{coleccion.titulo}» está en borrador: publícalo para que se vea.</p>}
        </Tarjeta>
        <Tarjeta titulo="Organización">
          <label className="block text-sm font-medium">Programa o colección
            <select className={campo} value={v.coleccionId} onChange={(e) => poner({ coleccionId: e.target.value })}>
              <option value="">Elige uno</option>
              {colecciones.map((c) => <option key={c.id} value={c.id}>{c.titulo}</option>)}
            </select>
          </label>
          <button type="button" className={botonSuave} onClick={() => onColeccion(null, v)}>Crear uno nuevo</button>
        </Tarjeta>
        <Tarjeta titulo="Quién lo ve">
          {coleccion ? <>
            <p className="text-sm">{etiquetaAcceso(coleccion.acceso, coleccion.plan_ids.length, 0)}</p>
            <button type="button" className="text-sm underline" onClick={() => onColeccion(coleccion, v)}>Cambiar en «{coleccion.titulo}»</button>
          </> : <p className="text-sm text-muted-foreground">Lo decide el programa o colección donde vaya.</p>}
        </Tarjeta>
      </>}
    />
  );
}
