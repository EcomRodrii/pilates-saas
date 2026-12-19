'use client';

import { fechaCorta } from '@/lib/student/formato';

// Las piezas de la pantalla «Reserva» (la de la referencia): las comparten la de reservar con lo que tiene
// (`HojaReserva`) y la de pagar y reservar (`HojaPagarYReservar`), para que sean la MISMA pantalla a la vista.

/** La clase de la pantalla, con lo que pinta su tarjeta de arriba (lo opcional, si se sabe). */
export type ClaseDeLaReserva = {
  id: string; nombre: string; fecha: string; hora: string;
  duracionMin?: number | null; instructora?: string | null; lugar?: string | null; foto?: string | null;
  /** Minutos para aceptar una plaza que se libera; 0 = se entra sola. */
  plazoEsperaMin?: number;
};

/** Arriba, la clase: foto, nombre, cuándo, cuánto dura, con quién y dónde. */
export function TarjetaClase({ clase }: { clase: ClaseDeLaReserva }) {
  return (
    <section className="reserva__caja reserva__clase">
      <div className="reserva__clase-cabeza">
        {clase.foto
          // eslint-disable-next-line @next/next/no-img-element -- la foto de la clase, de cualquier origen
          ? <img src={clase.foto} alt="" className="reserva__clase-foto" loading="eager" decoding="async" />
          : <span aria-hidden className="reserva__clase-foto reserva__clase-foto--vacia" />}
        <h3>{clase.nombre}</h3>
      </div>
      <div className="reserva__clase-datos">
        <span>
          <span className="t-num">{fechaCorta(clase.fecha)} · {clase.hora}</span>
          {clase.duracionMin ? <small className="t-dim">{clase.duracionMin} min</small> : null}
        </span>
        {(clase.instructora || clase.lugar) && (
          <span>
            {clase.instructora && <span>{clase.instructora}</span>}
            {clase.lugar && <small className="t-dim">{clase.lugar}</small>}
          </span>
        )}
      </div>
    </section>
  );
}
