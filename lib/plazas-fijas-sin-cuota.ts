// Lo que dice la ficha de una clienta con plaza fija al cancelar, pausar o dar de
// baja su cuota, según la política que eligió el estudio en Configuración
// («Cómo reservan mis alumnas» → «Si se queda sin cuota»). Tiene que decir lo que
// hace el código: `reservas_plaza_fija_sin_cuota` (migr 20260915215236) solo
// libera con LIBERAR, y el cron de penalizaciones no cobra con LIBERAR ni con
// MANTENER_SIN_PENALIZAR. En las tres, el motor no le reserva clases nuevas.
//
// Puro: se prueba con `node --test`.

import type { PoliticaPlazaFijaSinCuota } from './types.ts';

/**
 * Con AVISAR_Y_LIBERAR, los días que tiene para renovar desde el aviso (migr 20261020…_avisar_y_liberar): pasado ese día,
 * en el del estudio, sus clases fijas reservadas se liberan si sigue sin cuota.
 */
export const DIAS_PARA_RENOVAR_PLAZA_FIJA = 3;

/**
 * `cuando`: `'ahora'` = deja de tener cuota hoy (cancelar ahora, pausar);
 * `'al-final'` = la conserva hasta `fechaFin` (baja programada); `'elegir'` = la
 * ventana aún ofrece las dos cosas.
 */
export function textoPlazaFijaSinCuota(
  politica: PoliticaPlazaFijaSinCuota,
  cuando: 'ahora' | 'al-final' | 'elegir',
  fechaFin?: string | null,
  // Cuota repartida con clase fija: la baja al final del periodo la TERMINA (migr 20261224100000), no la guarda.
  terminaConLaCuota = false,
): string {
  if (terminaConLaCuota && cuando !== 'ahora') {
    const alFinal = `su clase fija termina ${fechaFin ? `el ${fechaFin}, ` : ''}con la cuota.`;
    if (cuando === 'al-final') return `S${alFinal.slice(1)}`;
    const ahora = textoPlazaFijaSinCuota(politica, 'ahora');
    return `Si le das de baja al final del periodo, ${alFinal} Si la cancelas ahora, ${ahora.charAt(0).toLowerCase()}${ahora.slice(1)}`;
  }
  const despues = fechaFin ? `después del ${fechaFin}` : 'después del final del periodo';
  switch (politica) {
    case 'AVISAR_Y_LIBERAR':
      return `Su clase fija se guarda. Le avisamos de que, si no renueva en ${DIAS_PARA_RENOVAR_PLAZA_FIJA} días, se liberan las clases que su clase fija ya tenía reservadas, sin penalización; mientras tanto no se le cobra si falta.`;
    case 'LIBERAR':
      if (cuando === 'ahora') {
        return 'Su clase fija se guarda, pero se liberan todas las clases que ya tenía reservadas, también las de estos días, sin penalización.';
      }
      if (cuando === 'al-final') {
        return `Su clase fija se guarda, pero se liberan las clases que tenía reservadas ${despues}, sin penalización.`;
      }
      return `Su clase fija se guarda, pero se liberan sus clases reservadas sin penalización: las de ${despues} si le das de baja, o todas desde hoy si la cancelas ahora.`;
    case 'MANTENER_SIN_PENALIZAR':
      return 'Su clase fija se guarda y conserva las clases ya reservadas; si no viene, no se le cobra penalización. No se le reservan clases nuevas.';
    case 'MANTENER':
      return 'Su clase fija se guarda y conserva las clases ya reservadas, con tus reglas de siempre. No se le reservan clases nuevas.';
  }
}

/**
 * El aviso de AVISAR_Y_LIBERAR (I-034). Con una baja ya programada la clienta sigue teniendo cuota: su clase fija llega
 * hasta `vigenteHasta` y en `liberarDesde` solo caen las reservas posteriores. Sin baja programada, el fin es `liberarDesde`.
 * Las dos fechas llegan ya escritas como las lee ella.
 */
export function avisoClaseFijaSinCuota(e: { liberarDesde: string; vigenteHasta: string | null }): { hasta: string; cierre: string } {
  if (e.vigenteHasta) {
    return {
      hasta: e.vigenteHasta,
      cierre: `Hasta ese día la conservas. Si no renuevas antes del ${e.liberarDesde}, ese día se cancelan las reservas posteriores, sin penalización.`,
    };
  }
  return {
    hasta: e.liberarDesde,
    cierre: 'Tu plan ya no está activo: si lo renuevas antes, la conservas; si no, se cancelan sus clases, sin penalización.',
  };
}
