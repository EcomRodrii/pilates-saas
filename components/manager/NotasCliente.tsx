'use client';

// Las notas del equipo en la ficha de un cliente: las mismas que en el panel, con quién la escribió y quién la lee. Se
// toca una para editarla, fijarla, hacerla privada o borrarla, si es suya. La salud no va aquí: tiene su sitio.

import { useCallback, useState } from 'react';
import { Lock, Pin, Plus } from 'lucide-react';
import { Interruptor } from '@/components/ui/interruptor';
import { nombreAutora, notaVisiblePara, puedeBorrarNota, puedeEditarNota, textoVisibilidad } from '@/lib/clientas/notas';
import { borrarNota, guardarNota, leerNotas } from '@/lib/gestion/notas';
import { fechaCorta, hoyISO } from '@/lib/student/formato';
import type { NotaInterna } from '@/lib/types';
import { useManager } from './contexto';
import { HojaAcciones, HojaCompleta, type AccionHoja } from './hojas';
import { Datos, Seccion } from './piezas';
import { useServidor } from './use-servidor';

const A_LA_VISTA = 3;
const MAXIMO = 4000;

export function NotasCliente({ socioId }: { socioId: string }) {
  const { sesion } = useManager();
  const { rol } = sesion;
  const cargar = useCallback(() => leerNotas(sesion, socioId), [sesion, socioId]);
  const { datos, error, reintentar, recargar } = useServidor(cargar, `notas:${socioId}`);
  const [abierta, setAbierta] = useState<NotaInterna | null>(null);
  const [borrando, setBorrando] = useState<NotaInterna | null>(null);
  /** `null`: sin hoja. `id: null`: una nueva. */
  const [escribiendo, setEscribiendo] = useState<{ id: string | null; texto: string; privada: boolean } | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);
  const [todas, setTodas] = useState(false);

  const autoras = datos?.autoras;
  const notas = (datos?.notas ?? [])
    .filter((n) => notaVisiblePara(n, rol, sesion.userId))
    .sort((a, b) => Number(b.fijada) - Number(a.fijada) || b.creadoEn.localeCompare(a.creadoEn));

  // Solo se da por hecho lo que la base ha devuelto cambiado.
  const hacer = async (que: () => ReturnType<typeof borrarNota>): Promise<boolean> => {
    if (guardando) return false;
    setGuardando(true);
    setFallo(null);
    const r = await que();
    setGuardando(false);
    if (r.ok) recargar(); else setFallo(r.error);
    return r.ok;
  };
  const guardar = async () => {
    if (!escribiendo?.texto.trim()) return;
    const { id, texto, privada } = escribiendo;
    // Si no se guarda, lo escrito sigue en la hoja: no se pierde.
    if (await hacer(() => guardarNota(sesion, socioId, id, { texto: texto.trim(), visibilidad: privada ? 'PRIVADA' : 'EQUIPO' }))) setEscribiendo(null);
  };
  const abrir = (n: NotaInterna | null) => {
    setFallo(null);
    setEscribiendo({ id: n?.id ?? null, texto: n?.texto ?? '', privada: n?.visibilidad === 'PRIVADA' });
  };
  const acciones = (n: NotaInterna): AccionHoja[] => [
    ...(n.tipo === 'NOTA' && puedeEditarNota(n, rol, sesion.userId) ? [
      { texto: 'Editar', alElegir: () => abrir(n) },
      { texto: n.fijada ? 'Quitar de arriba' : 'Fijar arriba', alElegir: () => { void hacer(() => guardarNota(sesion, socioId, n.id, { fijada: !n.fijada })); } },
    ] : []),
    ...(puedeBorrarNota(n, rol, sesion.userId) ? [{ texto: 'Borrar', peligro: true, alElegir: () => setBorrando(n) }] : []),
  ];
  const quien = (n: NotaInterna) => (n.tipo === 'SISTEMA' ? 'Automática' : autoras && nombreAutora(n.autorUid, autoras));

  // Sin poder leerlas no se ofrece escribir: podría estar repetida.
  if (!datos && !error) return null;
  return (
    <>
      <Seccion
        titulo="Notas"
        accion={datos && <button type="button" className="gm-enlace gm-seccion-accion" onClick={() => abrir(null)}><Plus aria-hidden size={18} />Añadir</button>}
      >
        {error && <li className="gm-fila"><span className="gm-fila-centro"><span className="gm-fila-detalle">No se han podido leer</span></span><button type="button" className="gm-enlace" onClick={reintentar}>Reintentar</button></li>}
        {datos && notas.length === 0 && <li className="gm-fila"><span className="gm-fila-detalle">Lo que el equipo debe saber de esta persona</span></li>}
        {(todas ? notas : notas.slice(0, A_LA_VISTA)).map((n) => {
          const contenido = (
            <span className="gm-fila-centro">
              <span className="gm-fila-texto">{n.texto}</span>
              <Datos>{[
                n.fijada && <span key="f"><Pin aria-hidden size={12} /> Fijada</span>,
                quien(n) && <span key="q">{quien(n)}</span>,
                <span key="d">{fechaCorta(hoyISO(new Date(n.creadoEn)))}{n.editadaEn ? ', editada' : ''}</span>,
                n.visibilidad === 'PRIVADA' && n.tipo === 'NOTA' && <span key="p"><Lock aria-hidden size={12} /> Privada</span>,
              ]}</Datos>
            </span>
          );
          return (
            <li key={n.id}>
              {acciones(n).length > 0
                ? <button type="button" className="gm-fila gm-fila-boton" aria-haspopup="dialog" onClick={() => setAbierta(n)}>{contenido}</button>
                : <div className="gm-fila">{contenido}</div>}
            </li>
          );
        })}
        {!todas && notas.length > A_LA_VISTA && <li><button type="button" className="gm-fila gm-fila-boton gm-fila-resto" onClick={() => setTodas(true)}>Ver {notas.length - A_LA_VISTA} más</button></li>}
      </Seccion>
      {fallo && !escribiendo && <p className="gm-nota" role="alert" data-error>{fallo}</p>}

      <HojaAcciones abierta={abierta !== null} titulo="Nota" acciones={abierta ? acciones(abierta) : []} alCerrar={() => setAbierta(null)}>
        <p className="gm-hoja-texto">{abierta?.texto}</p>
      </HojaAcciones>
      <HojaAcciones
        confirmar
        abierta={borrando !== null}
        titulo="¿Borrar esta nota?"
        sub="Deja de verla todo el equipo, y no se puede deshacer."
        acciones={[{ texto: 'Borrar', peligro: true, alElegir: () => { if (borrando) void hacer(() => borrarNota(borrando.id)); } }]}
        alCerrar={() => setBorrando(null)}
      />
      <HojaCompleta abierta={escribiendo !== null} titulo={escribiendo?.id ? 'Editar nota' : 'Nueva nota'} alCerrar={() => setEscribiendo(null)}>
        <form className="gm-formulario" onSubmit={(e) => { e.preventDefault(); void guardar(); }}>
          <div className="gm-campos">
            <label className="gm-campo">Nota
              <textarea
                rows={5} maxLength={MAXIMO} value={escribiendo?.texto ?? ''}
                onChange={(e) => setEscribiendo((x) => x && { ...x, texto: e.target.value })}
              />
            </label>
            <div className="gm-campo" data-interruptor>
              {textoVisibilidad('PRIVADA', rol)}
              <Interruptor on={escribiendo?.privada ?? false} ariaLabel={textoVisibilidad('PRIVADA', rol)} onChange={(privada) => setEscribiendo((x) => x && { ...x, privada })} />
            </div>
          </div>
          {fallo && <p className="gm-nota" role="alert" data-error>{fallo}</p>}
          <div className="gm-formulario-pie">
            <button type="submit" className="gm-boton" disabled={!escribiendo?.texto.trim() || guardando} aria-busy={guardando || undefined}>{guardando ? 'Guardando…' : 'Guardar'}</button>
          </div>
        </form>
      </HojaCompleta>
    </>
  );
}
