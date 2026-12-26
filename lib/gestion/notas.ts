// Las notas del equipo sobre un cliente, en Tentare Manager. Se leen y se guardan como en la ficha del panel: quién ve y
// quién cambia cada una lo decide la base (RLS de `notas_internas`), y lo que se ofrece, `lib/clientas/notas.ts`.
// ⚠️ Es texto sobre una persona: nunca se guarda en el dispositivo.

import { supabase } from '@/lib/db/supabase';
import type { NotaInterna, Rol } from '@/lib/types';
import type { nombreAutora } from '@/lib/clientas/notas';
import { uid } from '@/lib/utils';
import { ErrorGestion } from './cliente';

/** Son las del panel, y ese fichero es grande: solo se descarga al abrir una ficha. */
const datosDelPanel = () => import('@/lib/supabase-data');

export type Autoras = Parameters<typeof nombreAutora>[1];
export interface NotasDeCliente { notas: NotaInterna[]; autoras: Autoras }

export async function leerNotas(s: { userId: string; studioId: string }, socioId: string): Promise<NotasDeCliente> {
  const [{ mapNotaInterna }, notas, equipo, estudio] = await Promise.all([
    datosDelPanel(),
    supabase.from('notas_internas').select('*').eq('studio_id', s.studioId).eq('socio_id', socioId),
    supabase.from('instructores').select('auth_user_id, nombre, rol').eq('studio_id', s.studioId),
    supabase.from('studios').select('owner_auth_user_id').eq('id', s.studioId).maybeSingle(),
  ]);
  if (notas.error) throw new ErrorGestion(navigator.onLine ? 'servidor' : 'sin-red');
  return {
    notas: (notas.data ?? []).map((f) => mapNotaInterna(f)),
    autoras: {
      uid: s.userId,
      ownerUid: estudio.data?.owner_auth_user_id ?? null,
      equipo: (equipo.data ?? []).map((i) => ({ authUserId: i.auth_user_id, nombre: i.nombre, rol: i.rol as Rol })),
    },
  };
}

type Guardado = { ok: true } | { ok: false; error: string };
const SIN_RED: Guardado = { ok: false, error: 'No se ha podido guardar. Comprueba tu conexión y vuelve a intentarlo.' };

/** Nueva (`id: null`) o cambiada. */
export async function guardarNota(
  s: { studioId: string }, socioId: string, id: string | null, cambios: Partial<Pick<NotaInterna, 'texto' | 'visibilidad' | 'fijada'>>,
): Promise<Guardado> {
  try {
    const { dbInsertNotaInterna, dbUpdateNotaInterna } = await datosDelPanel();
    const r = id ? await dbUpdateNotaInterna(id, cambios) : await dbInsertNotaInterna({
      id: `nota-${uid()}`, studioId: s.studioId, socioId, texto: '', tipo: 'NOTA', creadoEn: new Date().toISOString(),
      autorUid: null, visibilidad: 'EQUIPO', fijada: false, editadaEn: null, ...cambios,
    });
    return r.ok ? { ok: true } : r;
  } catch { return SIN_RED; }
}

export async function borrarNota(id: string): Promise<Guardado> {
  try {
    const r = await (await datosDelPanel()).dbDeleteNotaInterna(id);
    return r.ok ? { ok: true } : { ok: false, error: r.error };
  } catch { return SIN_RED; }
}
