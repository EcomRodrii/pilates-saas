'use client';



import { usePortalHref } from '@/components/student/contexto';
import type { Clase, Disponibilidad, Instructora } from '@/lib/student/tipos';
import type { EstadoTemporal } from '@/lib/student/fila-horario';

import { horaCorta } from '@/lib/student/ficha-clase-textos';
import { horaFin } from '@/lib/student/formato';
import { EstadoDeClase } from '@/components/student/domain/EstadoDeClase';


import { TarjetaClaseNueva } from '@/components/student/domain/TarjetaClaseNueva';

/**
 * La fila de una clase en el HORARIO, copia de la maqueta de los cuatro iPhones (fundador, 19-oct-2026): la foto de la
 * clase a la izquierda, el nombre, «08:00 · 50 min» con su reloj, la sala y la instructora con su cara; a la derecha, el
 * chip de plazas (`EstadoDeClase`: en curso, terminada o «se abre…» cuando toca) y la flecha. Toda la fila lleva a la
 * ficha. Cuando la clase se reserva sin pagar nada hoy (`accionDeFila`), en lugar de la flecha va «Reservar», que abre
 * la MISMA hoja que la ficha (5-dic-2026: reservar en dos toques). Inicio y Calendario siguen con `ClassCard`.
 *
 * La foto es la de la clase (`fotoUrl`: la del tipo, la de su sala o la de por defecto de su disciplina), como en la
 * maqueta: antes solo se ponía la foto PROPIA y las demás filas salían con una inicial.
 */
export function FilaHorario({ clase, instructora, estado, temporal, onReservar, usaRecuperacion = false, semanaLlena = false, atajoFicha, reserva }: {
  clase: Clase; instructora?: Instructora; estado: Disponibilidad; temporal: EstadoTemporal;
  /** Solo cuando se puede ofrecer el atajo; sin él, la flecha. */
  onReservar?: () => void;
  /** El «Reservar» gasta una de sus recuperaciones: se dice en el propio botón. */
  usaRecuperacion?: boolean;
  /** Ya tiene sus clases de la semana y no le quedan recuperaciones: se dice, en vez de un «Ver clase» sin explicación. */
  semanaLlena?: boolean;
  /** Se puede reservar (o apuntarse a la espera) pero antes hay que pagar o elegir sitio: el botón abre la ficha con la
   *  hoja ya puesta. Solo en el diseño nuevo. */
  atajoFicha?: 'reservar' | 'espera';
  /** Su reserva de esta clase, mientras aún se puede cancelar. Solo en el diseño nuevo. */
  reserva?: { href: string; onCancelar?: () => void };
}) {
  const href = usePortalHref();
  const suya = estado === 'reservada';
  return (
      <TarjetaClaseNueva
        clase={clase} instructora={instructora} onReservar={onReservar} reserva={reserva}
        cuando={temporal === 'en-curso' ? `${horaCorta(clase.hora)} · hasta ${horaCorta(horaFin(clase.hora, clase.duracionMin))}` : horaCorta(clase.hora)}
        chip={<EstadoDeClase clase={clase} estado={estado} temporal={temporal} compacta />}
        texto={suya ? 'Ver reserva' : semanaLlena ? 'Ya tienes tus clases de la semana'
          : atajoFicha === 'reservar' ? 'Reservar ahora' : atajoFicha === 'espera' ? 'Apuntarme a la lista de espera' : 'Ver clase'}
        destinoBoton={atajoFicha ? href(`/reservar/${clase.id}?reservar=1`) : undefined}
        detalle={usaRecuperacion ? 'Usa tu recuperación' : undefined}
        finalizada={temporal === 'terminada' && !suya}
      />
  );
}
