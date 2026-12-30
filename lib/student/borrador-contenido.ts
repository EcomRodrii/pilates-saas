// El contenido del Inicio que el estudio está editando (mensaje destacado y tarjetas), tal y como debe verse en la app
// de la vista previa. Viaja del panel al iframe con `postMessage`: no se guarda ni se publica, y no lleva datos de nadie.
import { estadoTarjeta } from '../configuracion/contenido-app.ts';
import { tarjetasDescubre, type TarjetaDescubre } from './descubre.ts';
import type { BannerPortal } from '../types';

export const MENSAJE_CONTENIDO = 'tentare:contenido';
export const MENSAJE_CONTENIDO_LISTO = 'tentare:contenido-listo';

/** Una tarjeta en la vista previa: la de la app y, si se está editando, cómo está. */
export interface TarjetaEnVista {
  id: string;
  /** `null` = sin foto: en la app no sale y aquí se pinta un hueco. */
  t: TarjetaDescubre | null;
  titulo: string;
  editando: boolean;
  /** ¿Sale hoy en su app? La que no, solo se ve aquí, y solo mientras se edita. */
  sale: boolean;
}

export interface ContenidoEnBorrador {
  /** `null` = sin franja, como en la app. */
  mensaje: string | null;
  tarjetas: TarjetaEnVista[];
  /** Qué se está editando: hasta ahí baja la vista. Sin él (se está en otra sección), no se mueve. */
  foco?: 'tarjetas' | 'mensaje';
}

/**
 * Las tarjetas de la vista previa: las que salen hoy y, además, la que se está editando aunque no salga (oculta, fuera
 * de fechas o sin foto), para verla antes de publicarla. Las demás ocultas no se pintan, como en su app.
 */
export function tarjetasEnVista(tarjetas: readonly BannerPortal[], editando: string | null, hoy: string): TarjetaEnVista[] {
  return tarjetas.flatMap((t) => {
    const sale = estadoTarjeta(t, hoy).sale;
    if (!sale && t.id !== editando) return [];
    // Con su foto y sin fechas: la que hoy no toca también se tiene que ver.
    const [real] = tarjetasDescubre([{ ...t, fechaInicio: null, fechaFin: null }], hoy);
    return [{ id: t.id, t: real ?? null, titulo: t.titulo ?? '', editando: t.id === editando, sale }];
  });
}
