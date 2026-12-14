// Lo común de las rutas de «Amigas». Service-role: la identidad sale SIEMPRE de
// la sesión y cada consulta filtra por estudio.

import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { verificarUsuarioSupabase } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { socioAutenticado } from '@/lib/db/supabase-data-admin';
import { generarNombreUsuario } from '@/lib/social/nombre-usuario.ts';

export const AMIGAS_APAGADAS = 'Tu estudio tiene desactivadas las amigas.';

/**
 * `false` si el estudio lo apagó, o si a ESTA persona se lo quitaron al revisar una
 * denuncia. Si no se puede leer, se da por apagado: es lo que no enseña nada de nadie.
 */
export async function amigasActivas(admin: SupabaseClient, studioId: string, socioId: string): Promise<boolean> {
  const [estudio, socia] = await Promise.all([
    admin.from('studios').select('amigas_activas').eq('id', studioId).maybeSingle(),
    admin.from('socios').select('amigas_suspendidas_en').eq('id', socioId).eq('studio_id', studioId).is('borrado_en', null).maybeSingle(),
  ]);
  if (estudio.error || !estudio.data || socia.error || !socia.data) return false;
  if ((socia.data as { amigas_suspendidas_en?: string | null }).amigas_suspendidas_en) return false;
  return (estudio.data as { amigas_activas?: boolean }).amigas_activas !== false;
}

export async function sesionDeAlumna(req: NextRequest, studioId: string) {
  const admin = getSupabaseAdmin();
  if (!admin) return { fallo: NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 }) } as const;
  const user = await verificarUsuarioSupabase(req);
  const socioId = user ? await socioAutenticado(user.userId, studioId) : null;
  if (!socioId) return { fallo: NextResponse.json({ error: 'No autorizado' }, { status: 401 }) } as const;
  return { admin, socioId, userId: user!.userId } as const;
}

/** El nombre de usuario de la cuenta; si aún no tiene, se le da uno (la unicidad la manda la base de datos). `null` si no se pudo. */
export async function nombreUsuarioDe(admin: SupabaseClient, authUserId: string): Promise<string | null> {
  const { data, error } = await admin.from('nombres_usuario').select('nombre').eq('auth_user_id', authUserId).maybeSingle();
  if (error) return null;
  if (data) return (data as { nombre: string }).nombre;
  for (let i = 0; i < 20; i++) {
    const nombre = generarNombreUsuario();
    const { error: e } = await admin.from('nombres_usuario').insert({ auth_user_id: authUserId, nombre });
    if (!e) return nombre;
    if (e.code !== '23505' && !(e.code === 'P0001' && e.message === 'USERNAME_POLICY_DENIED')) return null;
    // 23505 = ya existe: o el nombre (se prueba otro) o la cuenta (otra petición se adelantó).
    const otra = await admin.from('nombres_usuario').select('nombre').eq('auth_user_id', authUserId).maybeSingle();
    if (otra.data) return (otra.data as { nombre: string }).nombre;
  }
  return null;
}
