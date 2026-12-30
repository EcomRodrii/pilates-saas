import type { crearFlight } from './operacion.ts';

export type FlightManager = Pick<ReturnType<typeof crearFlight>, 'iniciar'>;

/** Una lectura lógica = un GET YA autorizado. No recibe identidad del navegador. */
export async function ejecutarLecturaManager<T>(
  flight: FlightManager | undefined,
  estudioIdAutorizado: string,
  leer: () => Promise<T>,
): Promise<T> {
  // Integración apagada: mismo resultado y misma excepción que la lectura actual.
  if (!flight) return leer();
  // Sin operacionId => UUID nuevo para cada GET, incluso si es una recarga/repetición HTTP.
  const operacion = flight.iniciar({ estudioId: estudioIdAutorizado, operacion: 'manager.read' });
  operacion.hito('accepted');
  operacion.hito('authorized');
  return operacion.ejecutar(async () => {
    // Los reintentos ya existentes DENTRO de leer comparten esta operación.
    // Flight no añade reintentos, cachés ni llamadas de negocio.
    const valor = await leer();
    operacion.hito('loaded');
    operacion.hito('completed');
    return valor;
  });
}
