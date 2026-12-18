// Hacia dónde se mueve la pantalla al ir de una ruta de la app de la alumna a otra.

export type Paso = 'app-adelante' | 'app-atras' | 'none';

const PESTANAS = ['/app/inicio', '/app/feed', '/app/bandeja', '/app/cuenta'];
/** Las secciones de un estudio, en el orden en que están en su cabecera. */
const SECCIONES = ['', '/reservar', '/comprar', '/regalo', '/comunidad'];

/** Profundidad de la pantalla y, entre hermanas de un estudio, su sitio. */
function sitio(ruta: string): { nivel: number; orden: number } {
  if (PESTANAS.includes(ruta)) return { nivel: 1, orden: 0 };
  const portal = /^\/portal\/[^/]+(\/.*)?$/.exec(ruta);
  if (portal) {
    const resto = (portal[1] ?? '').replace(/\/$/, '');
    const orden = SECCIONES.indexOf(resto);
    if (orden >= 0) return { nivel: 2, orden };
    return { nivel: 2 + resto.split('/').length - 1, orden: 0 };
  }
  return { nivel: ruta.split('/').length - 1, orden: 0 };
}

export function pasoEntre(desde: string, hasta: string): Paso {
  const a = sitio(desde);
  const b = sitio(hasta);
  if (a.nivel !== b.nivel) return b.nivel > a.nivel ? 'app-adelante' : 'app-atras';
  if (a.orden !== b.orden) return b.orden > a.orden ? 'app-adelante' : 'app-atras';
  return 'none';
}
