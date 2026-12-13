'use client';

import { useCallback, useState } from 'react';
import { invalidarAmigas } from '@/lib/student/amigas';
import { olvidarVistasGuardadas } from '@/lib/student/useAsync';
import { portalAuthHeader } from '@/lib/student/api-publica';
import { useAsync } from '@/lib/student/useAsync';
import { useOnline } from '@/lib/student/useOnline';
import { Button } from '@/components/student/ui/Button';
import { ConfirmationDialog } from '@/components/student/ui/ConfirmationDialog';
import { ErrorState } from '@/components/student/ui/States';

type Usuario = { nombre: string; elegido: boolean; cambios: number };

export function NombreUsuario({ studioId }: { studioId: string }) {
  const { online } = useOnline();
  const cargar = useCallback(async () => {
    const r = await fetch(`/api/public/social/nombre-usuario?studioId=${encodeURIComponent(studioId)}`, { headers: await portalAuthHeader() });
    if (!r.ok) throw new Error('No se ha podido cargar tu usuario.');
    return await r.json() as Usuario;
  }, [studioId]);
  const { data, estado, reintentar } = useAsync(cargar, () => false);
  const [guardado, setGuardado] = useState<Usuario | null>(null);
  const [nombre, setNombre] = useState('');
  const [editando, setEditando] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const usuario = guardado ?? data;
  async function guardar() {
    setOcupado(true);
    setError('');
    try {
      const r = await fetch('/api/public/social/nombre-usuario', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...(await portalAuthHeader()) },
        body: JSON.stringify({ studioId, nombre }),
      });
      const d = await r.json();
      if (!r.ok) { setError(d.error ?? 'No se ha podido guardar.'); return; }
      invalidarAmigas();
      olvidarVistasGuardadas();
      setGuardado(d as Usuario);
      setEditando(false);
    } catch { setError('Sin conexión. Inténtalo de nuevo.'); }
    finally { setOcupado(false); setConfirmar(false); }
  }
  return <section aria-label="Tu nombre de usuario" className="stack">
    {estado === 'error' && <ErrorState cuerpo="No hemos podido cargar tu usuario." onRetry={reintentar} />}
    {usuario && <>
      <p className="t-h2" style={{ textAlign: 'center', overflowWrap: 'anywhere' }}>@{usuario.nombre}</p>
      <p className="t-meta">Tu usuario es el mismo en todos tus estudios. Compártelo para que tus amigas te encuentren en su estudio.</p>
      <p className="t-meta">{!usuario.elegido ? 'Puedes elegir tu usuario. Después podrás cambiarlo dos veces.' : usuario.cambios === 1 ? 'Te queda 1 cambio de usuario.' : `Te quedan ${2 - usuario.cambios} cambios de usuario.`}</p>
      {editando ? <form className="stack" onSubmit={(e) => { e.preventDefault(); setConfirmar(true); }}>
        <label className="t-label" htmlFor="mi-usuario">Nombre de usuario</label>
        <input id="mi-usuario" className="input" value={nombre} onChange={(e) => setNombre(e.target.value)} minLength={3} maxLength={31} autoCapitalize="none" autoCorrect="off" spellCheck={false} required aria-describedby="usuario-reglas" />
        <p id="usuario-reglas" className="t-meta">De 3 a 30 letras o números, sin espacios.</p>
        <Button type="submit" disabled={!online || ocupado || nombre.replace(/^@/, '').toLocaleLowerCase() === usuario.nombre.toLocaleLowerCase()}>Guardar usuario</Button>
        <Button variant="secondary" type="button" disabled={ocupado} onClick={() => { setEditando(false); setError(''); }}>Cancelar</Button>
      </form> : (!usuario.elegido || usuario.cambios < 2) && <Button variant="secondary" disabled={!online} onClick={() => { setNombre(usuario.nombre); setEditando(true); }}>{usuario.elegido ? 'Cambiar usuario' : 'Elegir mi usuario'}</Button>}
    </>}
    {error && <p role="alert" className="t-meta">{error}</p>}
    <ConfirmationDialog open={confirmar} onClose={() => { if (!ocupado) setConfirmar(false); }} titulo="¿Guardar este usuario?" cuerpo={usuario?.elegido ? 'Este cambio cuenta para tu límite de dos cambios. Tus amigas actuales se mantienen.' : 'Esta es tu primera elección. Después podrás cambiarlo dos veces.'} confirmar="Guardar" loading={ocupado} onConfirm={() => void guardar()} />
  </section>;
}
