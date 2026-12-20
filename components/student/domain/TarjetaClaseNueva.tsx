'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { usePortalHrefSiHay } from '@/components/student/contexto';
import { Foto } from '@/components/student/ui/Foto';
import { CaraInstructora } from '@/components/student/domain/InstructorCard';
import { TRANSICION_ADELANTE } from '@/lib/student/transiciones';
import type { Clase, Instructora } from '@/lib/student/tipos';

/** La clase en el diseño nuevo: foto y nombre, quién la da con su cara, sus datos en dos columnas y un solo botón. */
export function TarjetaClaseNueva({ clase, instructora, cuando, chip, texto, destino, destinoBoton, onReservar, detalle, finalizada, reserva, onAbrir }: {
  clase: Pick<Clase, 'id' | 'nombre' | 'hora' | 'duracionMin' | 'sala' | 'fotoUrl' | 'plazasLibres'>;
  instructora?: Pick<Instructora, 'nombre' | 'fotoUrl' | 'iniciales'>;
  cuando: string; chip?: ReactNode;
  /** El botón cuando no se puede reservar aquí mismo: lleva a la ficha (o a `destino`). */
  texto: string; destino?: string;
  /** Solo el botón: la ficha con la hoja de reserva ya abierta (la foto y el nombre siguen yendo a la ficha). */
  destinoBoton?: string;
  onReservar?: () => void;
  /** Bajo «Reservar clase»; sin él, las plazas que quedan. */
  detalle?: string;
  /** La clase ya pasó: la referencia pone un botón gris «Finalizada» a todo el ancho y ningún reservar. El chip «Terminada» sigue en el DOM (lectores y pruebas). */
  finalizada?: boolean;
  /** Ya es suya: arriba se llega a la reserva y el botón la cancela (con su confirmación, en Mis clases). */
  reserva?: { href: string; onCancelar: () => void };
  /**
   * Fuera de la app (la página de reservas): sin rutas. La tarjeta entera y su botón (`texto` + `detalle`) abren la ficha
   * aquí mismo.
   */
  onAbrir?: { abrir: () => void; etiqueta: string; suave?: boolean };
}) {
  const href = usePortalHrefSiHay();
  const ficha = destino ?? href('/reservar/' + clase.id);
  const plazas = clase.plazasLibres === 1 ? '1 plaza' : `${clase.plazasLibres} plazas`;
  // Si el botón ya dice cuántas quedan, la etiqueta de arriba repite (sigue en el DOM para lectores y pruebas).
  const enBoton = !finalizada && !reserva && !detalle && (!!onReservar || texto === 'Reservar clase');
  const arriba = (
    <>
        <span aria-hidden className="tarjeta-clase__foto" data-testid="foto-clase">
          <Foto src={clase.fotoUrl} ancho={72} alto={72} sizes="72px" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
        </span>
        <span className="tarjeta-clase__titulo">
          <span className="tarjeta-clase__nombre">{clase.nombre}</span>
        </span>
        {reserva ? <span className="tarjeta-clase__suya">{chip}<span className="tarjeta-clase__ver">Ver reserva ›</span></span> : chip}
    </>
  );
  return (
    <div className={'tarjeta-clase' + (onAbrir ? ' reserva-slot-row' : '')} onClick={onAbrir?.abrir} data-testid="fila-horario" data-clase={clase.id} data-finalizada={finalizada ? '' : undefined} data-plazas-en-boton={enBoton ? '' : undefined}>
      {onAbrir ? (
        <div className="tarjeta-clase__arriba">{arriba}</div>
      ) : (
        <Link href={reserva?.href ?? ficha} transitionTypes={TRANSICION_ADELANTE} className="tarjeta-clase__arriba">
          {arriba}
        </Link>
      )}
      <div className="tarjeta-clase__datos">
        <span className="tarjeta-clase__columna">
          <span className="t-num tarjeta-clase__cuando">{cuando}</span>
          <span className="t-num">{clase.duracionMin} min</span>
        </span>
        <span className="tarjeta-clase__columna">
          {instructora && (
            <span className="tarjeta-clase__quien">
              <CaraInstructora i={instructora} lado={22} />
              <span>{instructora.nombre}</span>
            </span>
          )}
          {clase.sala && <span>{clase.sala}</span>}
        </span>
      </div>
      {onAbrir ? (
        <button type="button" className={'tap boton-suave' + (onAbrir.suave ? '' : ' boton-suave--fuerte')} aria-label={onAbrir.etiqueta}>
          {texto}
          {detalle && <small>{detalle}</small>}
        </button>
      ) : finalizada ? (
        <Link href={ficha} transitionTypes={TRANSICION_ADELANTE} className="tap boton-suave boton-suave--finalizada" aria-label={`Finalizada: ${clase.nombre} a las ${clase.hora}`}>Finalizada</Link>
      ) : reserva ? (
        <button type="button" className="tap boton-suave boton-suave--cancelar" aria-label={`Cancelar reserva: ${clase.nombre} a las ${clase.hora}`} onClick={reserva.onCancelar}>
          Cancelar reserva
        </button>
      ) : onReservar ? (
        <button type="button" className="tap boton-suave boton-suave--fuerte" aria-label={`Reservar ${clase.nombre} a las ${clase.hora}`} onClick={onReservar}>
          Reservar clase
          <small>{detalle ?? plazas}</small>
        </button>
      ) : (
        <Link
          href={destinoBoton ?? ficha} transitionTypes={TRANSICION_ADELANTE}
          className={'tap boton-suave' + (texto === 'Reservar clase' ? ' boton-suave--fuerte' : '')}
          aria-label={destinoBoton ? `${texto}: ${clase.nombre} a las ${clase.hora}` : undefined}
        >
          {texto}
          {enBoton && <small>{plazas}</small>}
        </Link>
      )}
    </div>
  );
}
