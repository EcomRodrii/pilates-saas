// Lo que se acepta al buscar clientas desde Manager. Puro y sin `@/` (clientes-reglas.test.ts).

export type PeticionClientes =
  /** Con `sesionId`: a quién se puede apuntar a esa clase, y con qué viene. */
  | { tipo: 'lista'; palabras: string[]; sesionId?: string }
  | { tipo: 'ficha'; id: string };

const ID = /^[A-Za-z0-9_-]{1,64}$/;

export function leerPeticionClientes(cuerpo: unknown): PeticionClientes | null {
  const c = cuerpo as { q?: unknown; id?: unknown; sesionId?: unknown } | null;
  if (!c || typeof c !== 'object') return null;
  if (c.id !== undefined) return typeof c.id === 'string' && ID.test(c.id) ? { tipo: 'ficha', id: c.id } : null;
  if (c.q !== undefined && typeof c.q !== 'string') return null;
  // Solo letras, números y lo que lleva un correo: nada que PostgREST lea como parte del filtro ni comodines.
  const palabras = String(c.q ?? '').slice(0, 80).replace(/[^\p{L}\p{N}@.+-]+/gu, ' ').trim().split(' ').filter(Boolean).slice(0, 3);
  if (c.sesionId !== undefined && !(typeof c.sesionId === 'string' && ID.test(c.sesionId))) return null;
  return { tipo: 'lista', palabras, ...(c.sesionId ? { sesionId: c.sesionId as string } : {}) };
}
