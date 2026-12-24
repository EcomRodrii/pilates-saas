import { NextRequest, NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import { verificarSesionStaff } from '@/lib/auth-server';
import { puedeGestionarClientas } from '@/lib/permisos-reglas';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { contactoEnmascarado } from '@/lib/whatsapp-chat/pausadas';

// Conversaciones de WhatsApp pausadas por «Hablar con el estudio». Solo personal del estudio de la sesión (`studioId` siempre de
// la sesión, nunca del cuerpo). Solo se enseña el contacto enmascarado: el número entero no sale del servidor.

export async function GET(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeGestionarClientas(sesion.rol)) return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'No disponible' }, { status: 503 });
  const { data, error } = await admin.from('whatsapp_conversaciones').select('contacto_ref, humano_hasta')
    .eq('studio_id', sesion.studioId).gt('humano_hasta', new Date().toISOString()).order('humano_hasta', { ascending: false }).limit(50);
  if (error) { Sentry.captureException(error, { tags: { area: 'whatsapp', paso: 'pausadas-leer' } }); return NextResponse.json({ error: 'No se pudo leer' }, { status: 500 }); }
  // El índice (posición) es la referencia para reanudar: el cliente nunca recibe ni devuelve `contacto_ref`.
  return NextResponse.json({
    pausadas: (data ?? []).map((f, i) => ({ n: i, contacto: contactoEnmascarado(f.contacto_ref as string), hasta: f.humano_hasta as string })),
  });
}

/** `{ n }` reanuda esa conversación (la posición del GET); `{ todas: true }` reanuda todas las del estudio. */
export async function POST(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeGestionarClientas(sesion.rol)) return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'No disponible' }, { status: 503 });
  const body = (await req.json().catch(() => null)) as { n?: number; todas?: boolean } | null;
  const ahora = new Date().toISOString();
  const base = () => admin.from('whatsapp_conversaciones').update({ humano_hasta: null, actualizada_en: ahora }).eq('studio_id', sesion.studioId).gt('humano_hasta', ahora);
  if (body?.todas === true) {
    const { error } = await base();
    if (error) { Sentry.captureException(error, { tags: { area: 'whatsapp', paso: 'pausadas-reanudar' } }); return NextResponse.json({ error: 'No se pudo reanudar' }, { status: 500 }); }
    return NextResponse.json({ ok: true });
  }
  if (typeof body?.n !== 'number' || !Number.isInteger(body.n) || body.n < 0 || body.n > 49) return NextResponse.json({ error: 'Petición no válida' }, { status: 400 });
  const { data: filas } = await admin.from('whatsapp_conversaciones').select('contacto_ref')
    .eq('studio_id', sesion.studioId).gt('humano_hasta', ahora).order('humano_hasta', { ascending: false }).limit(50);
  const ref = filas?.[body.n]?.contacto_ref as string | undefined;
  if (!ref) return NextResponse.json({ error: 'Esa conversación ya no está pausada' }, { status: 404 });
  const { error } = await base().eq('contacto_ref', ref);
  if (error) { Sentry.captureException(error, { tags: { area: 'whatsapp', paso: 'pausadas-reanudar' } }); return NextResponse.json({ error: 'No se pudo reanudar' }, { status: 500 }); }
  return NextResponse.json({ ok: true });
}
