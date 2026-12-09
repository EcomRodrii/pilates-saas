// Lo común de las rutas de «Amigas». Service-role: la identidad sale SIEMPRE de
// la sesión y cada consulta filtra por estudio.

import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { verificarUsuarioSupabase } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { socioAutenticado } from '@/lib/db/supabase-data-admin';

export const AMIGAS_APAGADAS = 'Tu estudio tiene desactivadas las amigas.';

/** `false` solo si el estudio lo apagó. Si no se puede leer, se da por apagado: es lo que no enseña nada de nadie. */
export async function amigasActivas(admin: SupabaseClient, studioId: string): Promise<boolean> {
  const { data, error } = await admin.from('studios').select('amigas_activas').eq('id', studioId).maybeSingle();
  if (error || !data) return false;
  return (data as { amigas_activas?: boolean }).amigas_activas !== false;
}

export async function sesionDeAlumna(req: NextRequest, studioId: string) {
  const admin = getSupabaseAdmin();
  if (!admin) return { fallo: NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 }) } as const;
  const user = await verificarUsuarioSupabase(req);
  const socioId = user ? await socioAutenticado(user.userId, studioId) : null;
  if (!socioId) return { fallo: NextResponse.json({ error: 'No autorizado' }, { status: 401 }) } as const;
  return { admin, socioId } as const;
}
