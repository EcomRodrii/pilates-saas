'use client';

import { useCallback, useState } from 'react';
import { normalizarNombreUsuario } from '@/lib/social/nombre-usuario';
import { invalidarAmigas } from '@/lib/student/amigas';
import { olvidarVistasGuardadas } from '@/lib/student/useAsync';
import { portalAuthHeader } from '@/lib/student/api-publica';
import { useAsync } from '@/lib/student/useAsync';
import { useOnline } from '@/lib/student/useOnline';
import { Button } from '@/components/student/ui/Button';
import { ConfirmationDialog } from '@/components/student/ui/ConfirmationDialog';
import { ErrorState } from '@/components/student/ui/States';

type Usuario = { nombre: string; elegido: boolean; cambios: number; estado?: 'active' | 'pending_review' | 'exception'; cambioGratuito?: boolean; edicionDisponible?: boolean };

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
  const pendiente = usuario?.estado === 'pending_review';
  const gratis = pendiente || usuario?.cambioGratuito === true;
  const disponible = usuario?.edicionDisponible !== false;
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
      {!disponible && <p className="t-meta">La edición de usuario no está disponible temporalmente. Inténtalo más tarde.</p>}
      {pendiente && <p role="status" className="t-meta">Tu usuario está pendiente de revisión. Puedes elegir otro sin gastar cambios. Mientras tanto conservas el actual.</p>}
      {gratis && !pendiente && <p className="t-meta">Puedes elegir otro usuario sin gastar cambios.</p>}
      {disponible && !gratis && <p className="t-meta">{!usuario.elegido ? 'Puedes elegir tu usuario. Después podrás cambiarlo dos veces.' : usuario.cambios === 1 ? 'Te queda 1 cambio de usuario.' : `Te quedan ${2 - usuario.cambios} cambios de usuario.`}</p>}
      {editando && disponible ? <form className="stack" onSubmit={(e) => { e.preventDefault(); setConfirmar(true); }}>
        <label className="t-label" htmlFor="mi-usuario">Nombre de usuario</label>
        <input id="mi-usuario" className="input" value={nombre} onChange={(e) => setNombre(e.target.value)} minLength={3} maxLength={20} pattern="[A-Za-z0-9]{3,20}" autoCapitalize="none" autoCorrect="off" spellCheck={false} required aria-describedby="usuario-reglas" />
        <p id="usuario-reglas" className="t-meta">De 3 a 20 caracteres: letras a-z y números 0-9, sin espacios. Se guarda en minúsculas.</p>
        <Button type="submit" disabled={!online || ocupado || !normalizarNombreUsuario(nombre) || nombre.toLowerCase() === usuario.nombre}>Guardar usuario</Button>
        <Button variant="secondary" type="button" disabled={ocupado} onClick={() => { setEditando(false); setError(''); }}>Cancelar</Button>
      </form> : disponible && (gratis || !usuario.elegido || usuario.cambios < 2) && <Button variant="secondary" disabled={!online} onClick={() => { setNombre(usuario.nombre); setEditando(true); }}>{usuario.elegido ? 'Cambiar usuario' : 'Elegir mi usuario'}</Button>}
    </>}
    {error && <p role="alert" className="t-meta">{error}</p>}
    <ConfirmationDialog open={confirmar} onClose={() => { if (!ocupado) setConfirmar(false); }} titulo="¿Guardar este usuario?" cuerpo={gratis ? 'Sustituir este usuario no gasta ninguno de tus cambios. Tus amigas actuales se mantienen.' : usuario?.elegido ? 'Este cambio cuenta para tu límite de dos cambios. Tus amigas actuales se mantienen.' : 'Esta es tu primera elección. Después podrás cambiarlo dos veces.'} confirmar="Guardar" loading={ocupado} onConfirm={() => void guardar()} />
  </section>;
}
