'use client';

// Crear una clase puntual o mover la hora/sala de una (solo el equipo). Una hoja inferior, sin pasos: los
// campos justos y un botón. Las series, las plazas fijas, los precios y cancelar siguen en el panel.
// Lo que se enseña al terminar es lo que el servidor contesta (avisos por correo y en la app, por separado; si el aviso falló), no lo pedido.

import { useEffect, useRef, useState } from 'react';
import {
  crearClasePuntualGestion, leerOpcionesClase, moverClaseGestionCliente,
  type OpcionesClase, type ResultadoClase,
} from '@/lib/gestion/cliente';
import { hoyISO } from '@/lib/student/formato';

type Modo =
  | { tipo: 'crear'; fecha: string; nota?: string }
  | { tipo: 'mover'; sesionId: string; titulo: string; fecha: string; hora: string };

export function textoTrasGuardar(r: Extract<ResultadoClase, { ok: true }>, mover: boolean): string {
  if (r.sinCambios) return 'No había nada que cambiar.';
  if (!mover) return 'Clase creada.';
  if (r.avisoFallido) return 'Clase movida. No se ha podido avisar a las clientas: avísalas desde el panel.';
  // Una misma clienta puede recibir el correo y el aviso en la app: son dos canales, no se suman en «personas».
  const canales = [
    r.porCorreo > 0 ? `${r.porCorreo} por correo` : '',
    r.enApp > 0 ? `${r.enApp} en la app` : '',
    r.sinCorreo > 0 ? `${r.sinCorreo} sin correo` : '',
  ].filter(Boolean);
  return canales.length ? `Clase movida · avisos: ${canales.join(', ')}` : 'Clase movida.';
}

export function HojaClase({ modo, alCerrar, alGuardar }: {
  modo: Modo | null; alCerrar: () => void; alGuardar: (texto: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [opciones, setOpciones] = useState<OpcionesClase | null>(null);
  const [fallaOpciones, setFallaOpciones] = useState(false);
  const [tipoId, setTipoId] = useState('');
  const [salaId, setSalaId] = useState('');
  const [instructorId, setInstructorId] = useState('');
  const [fecha, setFecha] = useState('');
  const [hora, setHora] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  // Se rellena al abrir (cuando cambia lo que se abre), no cada vez que llegan las opciones: así no pisa lo que
  // ya se ha escrito. El servidor vuelve a comprobarlo todo.
  const clave = modo ? `${modo.tipo}|${modo.tipo === 'mover' ? modo.sesionId : ''}|${modo.fecha}|${modo.tipo === 'mover' ? modo.hora : ''}` : '';
  const [claveVista, setClaveVista] = useState('');
  if (clave !== claveVista) {
    setClaveVista(clave);
    if (modo) {
      setError(null);
      setGuardando(false);
      setFecha(modo.fecha);
      setHora(modo.tipo === 'mover' ? modo.hora : '');
      setSalaId('');
      setTipoId('');
      setInstructorId('');
    }
  }

  const abierta = modo != null;
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (!abierta) { if (d.open) d.close(); return; }
    if (!d.open) d.showModal();
  }, [abierta]);

  useEffect(() => {
    if (!abierta || opciones) return;
    let vivo = true;
    void leerOpcionesClase().then((o) => {
      if (!vivo) return;
      if (!o) { setFallaOpciones(true); return; }
      setFallaOpciones(false);
      setOpciones(o);
    });
    return () => { vivo = false; };
  }, [abierta, opciones]);

  const crear = modo?.tipo === 'crear';
  const listo = crear
    ? Boolean(tipoId && salaId && instructorId && fecha && hora)
    : Boolean(fecha && hora);

  async function guardar() {
    if (!modo || guardando || !listo) return;
    setGuardando(true);
    setError(null);
    const r = modo.tipo === 'crear'
      ? await crearClasePuntualGestion({ tipoClaseId: tipoId, salaId, instructorId, fecha, hora })
      : await moverClaseGestionCliente({
        sesionId: modo.sesionId,
        ...(fecha !== modo.fecha || hora !== modo.hora ? { fecha, hora } : {}),
        ...(salaId ? { salaId } : {}),
      });
    setGuardando(false);
    if (!r.ok) { setError(r.error); return; }
    alGuardar(textoTrasGuardar(r, modo.tipo === 'mover'));
    alCerrar();
  }

  const hoy = hoyISO(new Date());
  return (
    <dialog
      ref={ref}
      className="gm-hoja"
      aria-label={crear ? 'Nueva clase' : 'Mover clase'}
      onClose={alCerrar}
      onClick={(e) => { if (e.target === e.currentTarget) alCerrar(); }}
    >
      <form className="gm-hoja-grupo gm-formulario" onSubmit={(e) => { e.preventDefault(); void guardar(); }}>
        <div className="gm-hoja-cabecera">
          <p className="gm-hoja-titulo">{crear ? 'Nueva clase puntual' : 'Mover clase'}</p>
          {!crear && modo && <p className="gm-hoja-sub">{modo.titulo}</p>}
          {modo?.tipo === 'crear' && modo.nota && <p className="gm-hoja-sub" role="status">{modo.nota}</p>}
        </div>
        {fallaOpciones && !opciones ? (
          <p className="gm-aviso" role="alert">No hemos podido cargar los datos. Cierra y vuelve a abrir.</p>
        ) : (
          <div className="gm-campos">
            {crear && (
              <>
                <label className="gm-campo">Clase
                  <select value={tipoId} onChange={(e) => setTipoId(e.target.value)} disabled={!opciones}>
                    <option value="">Elige…</option>
                    {opciones?.tipos.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
                  </select>
                </label>
                <label className="gm-campo">Instructora
                  <select value={instructorId} onChange={(e) => setInstructorId(e.target.value)} disabled={!opciones}>
                    <option value="">Elige…</option>
                    {opciones?.instructoras.map((i) => <option key={i.id} value={i.id}>{i.nombre}</option>)}
                  </select>
                </label>
              </>
            )}
            <label className="gm-campo">Sala
              <select value={salaId} onChange={(e) => setSalaId(e.target.value)} disabled={!opciones}>
                <option value="">{crear ? 'Elige…' : 'La misma'}</option>
                {opciones?.salas.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
              </select>
            </label>
            <div className="gm-campos-fila">
              <label className="gm-campo">Día
                <input type="date" value={fecha} min={hoy} onChange={(e) => setFecha(e.target.value)} />
              </label>
              <label className="gm-campo">Hora
                <input type="time" value={hora} onChange={(e) => setHora(e.target.value)} />
              </label>
            </div>
          </div>
        )}
        {error && <p className="gm-nota" role="alert" data-error>{error}</p>}
        <div className="gm-formulario-pie">
          <button type="submit" className="gm-boton" disabled={!listo || guardando} aria-busy={guardando || undefined}>
            {guardando ? 'Guardando…' : crear ? 'Crear clase' : 'Guardar'}
          </button>
        </div>
      </form>
      <button type="button" className="gm-hoja-accion gm-hoja-cancelar" onClick={alCerrar}>Cancelar</button>
    </dialog>
  );
}
