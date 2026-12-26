'use client';

// Quien ha reservado una clase y aún no tiene plaza: lo que falta por aprobar y la lista de espera, por su orden.
// Se decide tocando la fila, con las rutas del panel. Cuando la clase ya ha empezado, solo se ve.

import { useState } from 'react';
import { HojaAcciones, type AccionHoja } from './hojas';
import { Seccion } from './piezas';
import { decidirReserva, ofrecerPlaza, quitarDeClase, type Hecho } from '@/lib/gestion/cliente-clase';
import { horaEnZona, type ListaDeClase, type PersonaSinPlaza } from '@/lib/student/agenda-instructora';

type Tocada = { persona: PersonaSinPlaza; grupo: 'espera' | 'por-aprobar' };

export function SinPlaza({ sesionId, lista, puede, verFicha, alHacer }: {
  sesionId: string; lista: Pick<ListaDeClase, 'espera' | 'porAprobar' | 'hueco'>; puede: boolean;
  /** `null`: quien mira no abre fichas. */
  verFicha: ((socioId: string, nombre: string) => void) | null;
  alHacer: (r: Hecho) => Promise<void>;
}) {
  const [tocada, setTocada] = useState<Tocada | null>(null);
  const [ocupada, setOcupada] = useState<string | null>(null);
  const { espera = [], porAprobar = [] } = lista;

  const hacer = async (que: string, accion: () => Promise<Hecho>) => {
    if (ocupada) return;
    setOcupada(que);
    await alHacer(await accion());
    setOcupada(null);
  };

  const accionesDe = ({ persona, grupo }: Tocada): AccionHoja[] => {
    const { reservaId, socioId } = persona;
    return [
      ...(puede && grupo === 'por-aprobar' ? [{ texto: 'Aprobar', alElegir: () => void hacer(reservaId, () => decidirReserva(reservaId, true)) }] : []),
      ...(verFicha && socioId ? [{ texto: 'Ver ficha', alElegir: () => verFicha(socioId, persona.nombre) }] : []),
      ...(puede ? [grupo === 'por-aprobar'
        ? { texto: 'Rechazar', peligro: true, alElegir: () => void hacer(reservaId, () => decidirReserva(reservaId, false)) }
        : { texto: 'Quitar de la espera', peligro: true, alElegir: () => void hacer(reservaId, () => quitarDeClase(reservaId, 'LISTA_ESPERA', null)) }] : []),
    ];
  };

  const fila = (persona: PersonaSinPlaza, grupo: Tocada['grupo'], puesto?: number) => {
    const detalle = ocupada === persona.reservaId ? 'Guardando…'
      : persona.ofertaHasta ? `Plaza ofrecida, hasta las ${horaEnZona(persona.ofertaHasta)}` : null;
    const contenido = (
      <>
        {puesto && <span className="gm-puesto gm-num" aria-label={`Puesto ${puesto}`}>{puesto}</span>}
        <span className="gm-fila-centro">
          <span className="gm-fila-titulo">{persona.nombre}</span>
          {detalle && <span className="gm-fila-detalle">{detalle}</span>}
        </span>
      </>
    );
    return (
      <li key={persona.reservaId} data-testid={grupo === 'espera' ? 'en-espera' : 'por-aprobar'}>
        {accionesDe({ persona, grupo }).length > 0
          ? <button type="button" className="gm-fila gm-fila-boton" aria-haspopup="dialog" disabled={ocupada !== null} onClick={() => setTocada({ persona, grupo })}>{contenido}</button>
          : <div className="gm-fila">{contenido}</div>}
      </li>
    );
  };

  return (
    <>
      {porAprobar.length > 0 && (
        <Seccion titulo="Por aprobar" contador={porAprobar.length}>{porAprobar.map((p) => fila(p, 'por-aprobar'))}</Seccion>
      )}
      {espera.length > 0 && (
        <Seccion
          titulo="Lista de espera"
          contador={espera.length}
          accion={puede && lista.hueco && (
            <button type="button" className="gm-enlace" disabled={ocupada !== null} onClick={() => void hacer('hueco', () => ofrecerPlaza(sesionId))}>
              Ofrecer plaza
            </button>
          )}
        >
          {espera.map((p, i) => fila(p, 'espera', i + 1))}
        </Seccion>
      )}
      <HojaAcciones
        abierta={tocada !== null}
        titulo={tocada?.persona.nombre ?? ''}
        sub={tocada?.grupo === 'espera' ? 'En lista de espera' : 'Espera tu aprobación'}
        alCerrar={() => setTocada(null)}
        acciones={tocada ? accionesDe(tocada) : []}
      />
    </>
  );
}
