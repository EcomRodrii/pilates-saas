import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { leerEventoDelNavegador } from '@/lib/activacion/eventos';
import { apuntarEvento, leerAprendido } from '@/lib/activacion/servidor';

// Adopción: lo que SOLO ve el navegador (una ayuda enseñada o cerrada, una recomendación descartada o aplazada,
// una pantalla visitada). Lista cerrada en `leerEventoDelNavegador`: el uso y la configuración los mide el
// servidor con datos reales. El estudio y la persona salen de la sesión, nunca del cuerpo. Cualquier rol del
// panel: el aprendizaje es de cada persona. Best-effort: la pantalla no espera esta respuesta.

export async function POST(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const limitado = await enforceRateLimit(req, 'activacion-evento', { max: 60, windowSeconds: 60 }, sesion.studioId);
  if (limitado) return limitado;
  const ev = leerEventoDelNavegador(await req.json().catch(() => null));
  if (!ev) return NextResponse.json({ error: 'Evento no válido' }, { status: 400 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });
  const guardado = await apuntarEvento(admin, sesion.studioId, sesion.userId, ev);
  return NextResponse.json({ ok: true, guardado });
}

/** Lo que ya sabe esta persona: para no repetirle ayudas ni recomendaciones, en cualquier dispositivo. */
export async function GET(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });
  const aprendido = await leerAprendido(admin, sesion.studioId, sesion.userId);
  if (!aprendido) return NextResponse.json({ error: 'No disponible' }, { status: 503 });
  return NextResponse.json({ aprendido });
}
