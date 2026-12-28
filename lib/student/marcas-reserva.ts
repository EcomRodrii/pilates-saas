// Dos marcas de UN solo uso en `sessionStorage`, para lo que no puede decidir un parámetro de URL:
//
//  · «Compré el bono para la lista de espera de esta clase» (`pi`): si la entrega del bono tarda (el webhook), la
//    clase sigue pareciendo «sin nada con qué venir» y la pantalla volvería a ofrecer comprar otro. Con la marca, al
//    volver se retoma ESE pago (esperar la entrega → apuntarse) en vez de cobrar otro.
//  · «Reservar sola esta clase» (tras comprar en la tienda PARA ella): la ficha solo reserva sin otro toque si la marca
//    la puso la compra, en este navegador y hace poco. Un enlace con `?reservar=auto` (compartido, del historial) no
//    basta para reservar nada.
//
// Sin `sessionStorage` (modo privado estricto), no hay marca: lo de siempre (comprobar / abrir la hoja), nunca más.

const CLAVE_ESPERA = 'tentare:bono-para-espera';
const CLAVE_AUTO = 'tentare:reservar-sola';
export const VIDA_ESPERA_MS = 30 * 60_000;
export const VIDA_AUTO_MS = 10 * 60_000;

type Almacen = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const almacen = (): Almacen | null => {
  try { return typeof window === 'undefined' ? null : window.sessionStorage; } catch { return null; }
};
const leer = <T,>(a: Almacen | null, clave: string): T | null => {
  try { const v = a?.getItem(clave); return v ? (JSON.parse(v) as T) : null; } catch { return null; }
};
const escribir = (a: Almacen | null, clave: string, v: unknown) => { try { a?.setItem(clave, JSON.stringify(v)); } catch { /* sin almacén */ } };
const borrar = (a: Almacen | null, clave: string) => { try { a?.removeItem(clave); } catch { /* sin almacén */ } };

type MarcaEspera = { studioId: string; claseId: string; pi: string; en: number };

export function anotarBonoParaEspera(studioId: string, claseId: string, pi: string, ahora = Date.now(), a = almacen()) {
  escribir(a, CLAVE_ESPERA, { studioId, claseId, pi, en: ahora } satisfies MarcaEspera);
}

/** El pago del bono para la espera de ESTA clase, si se hizo hace menos de `VIDA_ESPERA_MS`. */
export function bonoParaEsperaPendiente(studioId: string, claseId: string, ahora = Date.now(), a = almacen()): string | null {
  const m = leer<MarcaEspera>(a, CLAVE_ESPERA);
  if (!m || m.studioId !== studioId || m.claseId !== claseId || typeof m.pi !== 'string') return null;
  if (!(ahora - m.en >= 0 && ahora - m.en < VIDA_ESPERA_MS)) { borrar(a, CLAVE_ESPERA); return null; }
  return m.pi;
}

export function olvidarBonoParaEspera(a = almacen()) { borrar(a, CLAVE_ESPERA); }

/** De quién y para qué es la compra: estudio, ficha de la persona y clase. */
export type ParaQuien = { studioId: string; socioId: string; claseId: string };
type MarcaAuto = ParaQuien & { en: number };

/** Solo al continuar desde una compra que el servidor ya ha dado por entregada. */
export function anotarReservaSola({ studioId, socioId, claseId }: ParaQuien, ahora = Date.now(), a = almacen()) {
  escribir(a, CLAVE_AUTO, { studioId, socioId, claseId, en: ahora } satisfies MarcaAuto);
}

/** ¿La dejó una compra de ESTA cuenta, en ESTE estudio, para ESTA clase y hace poco? Se gasta al mirarla, valga o no. */
export function tomarReservaSola({ studioId, socioId, claseId }: ParaQuien, ahora = Date.now(), a = almacen()): boolean {
  const m = leer<MarcaAuto>(a, CLAVE_AUTO);
  borrar(a, CLAVE_AUTO);
  return !!m && !!socioId && m.studioId === studioId && m.socioId === socioId && m.claseId === claseId
    && ahora - m.en >= 0 && ahora - m.en < VIDA_AUTO_MS;
}
