'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { usePortalHref } from '@/components/student/contexto';
import { Foto } from '@/components/student/ui/Foto';
import { Icono } from '@/components/student/ui/Icono';
import { TRANSICION_ADELANTE } from '@/lib/student/transiciones';
import type { Clase, Instructora } from '@/lib/student/tipos';

/** La clase en el diseño nuevo (la tarjeta de Momence): foto y nombre, cuatro datos y un solo botón. */
export function TarjetaClaseNueva({ clase, instructora, cuando, chip, texto, destino, destinoBoton, onReservar, detalle }: {
  clase: Clase; instructora?: Instructora; cuando: string; chip?: ReactNode;
  /** El botón cuando no se puede reservar aquí mismo: lleva a la ficha (o a `destino`). */
  texto: string; destino?: string;
  /** Solo el botón: la ficha con la hoja de reserva ya abierta (la foto y el nombre siguen yendo a la ficha). */
  destinoBoton?: string;
  onReservar?: () => void;
  /** Bajo «Reservar clase»; sin él, las plazas que quedan. */
  detalle?: string;
}) {
  const href = usePortalHref();
  const ficha = destino ?? href('/reservar/' + clase.id);
  return (
    <div className="tarjeta-clase" data-testid="fila-horario" data-clase={clase.id}>
      <Link href={ficha} transitionTypes={TRANSICION_ADELANTE} className="tarjeta-clase__arriba">
        <span aria-hidden className="tarjeta-clase__foto" data-testid="foto-clase">
          <Foto src={clase.fotoUrl} ancho={54} alto={54} sizes="54px" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
        </span>
        <span className="tarjeta-clase__nombre">{clase.nombre}</span>
        {chip}
      </Link>
      <div className="tarjeta-clase__datos">
        <span className="t-num">{cuando}</span>
        <span>{instructora && <><Icono nombre="perfil" tamano={15} />{instructora.nombre}</>}</span>
        <span>{clase.duracionMin} min</span>
        <span>{clase.sala}</span>
      </div>
      {onReservar ? (
        <button type="button" className="tap boton-suave" aria-label={`Reservar ${clase.nombre} a las ${clase.hora}`} onClick={onReservar}>
          Reservar clase
          <small>{detalle ?? (clase.plazasLibres === 1 ? '1 plaza' : `${clase.plazasLibres} plazas`)}</small>
        </button>
      ) : (
        <Link
          href={destinoBoton ?? ficha} transitionTypes={TRANSICION_ADELANTE} className="tap boton-suave"
          aria-label={destinoBoton ? `${texto}: ${clase.nombre} a las ${clase.hora}` : undefined}
        >
          {texto}
        </Link>
      )}
    </div>
  );
}
