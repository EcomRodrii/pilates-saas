// Poner o quitar «solo lo esencial» a UNA cuenta por la API de administración de Auth. La usa soporte
// (scripts/solo-esenciales.ts). Por defecto solo ensaya.
import type { SupabaseClient } from '@supabase/supabase-js';
import { CLAVE_SOLO_ESENCIALES } from './no-esenciales.ts';

export interface Peticion {
  /** Los estudios que se sabe que son de quien lo pide: tienen que ser EXACTAMENTE los de la cuenta. */
  estudios: string[];
  /** La dirección desde la que llegó la petición: tiene que ser la de la cuenta. */
  correo: string;
  quitar: boolean;
  aplicar: boolean;
}

export interface Resultado { estado: 'ensayo' | 'aplicado' | 'ya_estaba'; estudios: number; antes: boolean; despues: boolean }

const orden = (v: unknown) => JSON.stringify(v, (_k, x) =>
  x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x);

const sinLaMarca = (m: Record<string, unknown>) => Object.fromEntries(Object.entries(m).filter(([k]) => k !== CLAVE_SOLO_ESENCIALES));

export async function operarSoloEsenciales(admin: SupabaseClient, p: Peticion): Promise<Resultado> {
  const pedidos = [...new Set(p.estudios)].sort();
  if (pedidos.length === 0) throw new Error('falta el estudio');

  const { data: filas, error } = await admin.from('studios').select('id, owner_auth_user_id').in('id', pedidos);
  if (error) throw new Error(`estudios: ${error.message}`);
  const duenos = new Set((filas ?? []).map(f => f.owner_auth_user_id as string | null));
  if ((filas ?? []).length !== pedidos.length || duenos.size !== 1) throw new Error('los estudios indicados no existen o no son de una sola cuenta');
  const id = [...duenos][0];
  if (!id) throw new Error('el estudio no tiene cuenta propietaria');

  const suyos = await admin.from('studios').select('id').eq('owner_auth_user_id', id);
  if (suyos.error) throw new Error(`estudios de la cuenta: ${suyos.error.message}`);
  if (orden((suyos.data ?? []).map(f => f.id as string).sort()) !== orden(pedidos)) {
    throw new Error(`la cuenta tiene ${(suyos.data ?? []).length} estudios y se indicaron ${pedidos.length}: revisa el alcance`);
  }

  const leer = async () => {
    const { data, error: e } = await admin.auth.admin.getUserById(id);
    if (e || !data?.user) throw new Error(`cuenta: ${e?.message ?? 'no existe'}`);
    return data.user;
  };
  const cuenta = await leer();
  if (!p.correo.trim() || cuenta.email?.toLowerCase() !== p.correo.trim().toLowerCase()) {
    throw new Error('la dirección de la petición no es la de la cuenta');
  }
  const antesMeta = (cuenta.app_metadata ?? {}) as Record<string, unknown>;
  const antes = antesMeta[CLAVE_SOLO_ESENCIALES] === true;
  const quiere = !p.quitar;
  const base = { estudios: pedidos.length, antes };
  if (antes === quiere) return { ...base, estado: 'ya_estaba', despues: antes };
  if (!p.aplicar) return { ...base, estado: 'ensayo', despues: antes };

  // Auth funde `app_metadata` clave a clave (`null` la borra): se manda SOLO la nuestra, sin pisar roles ni nada más.
  const escrito = await admin.auth.admin.updateUserById(id, { app_metadata: { [CLAVE_SOLO_ESENCIALES]: quiere ? true : null } });
  if (escrito.error) throw new Error(`no se pudo guardar: ${escrito.error.message}`);
  const despuesMeta = ((await leer()).app_metadata ?? {}) as Record<string, unknown>;
  const despues = despuesMeta[CLAVE_SOLO_ESENCIALES] === true;
  if (despues !== quiere || orden(sinLaMarca(despuesMeta)) !== orden(sinLaMarca(antesMeta))) {
    throw new Error('la relectura no cuadra: revisa la cuenta a mano');
  }
  return { ...base, estado: 'aplicado', despues };
}
