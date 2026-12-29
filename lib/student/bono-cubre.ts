// ¿Qué bono sirve para ESTA clase? Sin `@/`; imports relativos con `.ts` (lo prueba `node --test`).
// Y ¿es una cuota? (`esCuota`): una sola definición para toda la app.
//
// Un plan puede estar acotado a ciertos tipos de clase (`plan_tipos_clase`), y
// el servidor lo aplica al reservar (`planCubreTipoClase`, lib/bono-logic.ts).
// La app elegía «el primer bono activo con saldo» sin mirar eso, así que a una
// socia con bono de Mat le decía «No pagas nada hoy» en un Reformer y el
// servidor rechazaba la reserva. Aquí se aplica la MISMA regla.

import { bolsaDe, porQueNoPaga, rechazoDeBonoCombinado } from '../bolsas.ts';
import type { Bolsa } from '../types.ts';

export interface BonoMin {
  /** Comprado y sin empezar: no cubre ninguna clase todavía. */
  empiezaEl?: string;
  estado: string;
  creditosUsados: number;
  creditosTotales: number;
  /** Vacío o ausente = sirve para cualquier tipo de clase. */
  tiposClaseIds?: string[];
  /** Para ordenar igual que el servidor. Ausente = sin caducidad. */
  expiraEn?: string | null;
  /** Desempate estable, igual que el servidor. */
  id?: string;
  /**
   * El tipo de su plan (`planes_tarifa.tipo`): `MENSUAL` es una cuota; `BONO` y `PUNTUAL`, sesiones que se gastan.
   * Ausente o `null` = no se sabe (sin plan, o un tipo que la app no conoce).
   */
  tipoPlan?: string | null;
  /** Bono combinado: el saldo de cada actividad. Una clase solo se paga con la suya. */
  bolsas?: Bolsa[];
}

/**
 * ¿Es una CUOTA? Una sola definición para toda la app (la fila corta, la del horario, la hoja, «Cómo vienes»…).
 *
 * Manda el tipo del plan, como en el servidor (`elegirBono`, lib/bono-logic.ts): una `MENSUAL` es cuota tenga o no
 * contador, y un bono sin límite que NO es mensual no lo es. Solo cuando el tipo no se sabe se deduce del contador
 * (ilimitado = cuota), que es lo único que la app miraba antes.
 */
export function esCuota(b: Pick<BonoMin, 'creditosTotales' | 'tipoPlan'> | null | undefined): boolean {
  if (!b) return false;
  if (b.tipoPlan != null) return b.tipoPlan === 'MENSUAL';
  return !Number.isFinite(b.creditosTotales);
}

/** La regla del servidor: sin tipos declarados, el plan vale para todo. */
export function cubreTipo(b: Pick<BonoMin, 'tiposClaseIds'>, tipoClaseId: string | null | undefined): boolean {
  const tipos = b.tiposClaseIds;
  if (!tipos || tipos.length === 0) return true;
  if (!tipoClaseId) return true;
  return tipos.includes(tipoClaseId);
}

/**
 * ¿Le queda saldo? El ilimitado llega con `creditosTotales: Infinity` (`bonoDeSuscripcion`) y pasa por la comparación.
 *
 * La rama `creditosTotales === 0` es solo DEFENSA: desde que el bono lleva su saldo real (`max(plan, restantes)`), uno
 * activo con sesiones nunca llega con 0. Si llegara (un bono construido a mano), se trata como antes: sin contador.
 */
function tieneSaldo(b: BonoMin): boolean {
  return b.creditosTotales === 0 || b.creditosUsados < b.creditosTotales;
}

/**
 * El bono tal como lo ve ESTA clase, o `null` si no la paga. En uno combinado, con el saldo de la bolsa de su
 * actividad: así «Te quedan 2» dice lo que le queda para esta clase y no la suma con las de otras. `dia` es el de la
 * clase (YYYY-MM-DD del estudio): un bono combinado no paga una clase posterior a su caducidad.
 */
function vistoDesdeLaClase<T extends BonoMin>(b: T, tipoClaseId: string | null | undefined, dia: string | null | undefined): T | null {
  if (!b.bolsas) return tieneSaldo(b) && cubreTipo(b, tipoClaseId) ? b : null;
  const bolsa = bolsaDe(b.bolsas, tipoClaseId);
  if (!bolsa || porQueNoPaga({ bolsas: b.bolsas, fechaFin: b.expiraEn ?? null }, { tipoClaseId, hoyISO: '', diaClaseISO: dia })) return null;
  return {
    ...b, tiposClaseIds: bolsa.tipos, creditosTotales: bolsa.sesiones, creditosUsados: bolsa.sesiones - bolsa.restantes,
    sesionesDelPlan: bolsa.sesiones,
  };
}

/**
 * El bono que de verdad cubre esta clase, o `null`.
 *
 * ⚠️ ORDENA IGUAL QUE EL SERVIDOR, y eso no es un detalle: la que manda es
 * `elegirBono` (lib/bono-logic.ts) y su gemela en SQL `elegir_bono_consumible`
 * —primero el bono ACOTADO a tipos de clase, luego el que caduca antes, luego el
 * id— y esta función tiene que anunciar el mismo que se va a descontar.
 *
 * Esa regla cambió el 2-oct-2026 por decisión de producto (motor de derechos): antes
 * el servidor ordenaba solo por caducidad y la app, que había preferido el acotado,
 * se alineó con él para no anunciar un bono y descontar otro. Ahora el servidor
 * también prefiere el acotado («no gastar el comodín en balde») y la app lo hereda.
 * Aquí solo puede haber una regla.
 */
export function bonoParaClase<T extends BonoMin>(bonos: T[], tipoClaseId: string | null | undefined, dia?: string | null): T | null {
  const cuota = cuotaQueCubre(bonos, tipoClaseId);
  if (cuota) return cuota;
  const validos = bonos.flatMap((b) => (b.estado === 'activo' && !b.empiezaEl ? vistoDesdeLaClase(b, tipoClaseId, dia) ?? [] : []));
  if (validos.length === 0) return null;
  return [...validos].sort(compararPorElegibilidad)[0] ?? null;
}

/**
 * Con qué se pueden reservar varias semanas de una vez: un bono. `'cuota'` = la clase la cubre una cuota, y entonces no
 * se ofrece: la mensual gana (`elegirBono`) y el servidor contesta «sin-bono», también con su cupo agotado.
 */
export function bonoParaVariasSemanas<T extends BonoMin>(bonos: T[], tipoClaseId: string | null | undefined, dia?: string | null): T | 'cuota' | null {
  const b = bonoParaClase(bonos, tipoClaseId, dia);
  return b && esCuota(b) ? 'cuota' : b;
}

/**
 * LA MENSUAL GANA: si una cuota vigente cubre esta clase, la paga ella y no se descuenta ningún bono. Es la regla de
 * `elegirBono` (lib/bono-logic.ts, `cubiertaPorMensual`) y de su gemela en SQL, y no una tercera: misma vigencia (la
 * proyección ya la deja en `activo`), misma cobertura y el mismo silencio sin tipo de clase — sin saber DE QUÉ clase se
 * habla, el servidor no afirma que la cuota la cubra (así no regala una sesión al devolverla).
 *
 * Sin esto, con una cuota y un bono acotado a Reformer, la app anunciaba «Con tu bono · 1 sesión» y el servidor no
 * descontaba nada. El saldo no cuenta: el motor no gasta el contador de una cuota.
 */
function cuotaQueCubre<T extends BonoMin>(bonos: T[], tipoClaseId: string | null | undefined): T | null {
  if (!tipoClaseId) return null;
  const cuotas = bonos.filter((b) => b.estado === 'activo' && !b.empiezaEl && esCuota(b) && cubreTipo(b, tipoClaseId));
  return [...cuotas].sort(compararPorElegibilidad)[0] ?? null;
}

/**
 * El orden del servidor, copiado de `elegirBono` (lib/bono-logic.ts).
 *
 * Vive aquí y no se importa de allí porque este fichero no puede tener imports
 * con alias `@/` (ver la cabecera). El test de paridad lo ata a la fuente.
 */
export function compararPorElegibilidad(a: BonoMin, b: BonoMin): number {
  const ea = (a.tiposClaseIds?.length ?? 0) > 0 ? 0 : 1;
  const eb = (b.tiposClaseIds?.length ?? 0) > 0 ? 0 : 1;
  if (ea !== eb) return ea - eb;
  const fa = a.expiraEn ?? '9999-12-31';
  const fb = b.expiraEn ?? '9999-12-31';
  if (fa !== fb) return fa < fb ? -1 : 1;
  const ia = a.id ?? '';
  const ib = b.id ?? '';
  return ia < ib ? -1 : ia > ib ? 1 : 0;
}

/**
 * ¿Tiene bono activo con saldo pero NINGUNO cubre esta clase? Es el caso que
 * hay que explicar: «tienes bono, pero no vale para esta clase» no es lo mismo
 * que «no tienes bono».
 */
export function tieneBonoQueNoCubre(bonos: BonoMin[], tipoClaseId: string | null | undefined, dia?: string | null): boolean {
  const conSaldo = bonos.filter((b) => b.estado === 'activo' && !b.empiezaEl && tieneSaldo(b));
  return conSaldo.length > 0 && !conSaldo.some((b) => vistoDesdeLaClase(b, tipoClaseId, dia));
}

/**
 * Lo que se le dice cuando ninguno de sus bonos paga esta clase: el motivo exacto si es de un bono combinado (esa
 * actividad ya está gastada, caduca antes, ya caducó) y si no, el de siempre. `null` = no tiene bono del que hablar.
 * Mismas palabras que el rechazo del servidor (`rechazoDeBonoCombinado`).
 */
export function porQueNoCubreSuBono(
  bonos: BonoMin[], clase: { tipoClaseId: string | null | undefined; dia?: string | null }, hoy: string,
): string | null {
  const combinados = bonos.flatMap((b) => (b.bolsas && ['activo', 'agotado', 'expirado'].includes(b.estado)
    ? [{ socioId: '', estado: b.estado === 'expirado' ? 'EXPIRADA' : 'ACTIVA', fechaFin: b.expiraEn ?? null, bolsas: b.bolsas }] : []));
  const motivo = rechazoDeBonoCombinado('', combinados, { tipoClaseId: clase.tipoClaseId, hoyISO: hoy, diaClaseISO: clase.dia });
  if (motivo) return motivo.error;
  return tieneBonoQueNoCubre(bonos, clase.tipoClaseId, clase.dia) ? 'Tu bono no incluye este tipo de clase' : null;
}
