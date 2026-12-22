import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { errorInterno } from '@/lib/errores-servidor';
import { apuntarAccion, faseDeTitular } from '@/lib/growth/invitacion-resena-servidor';
import { destinosActivos } from '@/lib/growth/resenas-plataformas';
import type { AccionInvitacion, OrigenClic } from '@/lib/growth/invitacion-resena';

// Invitación a publicar una reseña de Tentare (lib/growth/invitacion-resena.ts). Es de la PERSONA que lleva la
// sesión: el titular sale del token y nunca del cuerpo, así que nadie responde por otro. No devuelve ni lee la
// opinión privada, y los destinos son los mismos para todos.

const ACCIONES: readonly AccionInvitacion[] = ['mostrada', 'ahora-no', 'no-volver', 'abrir'];

export async function GET(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const destinos = destinosActivos();
  // Sin ningún sitio activo no hay nada que pedir: ni se enseña ni gasta la invitación.
  if (sesion.rol !== 'PROPIETARIO' || !destinos.length) return NextResponse.json({ invitacion: null });
  const db = getSupabaseAdmin();
  if (!db) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });
  try {
    const fase = await faseDeTitular(db, sesion.userId);
    return NextResponse.json({ invitacion: fase ? { fase, destinos } : null });
  } catch (e) {
    return errorInterno('growth/resena:GET', e, 'No se ha podido cargar.');
  }
}

export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'growth-resena', { max: 20, windowSeconds: 60 });
  if (limited) return limited;
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const body = await req.json().catch(() => null) as { accion?: unknown; plataforma?: unknown; origen?: unknown } | null;
  const accion = ACCIONES.find(a => a === body?.accion);
  if (!accion) return NextResponse.json({ error: 'Acción desconocida' }, { status: 400 });
  let clic: { plataforma: string; origen: OrigenClic } | undefined;
  if (accion === 'abrir') {
    const destino = destinosActivos().find(d => d.id === body?.plataforma);
    const origen = body?.origen;
    if (!destino || (origen !== 'invitacion' && origen !== 'ayuda')) {
      return NextResponse.json({ error: 'Sitio no disponible' }, { status: 400 });
    }
    clic = { plataforma: destino.id, origen };
  }
  // La Ayuda la ve todo el equipo, pero el embudo es de titulares: el resto abre el enlace y no se guarda nada suyo.
  if (sesion.rol !== 'PROPIETARIO') {
    if (accion === 'abrir' && clic?.origen === 'ayuda') return NextResponse.json({ ok: true, apuntado: false });
    return NextResponse.json({ error: 'Solo quien lleva el estudio puede responder' }, { status: 403 });
  }

  const db = getSupabaseAdmin();
  if (!db) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });
  try {
    const apuntado = await apuntarAccion(db, { titularId: sesion.userId, studioId: sesion.studioId, accion, clic });
    return NextResponse.json({ ok: true, apuntado });
  } catch (e) {
    return errorInterno('growth/resena:POST', e, 'No se ha podido guardar.');
  }
}
