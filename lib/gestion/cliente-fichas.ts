'use client';

// Dar de alta y editar a un cliente desde Tentare Manager (`/api/gestion/cliente`).

import { supabase } from '@/lib/db/supabase';
import { comprobar, llamarAlGuardar, post } from '@/lib/gestion/cliente';
import { escribir, type Hecho } from '@/lib/gestion/cliente-clase';

export interface ContactoCliente { nombre: string; apellidos: string; email: string; telefono: string }
/** Lo que el panel edita además del contacto. `nif` es `null` para quien no lo ve (gerencia). */
export interface MasDatos { genero: string; nif: string | null }
export interface OpcionesAlta { pideApellidos: boolean; pideMayoriaDeEdad: boolean }

const RUTA = '/api/gestion/cliente';
const RESPALDO = 'No se ha guardado. Vuelve a intentarlo.';
/** Repetir es seguro: el alta lleva siempre el mismo id y editar deja lo mismo. */
const SIN_CONFIRMAR = 'Se ha cortado antes de saber si se ha guardado. Vuelve a pulsar: no se repetirá.';

export async function leerOpcionesAlta(): Promise<OpcionesAlta> {
  const res = await post(RUTA, { accion: 'opciones' });
  comprobar(res, 'cliente:opciones');
  const d = await res.json() as Partial<OpcionesAlta>;
  return { pideApellidos: d.pideApellidos !== false, pideMayoriaDeEdad: d.pideMayoriaDeEdad === true };
}

/** `id` lo pone quien llama al abrir el formulario y lo repite al reintentar: así no nacen dos fichas. */
export async function darDeAlta(id: string, c: ContactoCliente, mayorDeEdad: boolean): Promise<Hecho> {
  const r = await escribir(RUTA, { accion: 'crear', id, ...c, mayorDeEdad }, RESPALDO, () => 'Cliente creado', SIN_CONFIRMAR);
  const to = c.email.trim();
  // La bienvenida, como en el panel (el estudio puede tenerla apagada). Que no salga no deshace el alta.
  if (r.ok && to) void post('/api/emails/send', { tipo: 'bienvenida', to, toName: c.nombre.trim(), data: {}, socioId: id }).catch(() => {});
  return r;
}

/** Solo lo tocado (`camposTocados`): lo que otra persona haya cambiado entretanto se queda. */
export const editarContacto = (id: string, c: Partial<ContactoCliente> & { genero?: string }): Promise<Hecho> =>
  escribir(RUTA, { accion: 'editar', id, ...c }, RESPALDO, () => 'Guardado', SIN_CONFIRMAR);

/**
 * Lo lee la sesión de quien mira: el género, de la ficha; el NIF, de `socios_datos_privados()`, que no devuelve filas a
 * quien no puede verlo. Si algo falla se lanza: un campo vacío por error no se puede guardar encima.
 */
export async function leerMasDatos(studioId: string, id: string, verNif: boolean): Promise<MasDatos> {
  const [ficha, privados] = await Promise.all([
    supabase.from('socios').select('genero').eq('studio_id', studioId).eq('id', id).single(),
    verNif ? supabase.rpc('socios_datos_privados').eq('id', id) : Promise.resolve(null),
  ]);
  if (ficha.error) throw ficha.error;
  if (privados?.error) throw privados.error;
  const fila = (privados?.data as { nif: string | null }[] | null)?.[0];
  return { genero: (ficha.data.genero as string | null) ?? '', nif: verNif && fila ? fila.nif ?? '' : null };
}

/** La misma ruta que usa el panel: comprueba el rol y la sede en el servidor. */
export async function guardarNif(id: string, nif: string): Promise<Hecho> {
  try {
    const res = await llamarAlGuardar(`/api/socios/${encodeURIComponent(id)}/nif`, { method: 'PUT', body: JSON.stringify({ nif }) });
    if (res.status === 401) return { ok: false, error: 'Vuelve a entrar para guardar.', sesionCaducada: true };
    if (res.ok) return { ok: true, texto: 'Guardado' };
    const d = await res.json().catch(() => null) as { error?: unknown } | null;
    return { ok: false, error: typeof d?.error === 'string' ? d.error : 'No se ha podido guardar el NIF.' };
  } catch {
    return { ok: false, error: SIN_CONFIRMAR };
  }
}
