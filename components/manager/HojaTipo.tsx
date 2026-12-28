'use client';

// Cambiar el tipo (el nombre) de UNA clase. El tipo decide con qué bono o créditos se reserva: con alguien apuntado no se
// cambia, y se dice por qué. El servidor lo vuelve a comprobar.

import { useEffect, useState } from 'react';
import { useManager } from './contexto';
import { HojaCompleta } from './hojas';
import { Esqueleto } from './piezas';
import { cambiarTipoClaseGestionCliente, leerOpcionesClase, type OpcionesClase } from '@/lib/gestion/cliente';

export function HojaTipo({ clase, alCerrar, alGuardar }: {
  clase: { sesionId: string; titulo: string; tipo: string; conReservas: boolean } | null;
  alCerrar: () => void; alGuardar: (texto: string) => void;
}) {
  const { sesion } = useManager();
  const [tipos, setTipos] = useState<OpcionesClase['tipos'] | 'fallo' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const pedir = clase != null && !clase.conReservas;

  useEffect(() => {
    if (!pedir) return;
    let vivo = true;
    void leerOpcionesClase(sesion).then((o) => {
      if (vivo) setTipos(o && o !== 'no-puede' ? o.tipos : 'fallo');
    });
    return () => { vivo = false; };
  }, [pedir, sesion]);

  const cerrar = () => { setError(null); alCerrar(); };
  async function elegir(tipoClaseId: string, nombre: string) {
    if (!clase || guardando) return;
    setGuardando(true);
    setError(null);
    const r = await cambiarTipoClaseGestionCliente({ sesionId: clase.sesionId, tipoClaseId });
    setGuardando(false);
    if (!r.ok) { setError(r.error); return; }
    alGuardar(`Ahora es una clase de ${nombre}.`);
    cerrar();
  }

  return (
    <HojaCompleta abierta={clase != null} titulo="Tipo de clase" alCerrar={cerrar} sub={<p className="gm-hoja-sub">{clase?.titulo}</p>}>
      {clase && (
        <div className="gm-hoja-cuerpo">
          {clase.conReservas ? (
            <p className="gm-nota">Hay personas apuntadas o esperando y el tipo decide con qué bono se paga. Para cambiarlo, quita antes las reservas o cancela esta clase y crea otra.</p>
          ) : tipos === null ? <Esqueleto /> : tipos === 'fallo' ? (
            <p className="gm-aviso" role="alert" data-error>No hemos podido cargar los tipos de clase. Cierra y vuelve a abrir.</p>
          ) : (
            <>
              {error && <p className="gm-aviso" role="alert" data-error>{error}</p>}
              <p className="gm-nota">La hora, la duración y el aforo no cambian.</p>
              <ul className="gm-lista" data-plana="">
                {tipos.filter((t) => t.nombre !== clase.tipo).map((t) => (
                  <li key={t.id}>
                    <button type="button" className="gm-fila gm-fila-boton" disabled={guardando} onClick={() => void elegir(t.id, t.nombre)}>
                      <span className="gm-fila-centro"><span className="gm-fila-titulo">{t.nombre}</span></span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </HojaCompleta>
  );
}
