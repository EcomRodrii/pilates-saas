// El banner del Inicio de la app del estudio. Puro y sin imports: lo usan el esquema del tema, el servidor, el editor
// y la app. Los destinos son una lista cerrada: aquí no se admiten enlaces escritos a mano.

export const DESTINOS_BANNER = [
  { id: 'reservar', nombre: 'Las clases', ruta: '/reservar' },
  { id: 'bonos', nombre: 'Bonos y cuotas', ruta: '/comprar' },
  { id: 'comunidad', nombre: 'Comunidad', ruta: '/comunidad' },
  { id: 'instructores', nombre: 'El equipo', ruta: '/instructoras' },
] as const;
export const DESTINO_IDS = ['reservar', 'bonos', 'comunidad', 'instructores'] as const;
export type DestinoBanner = (typeof DESTINO_IDS)[number];

export const MAX_BANNER = { antetitulo: 40, titulo: 70, texto: 160, boton: 30 } as const;
export const OSCURECER_MIN = 20;
export const OSCURECER_MAX = 80;

export interface BannerApp {
  activo: boolean;
  antetitulo: string;
  titulo: string;
  tamano: 'normal' | 'grande';
  texto: string;
  boton: string;
  destino: DestinoBanner;
  boton2: string;
  destino2: DestinoBanner;
  imagenUrl: string | null;
  alineacion: 'izquierda' | 'centro';
  altura: 'baja' | 'media' | 'alta';
  oscurecer: number;
}

export const BANNER_NUEVO: BannerApp = {
  activo: true, antetitulo: '', titulo: '', tamano: 'normal', texto: '', boton: '', destino: 'reservar',
  boton2: '', destino2: 'bonos', imagenUrl: null, alineacion: 'izquierda', altura: 'media', oscurecer: 45,
};

/** Sin título ni imagen no hay nada que enseñar: la app no pinta una caja vacía. */
export const bannerVisible = (b: BannerApp | null | undefined): b is BannerApp =>
  !!b && b.activo && (b.titulo.trim() !== '' || b.imagenUrl !== null);

export const rutaDeDestino = (id: DestinoBanner) => DESTINOS_BANNER.find((d) => d.id === id)?.ruta ?? '/reservar';

export const mismoBanner = (a: BannerApp | null, b: BannerApp | null) => JSON.stringify(a) === JSON.stringify(b);

/**
 * La imagen de un banner solo puede ser una que este estudio haya subido a nuestro almacén (`subirImagenBanner`).
 * Se compara la URL ya resuelta, origen y ruta exacta: por comienzo de texto, un `..` acababa en el fichero de otro.
 */
export function esImagenDeBanner(url: string, studioId: string, baseSupabase: string): boolean {
  try {
    const u = new URL(url);
    const ruta = `/storage/v1/object/public/avatars/portal-${studioId}-banner-`;
    return !!studioId && u.origin === new URL(baseSupabase).origin && !u.username && !u.password && !u.search && !u.hash
      && u.pathname.startsWith(ruta) && /^\d+$/.test(u.pathname.slice(ruta.length));
  } catch {
    return false;
  }
}

export const MENSAJE_IMAGEN_AJENA = 'Esa imagen no es de tu estudio. Súbela desde el editor.';

/** Entre el editor y la vista previa (un marco de la misma web): el banner sin guardar. */
export const MENSAJE_BANNER = 'tentare:banner';
export const MENSAJE_BANNER_LISTO = 'tentare:banner-listo';
