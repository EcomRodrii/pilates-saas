'use client';

// Dar de alta y editar a un cliente desde Tentare Manager (`/api/gestion/cliente`).

import { comprobar, post } from '@/lib/gestion/cliente';
import { escribir, type Hecho } from '@/lib/gestion/cliente-clase';

export interface ContactoCliente { nombre: string; apellidos: string; email: string; telefono: string }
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
export const editarContacto = (id: string, c: Partial<ContactoCliente>): Promise<Hecho> =>
  escribir(RUTA, { accion: 'editar', id, ...c }, RESPALDO, () => 'Guardado', SIN_CONFIRMAR);
