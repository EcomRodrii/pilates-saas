import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { exigirPermiso } from '@/lib/interno/auth';
import { registrar } from '@/lib/interno/auditoria';
import { enlaceDeEvidencia } from '@/lib/growth/resenas-plataformas';
import { leerRecuento, resumirResenas, soloTitularesReales, type FilaRecuento } from '@/lib/interno/review-boost';
import type { FilaInvitacion } from '@/lib/growth/invitacion-resena';

// Embudo de las reseñas de Tentare. Solo cifras: ni nombres de estudios ni de personas.
export async function GET(req: NextRequest) {
  const g = await exigirPermiso(req, 'growth.read');
  if ('error' in g) return g.error;

  const db = getSupabaseAdmin();
  if (!db) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  const [invitaciones, demos, equipo, recuentos, opiniones, descuentos] = await Promise.all([
    db.from('resenas_saas_invitaciones')
      .select('titular_id, studio_id, elegible_en, mostrada_en, recordatorio_en, pospuesta_en, baja_en, clic_en, clic_plataforma, clic_origen'),
    db.from('studios').select('id').eq('es_demo', true),
    db.from('plataforma_admin').select('auth_user_id'),
    db.from('resenas_saas_recuentos').select('plataforma, total, nota, evidencia_url, comprobado_en').order('comprobado_en', { ascending: false }),
    db.from('review_boost_feedback').select('rating'),
    db.from('review_boost_recompensas').select('canjeada_en'),
  ]);
  // Una lectura fallida no puede salir como un cero.
  const fallo = [invitaciones, demos, equipo, recuentos, opiniones, descuentos].find(r => r.error);
  if (fallo) {
    console.error('[interno/resenas]', fallo.error?.message);
    return NextResponse.json({ error: 'No se han podido leer las cifras de reseñas.' }, { status: 500 });
  }

  type Fila = FilaInvitacion & { titular_id: string | null; studio_id: string | null };
  const reales = soloTitularesReales(
    (invitaciones.data ?? []) as unknown as Fila[],
    (demos.data ?? []).map(s => s.id as string),
    (equipo.data ?? []).map(a => a.auth_user_id as string | null),
  );

  return NextResponse.json(resumirResenas({
    invitaciones: reales,
    recuentos: (recuentos.data ?? []).map(r => ({ ...r, nota: r.nota === null ? null : Number(r.nota) })) as FilaRecuento[],
    opiniones: (opiniones.data ?? []) as { rating: number }[],
    descuentos: (descuentos.data ?? []) as { canjeada_en: string | null }[],
  }));
}

// Apunta cuántas reseñas se VEN publicadas en una plataforma, con el enlace. Es lo único que cuenta como publicado.
export async function POST(req: NextRequest) {
  const g = await exigirPermiso(req, 'crm.update');
  if ('error' in g) return g.error;

  const db = getSupabaseAdmin();
  if (!db) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  const r = leerRecuento(await req.json().catch(() => null), enlaceDeEvidencia);
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: 400 });

  const { error } = await db.from('resenas_saas_recuentos').insert({ ...r, comprobado_por: g.admin.userId });
  if (error) {
    console.error('[interno/resenas] recuento:', error.message);
    return NextResponse.json({ error: 'No se ha podido guardar.' }, { status: 500 });
  }
  await registrar(db, req, {
    actor: g.admin, accion: 'resenas.recuento.apuntado', objetivoTipo: 'plataforma_resenas', objetivoId: r.plataforma,
    resumen: `${r.plataforma}: ${r.total} reseñas publicadas${r.nota === null ? '' : ` · ${r.nota}/5`}`, despues: r,
  });
  return NextResponse.json({ ok: true });
}
