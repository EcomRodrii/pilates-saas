// Nombre de usuario de cada cuenta de Tentare: se genera solo y es llamativo («lunaveloz482»).
// Puro: la tabla y la unicidad las lleva `nombres_usuario` (la base de datos manda en la unicidad).

const ADJ = ['Luna', 'Sol', 'Brisa', 'Coral', 'Nube', 'Ambar', 'Mar', 'Alba', 'Zen', 'Fenix', 'Lince', 'Trigo', 'Menta', 'Cielo', 'Roble', 'Aura', 'Bruma', 'Dalia', 'Olivo', 'Salvia'];
const ANI = ['Veloz', 'Fuerte', 'Ligera', 'Valiente', 'Serena', 'Audaz', 'Radiante', 'Salvaje', 'Feliz', 'Tenaz', 'Brava', 'Libre', 'Gacela', 'Zorro', 'Delfin', 'Colibri', 'Lobo', 'Halcon', 'Panda', 'Koala'];

/** Un nombre al azar; `azar` es 0 ≤ x < 1 (inyectable para los tests). */
export function generarNombreUsuario(azar: () => number = Math.random): string {
  const pick = <T,>(l: readonly T[]) => l[Math.floor(azar() * l.length)];
  return `${pick(ADJ)}${pick(ANI)}${100 + Math.floor(azar() * 900)}`.toLowerCase();
}

/** Lo que la alumna escribe en el buscador: sin «@», sin espacios, o `null` si no puede ser un nombre. */
export function normalizarBusqueda(texto: string): string | null {
  const limpio = texto.trim().replace(/^@+/, '');
  return /^[\p{L}\p{N}]{3,30}$/u.test(limpio) ? limpio : null;
}

/** Edición de un identificador nuevo. No limpia ni translitera entradas inválidas. */
export function normalizarNombreUsuario(texto: string): string | null {
  return texto.length >= 3 && texto.length <= 20 && !/[^A-Za-z0-9]/.test(texto) ? texto.toLowerCase() : null;
}
