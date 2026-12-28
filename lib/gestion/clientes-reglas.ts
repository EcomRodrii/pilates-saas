// Lo que se acepta al buscar, dar de alta y editar clientes desde Manager. Puro y sin `@/` (clientes-reglas.test.ts).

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

export interface DatosCliente {
  nombre: string; apellidos: string; email: string | null; telefono: string | null;
  /** Solo al editar. `null`: sin indicar. */
  genero?: 'MUJER' | 'HOMBRE' | null;
}

export type PeticionGuardarCliente =
  /** Qué pide este estudio al dar de alta. */
  | { accion: 'opciones' }
  /** El id lo pone la app al abrir el formulario: repetir un alta que se cortó no crea otra ficha. */
  | { accion: 'crear'; id: string; datos: DatosCliente; mayorDeEdad: boolean }
  /** Solo los campos tocados. Uno que no viene se queda como esté: nunca se lee como «vacío». */
  | { accion: 'editar'; id: string; datos: Partial<DatosCliente> };

const ID_NUEVO = /^soc-[a-z0-9-]{8,60}$/;
const TOPES = { nombre: 80, apellidos: 120, email: 254, telefono: 40 } as const;

/** Un dato escrito a mano: sin espacios de más. `null` si no es texto o no cabe (cortarlo guardaría otra cosa); `undefined` si no viene. */
function dato(v: unknown, tope: number): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return '';
  if (typeof v !== 'string') return null;
  const limpio = v.replace(/\s+/g, ' ').trim();
  return limpio.length <= tope ? limpio : null;
}

export function leerGuardarCliente(cuerpo: unknown): PeticionGuardarCliente | null {
  const c = cuerpo as Record<string, unknown> | null;
  if (!c || typeof c !== 'object') return null;
  if (c.accion === 'opciones') return { accion: 'opciones' };
  if (c.accion !== 'crear' && c.accion !== 'editar') return null;
  const [nombre, apellidos, email, telefono] = [
    dato(c.nombre, TOPES.nombre), dato(c.apellidos, TOPES.apellidos), dato(c.email, TOPES.email), dato(c.telefono, TOPES.telefono),
  ];
  if (nombre === null || nombre === '' || apellidos === null || email === null || telefono === null || typeof c.id !== 'string') return null;
  // Sin correo es NULL, nunca vacío: dos fichas con '' chocarían entre sí en la base.
  if (c.accion === 'crear') {
    if (!nombre || !ID_NUEVO.test(c.id)) return null;
    const datos: DatosCliente = { nombre, apellidos: apellidos ?? '', email: email || null, telefono: telefono || null };
    return { accion: 'crear', id: c.id, datos, mayorDeEdad: c.mayorDeEdad === true };
  }
  if (!ID.test(c.id)) return null;
  const genero = c.genero === 'MUJER' || c.genero === 'HOMBRE' ? c.genero : null;
  if (c.genero !== undefined && c.genero !== null && c.genero !== '' && !genero) return null;
  return { accion: 'editar', id: c.id, datos: {
    ...(c.genero !== undefined && { genero }),
    ...(nombre !== undefined && { nombre }), ...(apellidos !== undefined && { apellidos }),
    ...(email !== undefined && { email: email || null }), ...(telefono !== undefined && { telefono: telefono || null }),
  } };
}

/**
 * Lo que ha tocado quien edita, y nada más. Si se mandara el formulario entero, guardar un teléfono devolvería el correo
 * de cuando se abrió, y con él se soltaría la cuenta de quien acaba de cambiarlo.
 */
export function camposTocados<T extends object>(alAbrir: T, ahora: T): Partial<T> {
  return Object.fromEntries(Object.entries(ahora).filter(([k, v]) => v !== alAbrir[k as keyof T])) as Partial<T>;
}

/**
 * Solo lo que cambia. ⚠️ Si cambia el CORREO, la ficha suelta la cuenta con la que se entraba: si no, la persona de antes
 * seguiría viendo las reservas y los pagos de la nueva. Quien entre con el correo nuevo se enlaza sola (como en el panel).
 */
export function cambiosDeCliente(
  antes: { nombre: string | null; apellidos: string | null; email: string | null; telefono: string | null; genero?: string | null }, ahora: Partial<DatosCliente>,
): Partial<DatosCliente> & { auth_user_id?: null } {
  const cambios: Partial<DatosCliente> & { auth_user_id?: null } = {};
  if (ahora.genero !== undefined && ahora.genero !== (antes.genero || null)) cambios.genero = ahora.genero;
  if (ahora.nombre !== undefined && ahora.nombre !== (antes.nombre ?? '')) cambios.nombre = ahora.nombre;
  if (ahora.apellidos !== undefined && ahora.apellidos !== (antes.apellidos ?? '')) cambios.apellidos = ahora.apellidos;
  if (ahora.telefono !== undefined && ahora.telefono !== (antes.telefono || null)) cambios.telefono = ahora.telefono;
  if (ahora.email !== undefined && ahora.email !== (antes.email || null)) {
    cambios.email = ahora.email;
    if ((ahora.email ?? '').toLowerCase() !== (antes.email ?? '').trim().toLowerCase()) cambios.auth_user_id = null;
  }
  return cambios;
}
