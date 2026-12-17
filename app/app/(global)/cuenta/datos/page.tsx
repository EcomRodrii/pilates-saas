'use client';

// «Información personal» de una cuenta que ya existe (la de /app/datos es el primer paso de una cuenta nueva).
// Se guarda en su cuenta; un estudio solo recibe lo que ella le da al darse de alta en él.
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabasePortal } from '@/lib/db/supabase-portal';
import { nombreGuardado } from '@/lib/nativo/nombre-apple';
import { Marco } from '@/components/app-global/Marco';
import { MisFichas } from '@/components/app-global/MisFichas';

export default function InformacionPersonal() {
  const r = useRouter();
  const [email, setEmail] = useState('');
  const [inicial, setInicial] = useState({ nombre: '', telefono: '' });
  const [nombre, setNombre] = useState('');
  const [telefono, setTelefono] = useState('');
  const [listo, setListo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);

  useEffect(() => {
    let vivo = true;
    void supabasePortal.auth.getSession().then(({ data }) => {
      if (!vivo) return;
      const u = data.session?.user;
      if (!u) { r.replace('/app'); return; }
      const n = nombreGuardado(u.user_metadata?.nombre) ?? nombreGuardado(u.user_metadata?.full_name) ?? '';
      const t = typeof u.user_metadata?.telefono === 'string' ? u.user_metadata.telefono : '';
      setEmail(u.email ?? ''); setInicial({ nombre: n, telefono: t }); setNombre(n); setTelefono(t); setListo(true);
    });
    return () => { vivo = false; };
  }, [r]);

  const cambiado = nombre.trim() !== inicial.nombre || telefono.trim() !== inicial.telefono;
  const guardar = async () => {
    const n = nombre.trim().slice(0, 80);
    if (!n) { setMensaje({ tipo: 'error', texto: 'Escribe tu nombre' }); return; }
    const t = telefono.trim().slice(0, 30);
    setMensaje(null); setGuardando(true);
    const { error } = await supabasePortal.auth.updateUser({ data: { nombre: n, full_name: n, telefono: t || null } });
    setGuardando(false);
    if (error) { setMensaje({ tipo: 'error', texto: 'No se ha podido guardar. Inténtalo de nuevo.' }); return; }
    setInicial({ nombre: n, telefono: t }); setNombre(n); setTelefono(t);
    setMensaje({ tipo: 'ok', texto: 'Cambios guardados' });
  };

  return (
    <Marco titulo="Información personal" volver="/app/cuenta" activa="cuenta" estado={listo ? 'listo' : 'cargando'} reintentar={() => r.refresh()}>
      {listo && (
        <>
        <form noValidate className="gl-datos" onSubmit={(e) => { e.preventDefault(); void guardar(); }}>
          <label className="gl-dato">
            <span>Nombre</span>
            <input autoComplete="name" value={nombre} onChange={(e) => { setNombre(e.target.value); setMensaje(null); }} />
          </label>
          <label className="gl-dato">
            <span>Email</span>
            <input value={email} disabled readOnly />
          </label>
          <label className="gl-dato">
            <span>Número de teléfono</span>
            <input type="tel" inputMode="tel" autoComplete="tel" value={telefono} onChange={(e) => { setTelefono(e.target.value); setMensaje(null); }} />
          </label>
          {mensaje && <p role={mensaje.tipo === 'error' ? 'alert' : 'status'} className={mensaje.tipo === 'error' ? 'gl-fallo' : 'gl-nota'}>{mensaje.texto}</p>}
          <button type="submit" className="gl-boton" disabled={!cambiado || guardando}>{guardando ? 'Un momento…' : 'Guardar cambios'}</button>
        </form>
        <MisFichas />
        </>
      )}
    </Marco>
  );
}
