'use client';

// «Añadir persona» a una clase desde Manager: buscar y tocar. Solo quien viene con bono o cuota: cobrar la
// clase suelta, dar una cuota o regalarla se hace en el panel. La reserva es la del panel (`/api/reservas/crear`).

import { useEffect, useRef, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { useManager } from './contexto';
import { HojaCompleta } from './hojas';
import { Buscador, Iniciales } from './piezas';
import { apuntarEnClase, ErrorGestion, leerClientasParaClase, type ClientaParaApuntar } from '@/lib/gestion/cliente';

export function AnadirPersona({ sesionId, alApuntar }: { sesionId: string; alApuntar: (texto: string) => void }) {
  const { alCaducar } = useManager();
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

  // Mientras llega la búsqueda nueva se deja la anterior: vaciar la lista en cada tecla la hacía saltar con el teclado abierto.
  const clientes = resultado?.clientes;
  const fallo = resultado?.q === q && !resultado.clientes;

  return (
    <>
      <div className="gm-anadir">
        <button type="button" className="gm-boton-secundario" onClick={() => setAbierta(true)}>
          <UserPlus aria-hidden size={18} />
          Añadir persona
        </button>
      </div>
      <HojaCompleta abierta={abierta} titulo="Añadir persona" alCerrar={cerrar}>
        {abierta && (
          <div className="gm-anadir-hoja">
            <Buscador valor={texto} alCambiar={setTexto} etiqueta="Buscar persona" primero />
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
                          <Iniciales nombre={c.nombre} />
                          <span className="gm-fila-centro">
                            <span className="gm-fila-titulo">{c.nombre}</span>
                            <span className="gm-fila-detalle">{c.cobertura.sinCobertura ? 'Sin bono ni cuota: véndeselo en su ficha' : c.cobertura.texto}</span>
                          </span>
                        </button>
                      </li>
                    ))}
            </ul>
          </div>
        )}
      </HojaCompleta>
    </>
  );
}
