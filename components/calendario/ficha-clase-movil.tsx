'use client';

// La ficha de una clase en el teléfono con el diseño aprobado: casi a pantalla completa, con el estado y las cifras arriba y
// quién viene debajo. Los mismos datos y las mismas acciones que al lado de la rejilla.

import { Ellipsis, Repeat } from 'lucide-react';
import { Cifra, Cifras, Hoja, Periodo, Sello, Tarjeta, type Tono } from '@/components/movil/piezas';
import { MenuAcciones } from '@/components/ui/menu-acciones';
import type { FichaClaseProps, PestanaFicha } from '@/components/calendario/ficha-clase';

const TONO: Record<NonNullable<FichaClaseProps['pastilla']>['tono'], Tono | undefined> = { exito: 'verde', aviso: 'amarillo', peligro: 'rosa', neutro: undefined };

export function FichaClaseMovil(p: FichaClaseProps & { pestanas: ReadonlyArray<{ id: PestanaFicha; texto: string }>; activa: PestanaFicha }) {
  return (
    <Hoja
      grande abierta={p.abierta} titulo={p.titulo} etiqueta={`Clase: ${p.titulo}`} alCerrar={p.onCerrar}
      accion={p.menu.length > 0 ? (
        <MenuAcciones acciones={p.menu} pie={p.pieMenu} titulo={p.titulo} ancho="ancho" etiqueta="Más acciones de la clase" boton={<Ellipsis size={24} aria-hidden />} claseBoton="mv-redondo mv-vidrio" />
      ) : undefined}
    >
      <div data-testid="ficha-clase" className="mv-ficha-clase">
        <Periodo texto={p.cuando} anterior="Clase anterior" siguiente="Clase siguiente" alAnterior={p.onAnterior} alSiguiente={p.onSiguiente} />
        <div data-testid="ficha-clase-cabeza">
          <Tarjeta dentro etiqueta="Estado de la clase">
            <div className="mv-estado">
              <span><i className="mv-punto" style={{ background: p.color }} aria-hidden />{p.donde}</span>
              {p.pastilla && <span data-testid="estado-clase"><Sello tono={TONO[p.pastilla.tono]}>{p.pastilla.texto}</Sello></span>}
            </div>
            {p.cifra && <p className="mv-gris">{p.cifra}</p>}
            {p.repeticion && <p className="mv-gris" data-testid="repeticion-clase"><Repeat size={14} className="mv-en-linea" aria-hidden /> {p.repeticion}</p>}
            {p.explicacion && <div className="mv-hueco">{p.explicacion}</div>}
          </Tarjeta>
        </div>
        {p.cifras && (
          <div data-testid="cifras-clase">
            <Cifras>
              <Cifra que="Apuntadas" cuanto={p.cifras.apuntadas} />
              <Cifra que="En espera" cuanto={p.cifras.enEspera} />
              <Cifra que="Por aprobar" cuanto={p.cifras.porAprobar} />
              <Cifra que="Canceladas" cuanto={p.cifras.canceladas} />
            </Cifras>
          </div>
        )}
        {p.principal && <div className="mv-adapta mv-principal">{p.principal}</div>}
        <div className="mv-chips" role="tablist" aria-label="Qué ver de la clase">
          {p.pestanas.map(t => (
            <button key={t.id} type="button" role="tab" aria-selected={p.activa === t.id} onClick={() => p.onPestana(t.id)}>
              {t.texto}{t.id === 'clientas' && <small>{p.nClientas}</small>}
            </button>
          ))}
        </div>
        <div role="tabpanel">
          {p.activa === 'clientas' ? p.clientas : <div className="mv-adapta">{p.activa === 'plazas' ? p.plazas : p.sustituciones}</div>}
        </div>
      </div>
    </Hoja>
  );
}
