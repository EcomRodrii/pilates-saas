// Nombre de usuario de cada cuenta de Tentare: se genera solo y es llamativo («LunaVeloz482»).
// Puro: la tabla y la unicidad las lleva `nombres_usuario` (la base de datos manda en la unicidad).

const ADJ = ['Luna', 'Sol', 'Brisa', 'Coral', 'Nube', 'Ambar', 'Mar', 'Alba', 'Zen', 'Fénix', 'Lince', 'Trigo', 'Menta', 'Cielo', 'Roble', 'Aura', 'Bruma', 'Dalia', 'Olivo', 'Salvia'];
const ANI = ['Veloz', 'Fuerte', 'Ligera', 'Valiente', 'Serena', 'Audaz', 'Radiante', 'Salvaje', 'Feliz', 'Tenaz', 'Brava', 'Libre', 'Gacela', 'Zorro', 'Delfín', 'Colibrí', 'Lobo', 'Halcón', 'Panda', 'Koala'];

/** Un nombre al azar; `azar` es 0 ≤ x < 1 (inyectable para los tests). */
export function generarNombreUsuario(azar: () => number = Math.random): string {
  const pick = <T,>(l: readonly T[]) => l[Math.floor(azar() * l.length)];
  return `${pick(ADJ)}${pick(ANI)}${100 + Math.floor(azar() * 900)}`;
}

/** Lo que la alumna escribe en el buscador: sin «@», sin espacios, o `null` si no puede ser un nombre. */
export function normalizarBusqueda(texto: string): string | null {
  const limpio = texto.trim().replace(/^@+/, '');
  return /^[\p{L}\p{N}]{3,30}$/u.test(limpio) ? limpio : null;
}
