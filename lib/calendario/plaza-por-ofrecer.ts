// ¿Queda una plaza que ofrecer a la lista de espera? Decide el botón de la ficha
// de la clase en el Calendario. Una plaza ya ofrecida no está libre: se espera a
// que contesten o a que se pase el plazo. Es el criterio del servidor
// (`huecoParaEspera`), que es quien decide de verdad; aquí, para no enseñar un
// botón que va a contestar que no.
//
// Import relativo con extensión `.ts`: lo prueba `node --test`.

import type { Reserva } from '../types.ts';
import { ofertaVigente } from '../reservar/mis-reservas.ts';

export function quedaPlazaPorOfrecer(p: {
  reservas: readonly Pick<Reserva, 'estado' | 'ofertaExpiraEn'>[];
  /** Plazas ocupadas: confirmadas + vinieron. */
  apuntadas: number;
  aforoMaximo: number;
  ahoraMs: number;
}): boolean {
  const enEspera = p.reservas.filter((r) => r.estado === 'LISTA_ESPERA');
  const ofrecidas = enEspera.filter((r) => ofertaVigente(r.estado, r.ofertaExpiraEn, p.ahoraMs)).length;
  return enEspera.length > ofrecidas && p.apuntadas + ofrecidas < p.aforoMaximo;
}
