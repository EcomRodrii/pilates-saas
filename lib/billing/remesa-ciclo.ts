// ROOM 58 · Ciclo de vida de una remesa SEPA y QUIÉN puede afirmar cada paso (puro).
export type EstadoRemesa = 'GENERADA' | 'DESCARGADA' | 'ENVIADA' | 'ACEPTADA' | 'PROCESADA' | 'RECHAZADA';
export type OrigenEvento = 'sistema' | 'registro_manual' | 'fichero_banco';

const ORDEN: Record<EstadoRemesa, number> = { GENERADA: 0, DESCARGADA: 1, ENVIADA: 2, ACEPTADA: 3, PROCESADA: 4, RECHAZADA: 5 };

/** Origen exigido para llegar a cada estado: el banco solo lo afirma un fichero del banco; el envío, el registro manual. */
export const ORIGEN_DE: Record<EstadoRemesa, OrigenEvento> = {
  GENERADA: 'sistema', DESCARGADA: 'sistema', ENVIADA: 'registro_manual',
  ACEPTADA: 'fichero_banco', PROCESADA: 'fichero_banco', RECHAZADA: 'fichero_banco',
};

/** Solo se avanza; PROCESADA y RECHAZADA no se pisan entre sí (un banco que se contradice requiere revisión humana). */
export function transicionPermitida(actual: EstadoRemesa, nuevo: EstadoRemesa): boolean {
  if (actual === nuevo) return false;
  if (actual === 'PROCESADA' || actual === 'RECHAZADA') return false;
  if (nuevo === 'RECHAZADA') return true;
  return ORDEN[nuevo] > ORDEN[actual];
}

/** Lo que la pantalla puede decir. «Enviada» sin evidencia del banco NO existe. */
export function textoEstadoRemesa(estado: EstadoRemesa): string {
  switch (estado) {
    case 'GENERADA': return 'Fichero generado (aún no descargado)';
    case 'DESCARGADA': return 'Fichero descargado. Falta subirlo al banco y registrarlo';
    case 'ENVIADA': return 'Subida al banco registrada por el estudio (el banco aún no lo ha confirmado)';
    case 'ACEPTADA': return 'El banco aceptó el fichero (según el fichero del banco importado)';
    case 'PROCESADA': return 'El banco la procesó (según el fichero del banco importado)';
    case 'RECHAZADA': return 'El banco rechazó el fichero (según el fichero del banco importado)';
  }
}
