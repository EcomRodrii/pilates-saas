'use client';

// «Tu perfil» del instructor: lo que puede cambiar de su ficha de esta sede (nombre, teléfono, descripción y
// foto). El correo y el rol los lleva el estudio. Mismas rutas que en la app del estudio.

import { useCallback, useState } from 'react';
import { useManager } from './contexto';
import { Cabecera, Esqueleto, Pantalla } from './piezas';
import { Fallo, useServidor } from './use-servidor';
import { useEnLinea } from './usos';
import { ErrorGestion } from '@/lib/gestion/cliente';
import { guardarPerfil, leerPerfil, subirFoto, type PerfilPropio } from '@/lib/gestion/cliente-instructor';
import { MAX_BIO, MAX_NOMBRE } from '@/lib/portal-instructora/editar-perfil';
import { motivoFotoInvalida, TIPOS_FOTO_PERFIL, FOTO_ILEGIBLE } from '@/lib/foto-perfil-regla';
import { LADO_AVATAR, imagenLegible, redimensionarImagen } from '@/lib/imagen-cliente';

type Aviso = { texto: string; mal: boolean } | null;

export function Perfil() {
  const { sesion } = useManager();
  const cargar = useCallback(() => leerPerfil(sesion), [sesion]);
  const { datos, error, reintentar } = useServidor(cargar);

  return (
    <Pantalla>
      <Cabecera atras titulo="Tu perfil" sub={`Tu ficha en ${sesion.estudio}`} />
      {datos ? <Formulario inicial={datos} /> : error ? <Fallo error={error} reintentar={reintentar} /> : <Esqueleto />}
    </Pantalla>
  );
}

function Formulario({ inicial }: { inicial: PerfilPropio }) {
  const { sesion, alCaducar, cambiarSesion } = useManager();
  const enLinea = useEnLinea();
  const [nombre, setNombre] = useState(inicial.nombre);
  const [telefono, setTelefono] = useState(inicial.telefono ?? '');
  const [bio, setBio] = useState(inicial.bio ?? '');
  const [foto, setFoto] = useState(inicial.fotoUrl);
  const [guardando, setGuardando] = useState(false);
  const [subiendo, setSubiendo] = useState(false);
  const [aviso, setAviso] = useState<Aviso>(null);

  const fallo = (e: unknown, respaldo: string) => {
    if (e instanceof ErrorGestion && e.tipo === 'sin-sesion') { alCaducar(); return; }
    setAviso({ mal: true, texto: e instanceof ErrorGestion ? e.message : respaldo });
  };

  const guardar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (guardando) return;
    if (!nombre.trim()) { setAviso({ mal: true, texto: 'Escribe tu nombre.' }); return; }
    setGuardando(true);
    setAviso(null);
    try {
      // Se pinta lo que devuelve el servidor, que es quien limpia y valida.
      const p = await guardarPerfil(sesion, { nombre, telefono: telefono.trim() || null, bio: bio.trim() || null });
      setNombre(p.nombre);
      setTelefono(p.telefono ?? '');
      setBio(p.bio ?? '');
      cambiarSesion({ nombre: p.nombre });
      setAviso({ mal: false, texto: 'Perfil guardado' });
    } catch (e) {
      fallo(e, 'No hemos podido guardar tus datos.');
    }
    setGuardando(false);
  };

  const cambiarFoto = async (archivo: File | undefined) => {
    if (!archivo || subiendo) return;
    const malo = motivoFotoInvalida(archivo.type, null);
    if (malo) { setAviso({ mal: true, texto: malo }); return; }
    setSubiendo(true);
    setAviso(null);
    try {
      if (!(await imagenLegible(archivo))) { setAviso({ mal: true, texto: FOTO_ILEGIBLE }); setSubiendo(false); return; }
      // Se reduce antes de subir (como en la app del estudio): una foto de móvil pasa de 5 MB y lleva sus metadatos.
      const reducida = await redimensionarImagen(archivo, LADO_AVATAR);
      const otroMalo = motivoFotoInvalida(reducida.type, reducida.size);
      if (otroMalo) {
        setAviso({ mal: true, texto: otroMalo });
      } else {
        setFoto(await subirFoto(sesion, reducida));
        setAviso({ mal: false, texto: 'Foto guardada' });
      }
    } catch (e) {
      fallo(e, 'No hemos podido guardar la foto.');
    }
    setSubiendo(false);
  };

  return (
    <form className="gm-formulario gm-seccion" onSubmit={guardar} aria-label="Tu perfil">
      <div className="gm-perfil-foto">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {foto ? <img src={foto} alt="Tu foto" /> : <span aria-hidden>{nombre.trim().slice(0, 1).toUpperCase()}</span>}
        <label className="gm-boton-secundario">
          {subiendo ? 'Subiendo…' : 'Cambiar foto'}
          <input
            type="file" className="sr-only" accept={TIPOS_FOTO_PERFIL.join(',')} disabled={!enLinea || subiendo}
            onChange={(e) => { void cambiarFoto(e.target.files?.[0]); e.target.value = ''; }}
          />
        </label>
      </div>
      <div className="gm-campos">
        <label className="gm-campo">Nombre<input autoComplete="name" value={nombre} maxLength={MAX_NOMBRE} onChange={(e) => setNombre(e.target.value)} /></label>
        <label className="gm-campo">Teléfono<input type="tel" autoComplete="tel" value={telefono} maxLength={25} onChange={(e) => setTelefono(e.target.value)} /></label>
        <label className="gm-campo">Descripción (la ven los clientes del estudio)
          <textarea rows={4} value={bio} maxLength={MAX_BIO} onChange={(e) => setBio(e.target.value)} />
        </label>
      </div>
      {aviso && <p role={aviso.mal ? 'alert' : 'status'} className="gm-nota" data-error={aviso.mal || undefined}>{aviso.texto}</p>}
      <div className="gm-formulario-pie">
        <button type="submit" className="gm-boton" disabled={!enLinea || guardando}>{guardando ? 'Guardando…' : 'Guardar perfil'}</button>
      </div>
      <p className="gm-nota">
        {inicial.email ? `Entras con ${inicial.email}. ` : ''}Para cambiar el correo o tu rol, pídeselo al estudio.
      </p>
    </form>
  );
}
