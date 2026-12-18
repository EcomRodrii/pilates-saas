'use client';

// Apellidos y foto de «Información personal». Los dos viven en la ficha de cada
// estudio (`socios`), así que hay un bloque por estudio y se guarda por las mismas
// rutas que «Datos personales» del portal.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera } from 'lucide-react';
import { portalAuthHeader } from '@/lib/student/api-publica';
import { guardarDatos } from '@/lib/student/perfil-y-avisos';
import { quitarFoto, subirFoto } from '@/lib/student/foto-perfil';
import { fondo } from './foto';

type Ficha = { studioId: string; slug: string; estudio: string; apellidos: string; foto: string | null };
type Mensaje = { tipo: 'ok' | 'error'; texto: string } | null;

function UnaFicha({ ficha, conEstudio }: { ficha: Ficha; conEstudio: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [foto, setFoto] = useState(ficha.foto);
  const [guardados, setGuardados] = useState(ficha.apellidos);
  const [apellidos, setApellidos] = useState(ficha.apellidos);
  const [ocupada, setOcupada] = useState(false);
  const [mensaje, setMensaje] = useState<Mensaje>(null);

  const hacer = async (accion: () => Promise<{ ok: boolean; error?: string }>, bien: string) => {
    if (ocupada) return;
    setMensaje(null); setOcupada(true);
    const r = await accion();
    setOcupada(false);
    setMensaje(r.ok ? { tipo: 'ok', texto: bien } : { tipo: 'error', texto: r.error ?? 'No se ha podido guardar. Inténtalo de nuevo.' });
  };
  const elegir = (file: File | undefined) => {
    if (!file) return;
    void hacer(async () => {
      const r = await subirFoto(ficha.studioId, file);
      if (r.ok) setFoto(r.url);
      return r;
    }, 'Foto guardada');
  };
  const quitar = () => void hacer(async () => {
    const r = await quitarFoto(ficha.studioId);
    if (r.ok) setFoto(null);
    return r;
  }, 'Foto quitada');
  const guardar = () => void hacer(async () => {
    const a = apellidos.trim();
    const r = await guardarDatos(ficha.studioId, ficha.slug, { apellidos: a });
    if (r.ok) { setGuardados(a); setApellidos(a); }
    return r;
  }, 'Apellidos guardados');

  return (
    <form noValidate className="gl-datos gl-ficha-datos" aria-label={`Tu perfil en ${ficha.estudio}`} onSubmit={(e) => { e.preventDefault(); guardar(); }}>
      {conEstudio && <h2>{ficha.estudio}</h2>}
      <button type="button" className="gl-foto" disabled={ocupada} onClick={() => input.current?.click()} aria-label={foto ? 'Cambiar tu foto' : 'Añadir una foto'} style={foto ? fondo(foto) : undefined}>
        <Camera size={foto ? 16 : 26} aria-hidden data-con-foto={foto ? '' : undefined} />
      </button>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { elegir(e.target.files?.[0]); e.target.value = ''; }} />
      <button type="button" className="gl-editar-foto" disabled={ocupada} onClick={() => input.current?.click()} aria-hidden tabIndex={-1}>{foto ? 'Editar foto' : 'Añadir foto'}</button>
      {foto && <button type="button" className="gl-enlace gl-suave" disabled={ocupada} onClick={quitar}>Quitar la foto</button>}
      <label className="gl-dato">
        <span>Apellidos</span>
        <input autoComplete="family-name" maxLength={120} value={apellidos} onChange={(e) => { setApellidos(e.target.value); setMensaje(null); }} />
      </label>
      {mensaje && <p role={mensaje.tipo === 'error' ? 'alert' : 'status'} className={mensaje.tipo === 'error' ? 'gl-fallo' : 'gl-nota'}>{mensaje.texto}</p>}
      <button type="submit" className="gl-boton" disabled={ocupada || apellidos.trim() === guardados}>Guardar apellidos</button>
    </form>
  );
}

export function MisFichas() {
  const [fichas, setFichas] = useState<Ficha[] | 'error' | null>(null);
  const [intento, setIntento] = useState(0);
  useEffect(() => {
    let vivo = true;
    void (async () => {
      try {
        const res = await fetch('/api/app/mis-fichas', { headers: await portalAuthHeader(), cache: 'no-store' });
        const d = (await res.json().catch(() => null)) as { fichas?: Ficha[] } | null;
        if (vivo) setFichas(res.ok && Array.isArray(d?.fichas) ? d.fichas : 'error');
      } catch { if (vivo) setFichas('error'); }
    })();
    return () => { vivo = false; };
  }, [intento]);
  const reintentar = useCallback(() => { setFichas(null); setIntento((n) => n + 1); }, []);

  if (fichas === null) return <p className="gl-nota" role="status">Cargando tu foto y tus apellidos…</p>;
  if (fichas === 'error') return (
    <div role="alert" className="gl-nota">
      No hemos podido cargar tu foto y tus apellidos.
      <button type="button" className="gl-enlace" onClick={reintentar}>Reintentar</button>
    </div>
  );
  if (fichas.length === 0) return <p className="gl-nota">Podrás poner tu foto y tus apellidos cuando estés en un estudio.</p>;
  return <>{fichas.map((f) => <UnaFicha key={f.studioId} ficha={f} conEstudio={fichas.length > 1} />)}</>;
}
