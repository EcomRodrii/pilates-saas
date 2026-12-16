'use client';

// El primer paso de una cuenta nueva sin estudio: cómo se llama y, si quiere, su móvil (fundador, 8-dic-2026).
// Se guarda en su cuenta; un estudio solo lo recibe cuando ella se da de alta en él.
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabasePortal } from '@/lib/db/supabase-portal';
import { nombreGuardado } from '@/lib/nativo/nombre-apple';

export default function TusDatos() {
  const r = useRouter();
  const [nombre, setNombre] = useState('');
  const [telefono, setTelefono] = useState('');
  // Con Apple, si ya nos dio el nombre no se vuelve a pedir (lo rechaza la revisión).
  const [conNombre, setConNombre] = useState(false);
  const [listo, setListo] = useState(false);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    let vivo = true;
    void supabasePortal.auth.getSession().then(({ data }) => {
      if (!vivo) return;
      const u = data.session?.user;
      if (!u) { r.replace('/app'); return; }
      const ya = nombreGuardado(u.user_metadata?.nombre) ?? nombreGuardado(u.user_metadata?.full_name) ?? '';
      setNombre(ya);
      setConNombre(u.app_metadata?.provider === 'apple' && ya !== '');
      setListo(true);
    });
    return () => { vivo = false; };
  }, [r]);

  const guardar = async () => {
    const n = nombre.trim().slice(0, 80);
    if (!n) { setError('Escribe tu nombre'); return; }
    setError(''); setGuardando(true);
    const { error: e } = await supabasePortal.auth.updateUser({
      data: { nombre: n, full_name: n, telefono: telefono.trim().slice(0, 30) || null, datos_app: true },
    });
    if (e) { setGuardando(false); setError('No se ha podido guardar. Inténtalo de nuevo.'); return; }
    r.replace('/app/codigo');
  };

  if (!listo) return <main className="gl-codigo"><p className="gl-nota" role="status">Un momento…</p></main>;
  return (
    <main className="gl-codigo">
      <h1>{conNombre ? `Hola, ${nombre.split(' ')[0]}` : '¿Cómo te llamas?'}</h1>
      <p className="gl-nota">Empecemos por ti. Así te reconocerá tu estudio.</p>
      <form noValidate onSubmit={(e) => { e.preventDefault(); void guardar(); }}>
        {!conNombre && (
          <label className="gl-dato">
            <span>Nombre</span>
            <input autoComplete="name" value={nombre} onChange={(e) => { setNombre(e.target.value); setError(''); }} />
          </label>
        )}
        <label className="gl-dato">
          <span>Móvil (opcional)</span>
          <input type="tel" inputMode="tel" autoComplete="tel" value={telefono} onChange={(e) => setTelefono(e.target.value)} />
        </label>
        {error && <p role="alert" className="gl-fallo">{error}</p>}
        <button type="submit" className="gl-boton" disabled={guardando}>{guardando ? 'Un momento…' : 'Continuar'}</button>
      </form>
    </main>
  );
}
