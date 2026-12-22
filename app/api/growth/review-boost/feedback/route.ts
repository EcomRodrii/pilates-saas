import { NextRequest, NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import { verificarSesionStaff } from '@/lib/auth-server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { capturar } from '@/lib/analytics';
import { errorInterno } from '@/lib/errores-servidor';
import { marcarReviewBoostRespondido } from '@/lib/growth/review-boost-respondido';
import type { SupabaseClient } from '@supabase/supabase-js';

// Tras responder (o al ver que ya había respondido), el modal no puede volver a
// salir: ver lib/growth/review-boost-respondido.ts. Si no se pudiera marcar, el
// feedback ya está guardado y no se le falla a la propietaria por esto — pero
// el modal le volvería a salir, así que se avisa.
async function marcarRespondido(admin: SupabaseClient, studioId: string) {
  const r = await marcarReviewBoostRespondido(admin, studioId);
  if (!r.ok) {
    Sentry.captureException(new Error(`review-boost: no se pudo marcar respondido: ${r.error}`), {
      level: 'error', tags: { area: 'growth', tipo: 'review-boost-respondido' }, extra: { studioId },
    });
  }
}

// Opinión PRIVADA de la propietaria sobre Tentare: 1-5 estrellas + comentario
// opcional. Solo PROPIETARIO (misma decisión que /configuracion → Facturación).
//
// ⚠️ La nota NO decide nada: ni premio, ni enlaces, ni otra respuesta. Hasta el
// 22-dic-2026, 4-5★ daba un 20 % y los enlaces a Capterra/GetApp y 1-3★ no: eso
// es filtrar reseñas por satisfacción. Los descuentos ya concedidos siguen
// valiendo (los aplica el checkout, lib/billing/recompensa-review-boost.ts);
// aquí no se conceden más. La reseña pública se pide aparte y a todos por igual:
// components/ayuda/resena-publica.tsx. Decisión en tentare-os.md.
export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'review-boost-feedback', { max: 5, windowSeconds: 60 });
  if (limited) return limited;

  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (sesion.rol !== 'PROPIETARIO') {
    return NextResponse.json({ error: 'Solo el propietario puede compartir esta opinión' }, { status: 403 });
  }

  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  const body = await req.json().catch(() => null) as { rating?: number; comentario?: string } | null;
  const rating = body?.rating;
  if (!rating || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    return NextResponse.json({ error: 'Falta una valoración de 1 a 5' }, { status: 400 });
  }
  const comentario = (body?.comentario ?? '').toString().trim().slice(0, 2000) || null;

  const { error } = await admin
    .from('review_boost_feedback')
    .insert({ studio_id: sesion.studioId, rating, comentario });

  if (error) {
    // 23505 = unique(studio_id) — ya había dado feedback. No es un fallo del
    // cliente, es la guardia real de "no volver a pedirlo" en el esquema.
    if (error.code === '23505') {
      // Se vuelve a marcar: un estudio que quedó en el bucle antes de este
      // arreglo sale de él en cuanto responde otra vez.
      await marcarRespondido(admin, sesion.studioId);
      return NextResponse.json({ error: 'Ya nos habías compartido tu opinión, gracias de nuevo.' }, { status: 409 });
    }
    return errorInterno('growth/review-boost/feedback:POST', error, 'No se ha podido guardar tu opinión.');
  }

  await marcarRespondido(admin, sesion.studioId);

  capturar(sesion.studioId, { nombre: 'review_boost_feedback_submitted', props: { rating } });

  return NextResponse.json({ estado: 'guardado' });
}
