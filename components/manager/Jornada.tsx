'use client';

// Fichaje del instructor en Manager. Lo que decide vive en `/api/portal/instructora/fichaje`; aquí se
// pinta lo que devuelve cada llamada, nunca una suposición local.

import { useCallback, useState } from 'react';
import { useManager } from './contexto';
import { Cabecera, Esqueleto, Seccion } from './piezas';
import { Fallo, useServidor } from './use-servidor';
import { useAhora, useEnLinea } from './usos';
import { ErrorGestion } from '@/lib/gestion/cliente';
import { ficharJornada, leerFichaje } from '@/lib/gestion/cliente-instructor';
import { horaEnZona } from '@/lib/student/agenda-instructora';
import type { EstadoFichaje } from '@/lib/fichaje/fichaje-servidor';

const duracion = (min: number) => `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;

export function Jornada() {
  const { sesion, alCaducar } = useManager();
  const enLinea = useEnLinea();
  const ahora = useAhora();
  const cargar = useCallback(() => leerFichaje(sesion), [sesion]);
  const { datos, error, reintentar } = useServidor(cargar);
  const [propio, setPropio] = useState<EstadoFichaje | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState<{ texto: string; mal: boolean } | null>(null);
  const actual = propio ?? datos?.estado;

  const fichar = async (accion: 'entrada' | 'salida') => {
    if (enviando) return;
    setEnviando(true);
    setAviso(null);
    try {
      const r = await ficharJornada(sesion, accion);
      setPropio(r.estado);
      setAviso({
        mal: false,
        texto: accion === 'entrada'
          ? (r.yaAbierta ? 'Ya tenías la jornada abierta' : 'Entrada registrada')
          : (r.yaCerrada ? 'Ya tenías la jornada cerrada' : `Salida registrada · ${duracion(r.minutos ?? 0)}`),
      });
    } catch (e) {
      if (e instanceof ErrorGestion && e.tipo === 'sin-sesion') { alCaducar(); return; }
      setAviso({ mal: true, texto: e instanceof ErrorGestion ? e.message : 'No hemos podido registrarlo. Inténtalo de nuevo.' }); // toast-no-es-error: es un aviso en pantalla, en rojo
    }
    setEnviando(false);
  };

  const abierta = actual?.abierta ?? null;
  const cerrado = actual?.hoy.minutosCerrados ?? 0;
  const jornadas = actual?.hoy.jornadasCerradas ?? 0;
  const transcurrido = abierta ? Math.max(0, Math.round((ahora - Date.parse(abierta.checkInAt)) / 60_000)) : 0;
  // Autónomo sin nada fichado: no se le pregunta por una jornada que no tiene.
  const autonomo = actual?.relacion === 'AUTONOMA' && !abierta;

  return (
    <main className="gm-pantalla">
      <Cabecera atras titulo="Fichar" sub={`Tu registro de jornada en ${sesion.estudio}`} />
      {error && !actual ? <Fallo error={error} reintentar={reintentar} /> : !actual ? <Esqueleto filas={2} /> : (
        <>
          <Seccion etiqueta="Hoy">
            <li className="gm-fila" data-testid="fichaje-estado" data-abierta={abierta ? 'true' : 'false'}>
              <span className="gm-fila-centro">
                <span className="gm-fila-titulo">
                  {abierta ? 'Jornada abierta' : jornadas > 0 ? 'Jornada cerrada' : autonomo ? 'Como autónomo no fichas jornada' : 'Sin fichar'}
                </span>
                <span className="gm-fila-detalle gm-fila-texto">
                  {abierta ? `Entraste a las ${horaEnZona(abierta.checkInAt)} · hoy llevas ${duracion(cerrado + transcurrido)}`
                    : jornadas > 0 ? `Trabajado hoy: ${duracion(cerrado)}`
                      : autonomo ? 'Tus horas salen de las clases que das.' : 'No has fichado la entrada hoy.'}
                </span>
              </span>
            </li>
            {actual.proxima && (
              <li className="gm-fila">
                <span className="gm-fila-centro">
                  <span className="gm-fila-detalle">Tu próxima clase</span>
                  <span className="gm-fila-titulo">{actual.proxima.nombre} · {horaEnZona(actual.proxima.inicio)}</span>
                </span>
              </li>
            )}
          </Seccion>

          {abierta?.requiereRevision && (
            <p className="gm-nota">Llevas muchas horas con la jornada abierta. Si la fichas ahora contará hasta este momento: avisa al estudio de tu hora real para que la corrija.</p>
          )}
          {aviso && <p role={aviso.mal ? 'alert' : 'status'} className="gm-nota" data-error={aviso.mal || undefined}>{aviso.texto}</p>}

          {!autonomo && (
            <div className="gm-formulario-pie">
              <button type="button" className="gm-boton" disabled={!enLinea || enviando} onClick={() => void fichar(abierta ? 'salida' : 'entrada')}>
                {enviando ? 'Un momento…' : abierta ? 'Fichar salida' : 'Fichar entrada'}
              </button>
            </div>
          )}
          {!enLinea && <p className="gm-nota">Sin conexión: ficha cuando vuelvas a tener cobertura.</p>}
          {!autonomo && <p className="gm-nota">El estudio ve la hora de entrada y de salida de cada día. Si te equivocas o se te olvida, avísale: lo corrige y queda constancia.</p>}
        </>
      )}
    </main>
  );
}
