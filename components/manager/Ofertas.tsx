'use client';

// «Te piden cubrir» en Manager: lo que el motor de sustituciones le está preguntando al instructor. Contesta
// por la misma ruta que la app del estudio; nada se da por hecho hasta que el servidor lo confirma.

import { useCallback, useState } from 'react';
import { useManager } from './contexto';
import { Seccion } from './piezas';
import { useServidor } from './use-servidor';
import { ErrorGestion } from '@/lib/gestion/cliente';
import { leerOfertas, responderOferta } from '@/lib/gestion/cliente-instructor';
import { etiquetaDia } from '@/lib/student/formato';

export function Ofertas({ alAceptar }: { alAceptar: () => void }) {
  const { sesion, alCaducar } = useManager();
  const cargar = useCallback(() => leerOfertas(sesion), [sesion]);
  const { datos, error, reintentar } = useServidor(cargar);
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState<{ texto: string; mal: boolean } | null>(null);

  const responder = async (sustitucionId: string, accion: 'aceptar' | 'rechazar') => {
    if (enviando) return;
    setEnviando(true);
    setAviso(null);
    try {
      await responderOferta(sesion, sustitucionId, accion);
      setAviso({ mal: false, texto: accion === 'aceptar' ? 'La clase es tuya. Ya está en tu agenda.' : 'Gracias por avisar. Buscaremos a otra persona.' });
      if (accion === 'aceptar') alAceptar();
    } catch (e) {
      if (e instanceof ErrorGestion && e.tipo === 'sin-sesion') { alCaducar(); return; }
      setAviso({ mal: true, texto: e instanceof ErrorGestion ? e.message : 'No hemos podido registrar tu respuesta.' }); // toast-no-es-error: es un aviso en pantalla, en rojo
    }
    setEnviando(false);
    reintentar();
  };

  if (error) {
    return (
      <p className="gm-aviso">
        No hemos podido comprobar si te piden cubrir alguna clase.{' '}
        <button type="button" className="gm-enlace" onClick={reintentar}>Reintentar</button>
      </p>
    );
  }
  return (
    <>
      {aviso && <p className="gm-aviso" role={aviso.mal ? 'alert' : 'status'} data-error={aviso.mal || undefined}>{aviso.texto}</p>}
      {!!datos?.length && (
        <Seccion titulo="Te piden cubrir">
          {datos.map((o) => (
            <li key={o.sustitucionId} data-testid="oferta">
              <div className="gm-oferta">
                <p className="gm-fila-titulo">{o.tipo}</p>
                <p className="gm-fila-detalle">
                  {[`${etiquetaDia(o.fecha)} · ${o.hora}–${o.horaFin}`, o.sala].filter(Boolean).join(' · ')}
                </p>
                <div className="gm-oferta-botones">
                  <button type="button" className="gm-boton" disabled={enviando} onClick={() => void responder(o.sustitucionId, 'aceptar')}>La cubro</button>
                  <button type="button" className="gm-boton-secundario" disabled={enviando} onClick={() => void responder(o.sustitucionId, 'rechazar')}>No puedo</button>
                </div>
              </div>
            </li>
          ))}
        </Seccion>
      )}
    </>
  );
}
