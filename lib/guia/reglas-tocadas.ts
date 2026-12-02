// ─────────────────────────────────────────────────────────────────────────────
// ¿Ha tocado la propietaria las reglas de reserva y de cancelación? (2-dic-2026)
//
// Los dos pasos de reglas de la guía no tienen un dato «guardado»: el estudio nace con valores de
// serie y guardar los mismos no deja rastro. Lo que SÍ se puede ver es que un valor ya no es el de
// serie: eso es que alguien decidió. Un estudio real (SETU) tenía todas sus políticas configuradas y
// la tarjeta decía «0 de 2» porque la marca de «revisado» solo vivía en el navegador.
//
// Esto NO cambia ningún valor de serie: los lee de `reglasGuardadas({})`, que es la fuente.
// Límite conocido: quien guardó EXACTAMENTE los valores de serie no se detecta; para ella queda la
// marca manual (que ahora se guarda en el estudio, no en el navegador).
//
// Puro: se prueba con `node --test`.
// ─────────────────────────────────────────────────────────────────────────────
import type { Studio } from '../types.ts';
import { COLUMNAS_POR_TARJETA, reglasGuardadas, type TarjetaReglasId } from '../configuracion/reglas-reserva.ts';

/** Las tarjetas de Configuración → Reservas que cuenta cada paso de la guía. */
const TARJETAS_DE_RESERVA: readonly TarjetaReglasId[] = ['reservar', 'lista-de-espera'];
const TARJETAS_DE_CANCELACION: readonly TarjetaReglasId[] = ['cancelar-y-recuperar', 'si-se-cancela-una-clase', 'si-cancela-tarde-o-no-viene'];

function distintasDeSerie(s: Partial<Studio>, tarjetas: readonly TarjetaReglasId[]): boolean {
  const guardado = reglasGuardadas(s);
  const serie = reglasGuardadas({});
  return tarjetas.some(t => COLUMNAS_POR_TARJETA[t].some(c => guardado[c] !== serie[c]));
}

/** Los pasos de la guía (`reglas-reserva`, `reglas-cancelacion`) cuyas reglas ya no son las de serie. */
export function pasosDeReglasTocados(s: Partial<Studio> | null | undefined): string[] {
  if (!s) return [];
  const ids: string[] = [];
  if (distintasDeSerie(s, TARJETAS_DE_RESERVA)) ids.push('reglas-reserva');
  if (distintasDeSerie(s, TARJETAS_DE_CANCELACION)) ids.push('reglas-cancelacion');
  return ids;
}
