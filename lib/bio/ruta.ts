// La puerta común de las rutas del panel de Bio: sesión, rol e interruptor.

import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { puedeGestionarPortalHome } from '@/lib/permisos-reglas';
import { encendidaPara } from '@/lib/interruptor-por-estudio';

export const bioEncendida = (studioId: string) => encendidaPara(process.env.BIO_ESTUDIO, studioId);

export async function puertaBio(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return { error: NextResponse.json({ error: 'No autorizado' }, { status: 401 }) };
  // Apagada = como si la ruta no existiera.
  if (!bioEncendida(sesion.studioId)) return { error: NextResponse.json({ error: 'No encontrado' }, { status: 404 }) };
  if (!puedeGestionarPortalHome(sesion.rol))
    return { error: NextResponse.json({ error: 'Solo el propietario o la gerencia pueden editar Tentare Bio' }, { status: 403 }) };
  const admin = getSupabaseAdmin();
  if (!admin) return { error: NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 }) };
  return { sesion, admin };
}

/** Lo que llega del editor, `{ doc, version }`, con tope de tamaño. */
export async function cuerpoBio(req: NextRequest): Promise<{ doc: unknown; version: string | null } | null> {
  const texto = await req.text();
  if (texto.length > 100_000) return null;
  try {
    const d = JSON.parse(texto) as { doc?: { bloques?: unknown }; version?: unknown };
    if (!d?.doc || !Array.isArray(d.doc.bloques)) return null;
    return { doc: d.doc, version: typeof d.version === 'string' ? d.version : null };
  } catch { return null; }
}
