// Con sesión y sin ficha en el estudio se puede MIRAR (inicio, horario, una clase, bonos): la ficha
// se crea al reservar (fundador, 8-dic-2026; app nueva). Todo lo demás sigue pidiendo el alta.
const ABIERTAS = ['', '/calendario', '/reservar', '/comprar', '/bonos', '/instructoras'];

/** `base` es la raíz del estudio (`/portal/<slug>`). */
export function abiertaSinFicha(ruta: string, base: string): boolean {
  const limpia = ruta.split(/[?#]/)[0].replace(/\/$/, '');
  if (limpia !== base && !limpia.startsWith(`${base}/`)) return false;
  const resto = limpia.slice(base.length);
  if (ABIERTAS.includes(resto)) return true;
  // La ficha de UNA clase; «confirmación» es de quien ya ha reservado.
  return /^\/reservar\/[^/]+$/.test(resto) && resto !== '/reservar/confirmacion';
}
