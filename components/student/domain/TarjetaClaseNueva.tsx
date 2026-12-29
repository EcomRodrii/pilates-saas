'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { usePortalHref } from '@/components/student/contexto';
import { Foto } from '@/components/student/ui/Foto';
import { CaraInstructora } from '@/components/student/domain/InstructorCard';
import { textoDuracion } from '@/lib/student/ficha-clase-textos';
import { TRANSICION_ADELANTE } from '@/lib/student/transiciones';
import type { Clase, Instructora } from '@/lib/student/tipos';

/** La clase en el diseño nuevo: foto y nombre, quién la da con su cara, sus datos en dos columnas y un solo botón. */
export function TarjetaClaseNueva({ clase, instructora, cuando, chip, principal, texto, destino, destinoBoton, onReservar, detalle, finalizada, reserva }: {
  clase: Clase; instructora?: Instructora; cuando: string; chip?: ReactNode;
  /** El botón cuando no se puede reservar aquí mismo: lleva a la ficha (o a `destino`). */
  /** El botón principal de la pantalla: toma el color de botón del estudio. */
  principal?: boolean;
  texto: string; destino?: string;
  /** Solo el botón: la ficha con la hoja de reserva ya abierta (la foto y el nombre siguen yendo a la ficha). */
  destinoBoton?: string;
  onReservar?: () => void;
  /** Bajo «Reservar ahora»; sin él, las plazas que quedan. */
  detalle?: string;
  /** La clase ya pasó: la referencia pone un botón gris «Finalizada» a todo el ancho y ningún reservar. El chip «Terminada» sigue en el DOM (lectores y pruebas). */
  finalizada?: boolean;
  /** Ya es suya: arriba se llega a la reserva y el botón la cancela (con su confirmación, en Mis clases). */
  reserva?: { href: string; onCancelar?: () => void };
}) {
  const href = usePortalHref();
  const ficha = destino ?? href('/reservar/' + clase.id);
  const plazas = clase.plazasLibres === 1 ? '1 plaza' : `${clase.plazasLibres} plazas`;
  // Si el botón ya dice cuántas quedan, la etiqueta de arriba repite (sigue en el DOM para lectores y pruebas).
  const enBoton = !finalizada && !reserva && !detalle && (!!onReservar || texto === 'Reservar ahora');
  return (
    <div className="tarjeta-clase" data-testid="fila-horario" data-clase={clase.id} data-finalizada={finalizada ? '' : undefined} data-plazas-en-boton={enBoton ? '' : undefined}>
      <Link href={reserva?.href ?? ficha} transitionTypes={TRANSICION_ADELANTE} className="tarjeta-clase__arriba">
        <span aria-hidden className="tarjeta-clase__foto" data-testid="foto-clase" style={{ position: 'relative' }}>
          <Foto src={clase.fotoUrl} ancho={54} alto={54} sizes="54px" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
          {/* El logo propio de la clase, en la esquina de su foto. Sin logo no se pinta nada. */}
          {clase.logoUrl && (
            <span data-testid="logo-clase" style={{ position: 'absolute', right: 5, bottom: 5, width: 20, height: 20, borderRadius: 6, background: `url(${clase.logoUrl}) center/cover`, border: '1px solid var(--border)' }} />
          )}
        </span>
        <span className="tarjeta-clase__titulo">
          <span className="tarjeta-clase__nombre">{clase.nombre}</span>
        </span>
        {reserva ? <span className="tarjeta-clase__suya">{chip}<span className="tarjeta-clase__ver">Ver reserva ›</span></span> : chip}
      </Link>
      <div className="tarjeta-clase__datos">
        <span className="tarjeta-clase__columna">
          <span className="t-num tarjeta-clase__cuando">{cuando}</span>
          <span className="t-num">{textoDuracion(clase.duracionMin)}</span>
        </span>
        <span className="tarjeta-clase__columna">
          {instructora && (
            <span className="tarjeta-clase__quien">
              <CaraInstructora i={instructora} lado={16} />
              <span>{instructora.nombre}</span>
            </span>
          )}
          {clase.sala && <span>{clase.sala}</span>}
        </span>
      </div>
      {finalizada ? (
        <Link href={ficha} transitionTypes={TRANSICION_ADELANTE} className="tap boton-suave boton-suave--finalizada" aria-label={`Finalizada: ${clase.nombre} a las ${clase.hora}`}>Finalizada</Link>
      ) : reserva?.onCancelar ? (
        <button type="button" className="tap boton-suave boton-suave--cancelar" aria-label={`Cancelar reserva: ${clase.nombre} a las ${clase.hora}`} onClick={reserva.onCancelar}>
          Cancelar reserva
        </button>
      ) : onReservar ? (
        <button type="button" className="tap boton-suave boton-suave--lista" aria-label={`Reservar ${clase.nombre} a las ${clase.hora}`} onClick={onReservar}>
          Reservar ahora
          <small>{detalle ?? plazas}</small>
        </button>
      ) : (
        <Link
          href={reserva?.href ?? destinoBoton ?? ficha} transitionTypes={TRANSICION_ADELANTE}
          className={'tap boton-suave' + (principal ? ' boton-suave--fuerte' : texto === 'Reservar ahora' ? ' boton-suave--lista' : '')}
          aria-label={destinoBoton ? `${texto}: ${clase.nombre} a las ${clase.hora}` : undefined}
        >
          {texto}
          {enBoton && <small>{plazas}</small>}
        </Link>
      )}
    </div>
  );
}
