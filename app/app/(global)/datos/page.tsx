'use client';

// El último paso de crear la cuenta: cómo se llama y, si quiere, su móvil; y la bienvenida (referencia del fundador,
// 16-dic-2026). Se guarda en su cuenta; un estudio solo lo recibe cuando ella se da de alta en él.
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Aro } from '@/components/app-global/Aro';
import { supabasePortal } from '@/lib/db/supabase-portal';
import { nombreGuardado } from '@/lib/nativo/nombre-apple';

export default function TusDatos() {
  const r = useRouter();
  const [nombre, setNombre] = useState('');
  const [apellidos, setApellidos] = useState('');
  const [telefono, setTelefono] = useState('');
  // Con Apple, si ya nos dio el nombre no se vuelve a pedir (lo rechaza la revisión).
  const [conNombre, setConNombre] = useState(false);
  const [listo, setListo] = useState(false);
  const [error, setError] = useState('');
  const [fase, setFase] = useState<'datos' | 'guardando' | 'hecho'>('datos');

  useEffect(() => {
    let vivo = true;
    void supabasePortal.auth.getSession().then(({ data }) => {
      if (!vivo) return;
      const u = data.session?.user;
      if (!u) { r.replace('/app'); return; }
      const ya = nombreGuardado(u.user_metadata?.nombre) ?? nombreGuardado(u.user_metadata?.full_name) ?? '';
      const apple = u.app_metadata?.provider === 'apple' && ya !== '';
      const [pila = '', ...resto] = ya.split(/\s+/);
      setNombre(apple ? ya : pila);
      setApellidos(apple ? '' : resto.join(' '));
      setConNombre(apple);
      setListo(true);
    });
    return () => { vivo = false; };
  }, [r]);

  const guardar = async () => {
    const n = [nombre.trim(), apellidos.trim()].filter(Boolean).join(' ').slice(0, 80);
    if (!nombre.trim()) { setError('Escribe tu nombre'); return; }
    setError(''); setFase('guardando');
    const { error: e } = await supabasePortal.auth.updateUser({
      data: { nombre: n, full_name: n, telefono: telefono.trim().slice(0, 30) || null, datos_app: true },
    });
    if (e) { setFase('datos'); setError('No se ha podido guardar. Inténtalo de nuevo.'); return; }
    setFase('hecho');
  };

  if (!listo) return <main className="gl-alta"><p className="gl-nota" role="status">Un momento…</p></main>;
  if (fase !== 'datos') {
    const hecho = fase === 'hecho';
    return (
      <main className="gl-alta">
        <div className="gl-alta__estado" role="status">
          <Aro hecho={hecho} />
          <h1>{hecho ? `¡Te damos la bienvenida, ${nombre.trim().split(/\s+/)[0]}!` : 'Un momento…'}</h1>
          <p>{hecho ? 'Tu cuenta se ha creado' : 'Estamos creando tu cuenta.'}</p>
        </div>
        {hecho && <div className="gl-alta__pie"><button type="button" className="gl-boton" onClick={() => r.replace('/app/codigo')}>Continuar</button></div>}
      </main>
    );
  }
  return (
    <main className="gl-alta">
      <div className="gl-alta__progreso" role="progressbar" aria-label="Paso del registro" aria-valuemin={1} aria-valuemax={4} aria-valuenow={4}><i /><i /><i /><i /></div>
      <h1>{conNombre ? `Hola, ${nombre.split(' ')[0]}` : 'Introduce tu nombre'}</h1>
      <p className="gl-alta__sub">Tu información se mantendrá segura y protegida</p>
      <form noValidate onSubmit={(e) => { e.preventDefault(); void guardar(); }}>
        {!conNombre && (
          <>
            <label>
              <span>Nombre</span>
              <input autoComplete="given-name" value={nombre} onChange={(e) => { setNombre(e.target.value); setError(''); }} />
            </label>
            <label>
              <span>Apellidos</span>
              <input autoComplete="family-name" value={apellidos} onChange={(e) => setApellidos(e.target.value)} />
            </label>
          </>
        )}
        <label>
          <span>Móvil (opcional)</span>
          <input type="tel" inputMode="tel" autoComplete="tel" value={telefono} onChange={(e) => setTelefono(e.target.value)} />
        </label>
        {error && <p role="alert" className="gl-fallo">{error}</p>}
        <div className="gl-alta__pie"><button type="submit" className="gl-boton">Siguiente</button></div>
      </form>
    </main>
  );
}
