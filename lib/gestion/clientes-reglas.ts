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

export interface DatosCliente { nombre: string; apellidos: string; email: string | null; telefono: string | null }

export type PeticionGuardarCliente =
  /** Qué pide este estudio al dar de alta. */
  | { accion: 'opciones' }
  /** El id lo pone la app al abrir el formulario: repetir un alta que se cortó no crea otra ficha. */
  | { accion: 'crear'; id: string; datos: DatosCliente; mayorDeEdad: boolean }
  | { accion: 'editar'; id: string; datos: DatosCliente };

const ID_NUEVO = /^soc-[a-z0-9-]{8,60}$/;
const TOPES = { nombre: 80, apellidos: 120, email: 254, telefono: 40 } as const;

/** Un dato escrito a mano: sin espacios de más. `null` si no es texto o no cabe (cortarlo guardaría otra cosa). */
function dato(v: unknown, tope: number): string | null {
  if (v === undefined || v === null) return '';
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
  if (!nombre || apellidos === null || email === null || telefono === null) return null;
  // Sin correo es NULL, nunca vacío: dos fichas con '' chocarían entre sí en la base.
  const datos: DatosCliente = { nombre, apellidos, email: email || null, telefono: telefono || null };
  if (typeof c.id !== 'string') return null;
  if (c.accion === 'crear') return ID_NUEVO.test(c.id) ? { accion: 'crear', id: c.id, datos, mayorDeEdad: c.mayorDeEdad === true } : null;
  return ID.test(c.id) ? { accion: 'editar', id: c.id, datos } : null;
}

/**
 * Solo lo que cambia. ⚠️ Si cambia el CORREO, la ficha suelta la cuenta con la que se entraba: si no, la persona de antes
 * seguiría viendo las reservas y los pagos de la nueva. Quien entre con el correo nuevo se enlaza sola (como en el panel).
 */
export function cambiosDeCliente(
  antes: { nombre: string | null; apellidos: string | null; email: string | null; telefono: string | null }, ahora: DatosCliente,
): Partial<DatosCliente> & { auth_user_id?: null } {
  const cambios: Partial<DatosCliente> & { auth_user_id?: null } = {};
  if (ahora.nombre !== (antes.nombre ?? '')) cambios.nombre = ahora.nombre;
  if (ahora.apellidos !== (antes.apellidos ?? '')) cambios.apellidos = ahora.apellidos;
  if (ahora.telefono !== (antes.telefono || null)) cambios.telefono = ahora.telefono;
  if (ahora.email !== (antes.email || null)) {
    cambios.email = ahora.email;
    if ((ahora.email ?? '').toLowerCase() !== (antes.email ?? '').trim().toLowerCase()) cambios.auth_user_id = null;
  }
  return cambios;
}
