'use client';

// «Añadir persona» a una clase desde Manager: buscar y tocar. Solo quien viene con bono o cuota: cobrar la
// clase suelta, dar una cuota o regalarla se hace en el panel. La reserva es la del panel (`/api/reservas/crear`).

import { useEffect, useRef, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { useManager } from './contexto';
import { apuntarEnClase, ErrorGestion, leerClientasParaClase, type ClientaParaApuntar } from '@/lib/gestion/cliente';

export function AnadirPersona({ sesionId, alApuntar }: { sesionId: string; alApuntar: (texto: string) => void }) {
  const { alCaducar } = useManager();
  const ref = useRef<HTMLDialogElement>(null);
  const [abierta, setAbierta] = useState(false);
  const [texto, setTexto] = useState('');
  const [resultado, setResultado] = useState<{ q: string; clientes?: ClientaParaApuntar[] } | null>(null);
  const [apuntando, setApuntando] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // El mismo id al reintentar con la misma persona: un reintento no crea otra reserva.
  const ids = useRef(new Map<string, string>());
  const enMarcha = useRef(false);
  const q = texto.trim();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (abierta && !d.open) d.showModal();
    if (!abierta && d.open) d.close();
  }, [abierta]);

  useEffect(() => {
    if (!abierta) return;
    let vivo = true;
    const t = setTimeout(() => {
      leerClientasParaClase(sesionId, q).then(
        (clientes) => { if (vivo) setResultado({ q, clientes }); },
        (e) => {
          if (!vivo) return;
          if (e instanceof ErrorGestion && e.tipo === 'sin-sesion') { alCaducar(); return; }
          setResultado({ q });
        },
      );
    }, q ? 250 : 0);
    return () => { vivo = false; clearTimeout(t); };
  }, [abierta, sesionId, q, alCaducar]);

  function cerrar() {
    setAbierta(false);
    setTexto('');
    setResultado(null);
    setError(null);
  }

  async function apuntar(c: ClientaParaApuntar) {
    if (enMarcha.current) return;
    enMarcha.current = true;
    setApuntando(c.id);
    setError(null);
    let reservaId = ids.current.get(c.id);
    if (!reservaId) { reservaId = `res-m-${crypto.randomUUID()}`; ids.current.set(c.id, reservaId); }
    const r = await apuntarEnClase({ sesionId, socioId: c.id, reservaId });
    enMarcha.current = false;
    setApuntando(null);
    if (!r.ok) {
      if (r.sesionCaducada) { alCaducar(); return; }
      setError(r.error);
      return;
    }
    ids.current.delete(c.id);
    cerrar();
    alApuntar(r.enEspera ? `${c.nombre} queda en lista de espera.` : `${c.nombre}, dentro.`);
  }

  const clientes = resultado?.q === q ? resultado.clientes : undefined;
  const fallo = resultado?.q === q && !resultado.clientes;

  return (
    <>
      <div className="gm-anadir">
        <button type="button" className="gm-boton" onClick={() => setAbierta(true)}>
          <UserPlus aria-hidden size={18} />
          Añadir persona
        </button>
      </div>
      <dialog
        ref={ref}
        className="gm-hoja"
        aria-label="Añadir persona"
        onClose={cerrar}
        onClick={(e) => { if (e.target === e.currentTarget) cerrar(); }}
      >
        {abierta && (
          <div className="gm-hoja-grupo gm-anadir-hoja">
            <label className="gm-buscar">
              <input type="search" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Buscar" aria-label="Buscar persona" autoComplete="off" />
            </label>
            <div>{error && <p className="gm-nota" role="alert" data-error>{error}</p>}</div>
            <ul className="gm-anadir-lista">
              {fallo ? <li className="gm-nota" role="alert">No hemos podido buscar. Escribe otra vez.</li>
                : !clientes ? <li className="gm-nota">Buscando…</li>
                  : clientes.length === 0 ? <li className="gm-nota">Nadie que añadir.</li>
                    : clientes.map((c) => (
                      <li key={c.id}>
                        <button
                          type="button"
                          className="gm-fila gm-fila-boton"
                          disabled={c.cobertura.sinCobertura || apuntando != null}
                          aria-busy={apuntando === c.id || undefined}
                          onClick={() => void apuntar(c)}
                        >
                          <span className="gm-fila-centro">
                            <span className="gm-fila-titulo">{c.nombre}</span>
                            <span className="gm-fila-detalle">{c.cobertura.sinCobertura ? 'Sin bono ni cuota: cóbrale en el panel' : c.cobertura.texto}</span>
                          </span>
                        </button>
                      </li>
                    ))}
            </ul>
          </div>
        )}
        <button type="button" className="gm-hoja-accion gm-hoja-cancelar" onClick={cerrar}>Cancelar</button>
      </dialog>
    </>
  );
}
