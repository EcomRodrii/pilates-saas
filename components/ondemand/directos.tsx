'use client';

import { useCallback, useEffect, useState } from 'react';
import { cambiarMinutosAntes, cargarDirectos, guardarDirecto, quitarDirecto, type ClaseConDirecto } from '@/lib/ondemand/panel';
import { cuandoEstudio } from '@/lib/utils';
import { Etiqueta, Formulario, Tarjeta, botonPrincipal, campo } from './piezas';

const PLATAFORMAS = [
  { nombre: 'YouTube Live', ejemplo: 'https://youtube.com/live/…' },
  { nombre: 'Google Meet', ejemplo: 'https://meet.google.com/…' },
  { nombre: 'Zoom', ejemplo: 'https://zoom.us/j/…' },
];

/** El enlace de una clase del calendario: la lista de las próximas y el formulario para poner uno. */
export function Directos({ studioId, nuevo, onNuevo, mostrarOk, mostrarError }: {
  studioId: string; nuevo: boolean; onNuevo: (abrir: boolean) => void; mostrarOk: (m: string) => void; mostrarError: (m: string) => void;
}) {
  const [clases, setClases] = useState<ClaseConDirecto[] | null>(null);
  const [minutos, setMinutos] = useState('10');
  const [fallo, setFallo] = useState<string | null>(null);
  const [sesionId, setSesionId] = useState('');
  const [enlace, setEnlace] = useState('');
  const [plataforma, setPlataforma] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const aplicar = useCallback((r: Awaited<ReturnType<typeof cargarDirectos>>) => {
    if (!r.ok) { setFallo(r.error); setClases([]); return; }
    setClases(r.datos.clases); setMinutos(String(r.datos.minutosAntes)); setFallo(null);
  }, []);
  useEffect(() => {
    let vivo = true;
    void cargarDirectos(studioId).then((r) => { if (vivo) aplicar(r); });
    return () => { vivo = false; };
  }, [studioId, aplicar]);

  const editar = (c: ClaseConDirecto) => { setSesionId(c.id); setEnlace(c.url ?? ''); setError(null); onNuevo(true); };
  const cerrar = () => { setSesionId(''); setEnlace(''); setError(null); onNuevo(false); };

  async function guardar() {
    if (!sesionId) { setError('Elige la clase.'); return; }
    setOcupado(true);
    const m = await cambiarMinutosAntes(studioId, Number(minutos));
    const r = m.ok ? await guardarDirecto(studioId, sesionId, enlace) : m;
    setOcupado(false);
    if (!r.ok) { setError(r.error); return; }
    mostrarOk('Directo guardado');
    cerrar();
    aplicar(await cargarDirectos(studioId));
  }

  async function quitar(id: string) {
    const r = await quitarDirecto(studioId, id);
    if (!r.ok) { mostrarError(r.error); return; }
    mostrarOk('Enlace quitado');
    aplicar(await cargarDirectos(studioId));
  }

  if (nuevo) {
    return (
      <Formulario titulo="Nuevo directo" onVolver={cerrar} onGuardar={() => void guardar()} ocupado={ocupado} error={error}
        principal={<>
          <Tarjeta titulo="¿En qué clase?">
            <select className={campo} aria-label="Clase" value={sesionId} onChange={(e) => { setSesionId(e.target.value); setEnlace(clases?.find((c) => c.id === e.target.value)?.url ?? ''); }}>
              <option value="">Elige una clase</option>
              {(clases ?? []).map((c) => <option key={c.id} value={c.id}>{c.titulo} · {cuandoEstudio(new Date(c.inicio))}</option>)}
            </select>
            <p className="text-xs text-muted-foreground">Se elige una clase de tu calendario. Las plazas y las reservas son las de esa clase.</p>
          </Tarjeta>
          <Tarjeta titulo="Dónde se emite">
            <div className="flex flex-wrap gap-2">
              {PLATAFORMAS.map((p, i) => (
                <button key={p.nombre} type="button" aria-pressed={plataforma === i} onClick={() => setPlataforma(i)}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium ${plataforma === i ? 'bg-foreground text-background' : 'bg-muted'}`}>{p.nombre}</button>
              ))}
            </div>
            <label className="block text-sm font-medium">Enlace<input className={campo} value={enlace} onChange={(e) => setEnlace(e.target.value)} placeholder={PLATAFORMAS[plataforma].ejemplo} /></label>
          </Tarjeta>
        </>}
        lateral={<>
          <Tarjeta titulo="Entrada">
            <label className="block text-sm font-medium">Abrir la entrada (minutos antes)<input className={campo} inputMode="numeric" value={minutos} onChange={(e) => setMinutos(e.target.value)} /></label>
            <p className="text-xs text-muted-foreground">Vale para todos tus directos.</p>
          </Tarjeta>
          <Tarjeta titulo="Quién entra"><p className="text-sm text-muted-foreground">Solo quien tenga plaza confirmada en la clase.</p></Tarjeta>
        </>}
      />
    );
  }

  return (
    <Tarjeta sinRelleno>
      {fallo && <p role="alert" className="p-4 text-sm text-destructive">{fallo}</p>}
      {clases?.length === 0 && !fallo && <p className="p-4 text-sm text-muted-foreground">No tienes clases en las próximas tres semanas.</p>}
      <ul className="divide-y divide-border">
        {(clases ?? []).map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
            <span className="min-w-0 flex-1"><b className="font-medium">{c.titulo}</b> · {cuandoEstudio(new Date(c.inicio))}</span>
            {c.url ? <Etiqueta tono="verde">Con directo</Etiqueta> : <Etiqueta>Presencial</Etiqueta>}
            {c.url && <button type="button" onClick={() => void quitar(c.id)} className="text-sm text-destructive">Quitar</button>}
            <button type="button" onClick={() => editar(c)} className={c.url ? 'text-sm underline' : botonPrincipal}>{c.url ? 'Cambiar enlace' : 'Poner directo'}</button>
          </li>
        ))}
      </ul>
    </Tarjeta>
  );
}
