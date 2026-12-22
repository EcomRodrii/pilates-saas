'use client';

// «Información personal» de una cuenta que ya existe (la de /app/datos es el primer paso de una cuenta nueva).
// Se guarda en su cuenta; un estudio solo recibe lo que ella le da al darse de alta en él.
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { supabasePortal } from '@/lib/db/supabase-portal';
import { olvidarCuentaGlobal } from '@/components/app-global/useCuentaGlobal';
import { nombreDeCuenta } from '@/lib/nativo/nombre-apple';
import { Marco } from '@/components/app-global/Marco';
import { FotoFicha, useMisFichas } from '@/components/app-global/MisFichas';
import { guardarDatos } from '@/lib/student/perfil-y-avisos';

export default function InformacionPersonal() {
  const r = useRouter();
  const [email, setEmail] = useState('');
  const [inicial, setInicial] = useState({ nombre: '', telefono: '' });
  const [nombre, setNombre] = useState('');
  const [telefono, setTelefono] = useState('');
  const [listo, setListo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);
  const { fichas, reintentar } = useMisFichas();
  const lista = Array.isArray(fichas) ? fichas : [];
  // Unos apellidos para todos sus estudios (viven en la ficha de cada uno: se guardan en todas).
  const [apellidos, setApellidos] = useState<string | null>(null);
  const [apellidosGuardados, setApellidosGuardados] = useState<Record<string, string>>({});

  useEffect(() => {
    let vivo = true;
    void supabasePortal.auth.getSession().then(({ data }) => {
      if (!vivo) return;
      const u = data.session?.user;
      if (!u) { r.replace('/app'); return; }
      const n = nombreDeCuenta(u.user_metadata) ?? '';
      const t = typeof u.user_metadata?.telefono === 'string' ? u.user_metadata.telefono : '';
      setEmail(u.email ?? ''); setInicial({ nombre: n, telefono: t }); setNombre(n); setTelefono(t); setListo(true);
    });
    return () => { vivo = false; };
  }, [r]);

  const previo = (id: string) => apellidosGuardados[id] ?? lista.find((f) => f.studioId === id)?.apellidos ?? '';
  const apellidosActuales = apellidos ?? lista.map((f) => previo(f.studioId)).find((a) => a.trim()) ?? '';
  // Cambia si lo escrito no es lo que ya tiene CADA estudio (así también se igualan los que estaban distintos).
  const porGuardar = apellidos === null ? [] : lista.filter((f) => apellidos.trim() !== previo(f.studioId));
  const cambiaCuenta = nombre.trim() !== inicial.nombre || telefono.trim() !== inicial.telefono;
  const cambiado = cambiaCuenta || porGuardar.length > 0;
  const guardar = async () => {
    const n = nombre.trim().slice(0, 80);
    if (!n) { setMensaje({ tipo: 'error', texto: 'Escribe tu nombre' }); return; }
    const t = telefono.trim().slice(0, 30);
    setMensaje(null); setGuardando(true);
    const fallar = (texto: string) => { setGuardando(false); setMensaje({ tipo: 'error', texto }); };
    if (cambiaCuenta) {
      const { error } = await supabasePortal.auth.updateUser({ data: { nombre: n, full_name: n, telefono: t || null } });
      if (error) return fallar('No se ha podido guardar. Inténtalo de nuevo.');
      olvidarCuentaGlobal();
      setInicial({ nombre: n, telefono: t }); setNombre(n); setTelefono(t);
    }
    for (const f of porGuardar) {
      const a = (apellidos ?? '').trim();
      const res = await guardarDatos(f.studioId, f.slug, { apellidos: a });
      if (!res.ok) return fallar(res.error ?? 'No se ha podido guardar. Inténtalo de nuevo.');
      setApellidosGuardados((g) => ({ ...g, [f.studioId]: a }));
    }
    setGuardando(false);
    setMensaje({ tipo: 'ok', texto: 'Cambios guardados' });
  };

  return (
    <Marco titulo="Información personal" volver="/app/cuenta" activa="cuenta" estado={listo ? 'listo' : 'cargando'} reintentar={() => r.refresh()}>
      {listo && (
        <>
        {lista.length > 0 && <div className="gl-fotos"><FotoFicha fichas={lista} /></div>}
        <form noValidate className="gl-datos" onSubmit={(e) => { e.preventDefault(); void guardar(); }}>
          <label className="gl-dato">
            <span>Nombre</span>
            <input autoComplete="name" value={nombre} onChange={(e) => { setNombre(e.target.value); setMensaje(null); }} />
          </label>
          {lista.length > 0 && (
            <label className="gl-dato">
              <span>Apellidos</span>
              <input autoComplete="family-name" maxLength={120} value={apellidosActuales} onChange={(e) => { setApellidos(e.target.value); setMensaje(null); }} />
            </label>
          )}
          <label className="gl-dato">
            <span>Número de teléfono</span>
            <input type="tel" inputMode="tel" autoComplete="tel" value={telefono} onChange={(e) => { setTelefono(e.target.value); setMensaje(null); }} />
          </label>
          {mensaje && <p role={mensaje.tipo === 'error' ? 'alert' : 'status'} className={mensaje.tipo === 'error' ? 'gl-fallo' : 'gl-nota'}>{mensaje.texto}</p>}
          <button type="submit" className="gl-boton" disabled={!cambiado || guardando}>{guardando ? 'Un momento…' : 'Guardar cambios'}</button>
        </form>
        {fichas === null && <p className="gl-nota" role="status">Cargando tu foto y tus apellidos…</p>}
        {fichas === 'error' && (
          <div role="alert" className="gl-nota">
            No hemos podido cargar tu foto y tus apellidos.
            <button type="button" className="gl-enlace" onClick={reintentar}>Reintentar</button>
          </div>
        )}
        {fichas !== null && fichas !== 'error' && fichas.length === 0 && <p className="gl-nota">Podrás poner tu foto y tus apellidos cuando estés en un estudio.</p>}
        {/* Fuera del formulario: cada cambio de acceso tiene su pantalla y su código por email. */}
        <section className="gl-ajustes gl-accesos">
          <h2>Acceso</h2>
          <Link href="/app/cuenta/email" className="gl-ajuste"><span>Email</span><em>{email}</em><ChevronRight size={20} aria-hidden /></Link>
          <Link href="/app/cuenta/contrasena" className="gl-ajuste"><span>Contraseña</span><ChevronRight size={20} aria-hidden /></Link>
        </section>
        </>
      )}
    </Marco>
  );
}
