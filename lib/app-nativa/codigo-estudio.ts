// El código de un estudio para la app Tentare: 6 caracteres que salen de su id, sin columna ni
// migración. No es un secreto (solo señala a un estudio público): darse de alta pide lo de siempre.
// No se puede cambiar. Puro: lo usan el panel (enseñarlo) y el servidor (buscarlo).

// Sin I, L, O, 0 ni 1: se confunden al dictarlo.
const LETRAS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function fnv(texto: string, semilla: number): number {
  let h = semilla;
  for (let i = 0; i < texto.length; i++) h = Math.imul(h ^ texto.charCodeAt(i), 0x01000193);
  // Mezcla final: ids casi iguales dan códigos que no se parecen.
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

export function codigoDeEstudio(studioId: string): string {
  let codigo = '';
  for (const semilla of [0x811c9dc5, 0x01234567]) {
    let h = fnv(studioId, semilla);
    for (let i = 0; i < 3; i++) { codigo += LETRAS[h % LETRAS.length]; h = Math.floor(h / LETRAS.length); }
  }
  return codigo;
}

/** Lo que la alumna escribe («abc 234», «ABC-234») → el código, o `null` si no puede serlo. */
export function normalizarCodigo(texto: string): string | null {
  const t = texto.toUpperCase().replace(/[\s-]/g, '');
  return t.length === 6 && [...t].every((c) => LETRAS.includes(c)) ? t : null;
}

/** Lo leído en un QR o pegado: el enlace de un estudio (su app o su página) o su código. */
export function leerEntradaDeEstudio(texto: string): { slug: string } | { codigo: string } | null {
  const slug = /\/(?:portal|reservar)\/([a-z0-9][a-z0-9-]{0,79})(?:[/?#]|$)/i.exec(texto.trim())?.[1];
  if (slug) return { slug: slug.toLowerCase() };
  const codigo = normalizarCodigo(texto);
  return codigo ? { codigo } : null;
}
