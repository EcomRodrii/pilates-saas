import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { exigirPermiso } from '@/lib/interno/auth';
import { resumirAdopcion, type EventoAgregado } from '@/lib/activacion/adopcion';
import { senalesDeFila, type FilaSenales } from '@/lib/activacion/recuperacion-servidor';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// /interno → Adopción de producto de los estudios nuevos. SOLO LECTURA. Una fila por estudio del alta nueva
// (`senales_recuperacion`, la misma que mira la recuperación automática) más los eventos agregados de los últimos
// 30 días (`adopcion_eventos`: solo cuentas, nunca una persona). Enseña nombres de estudio y cifras.
export async function GET(req: NextRequest) {
  const g = await exigirPermiso(req, 'growth.read');
  if ('error' in g) return g.error;
  const db = getSupabaseAdmin();
  if (!db) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  const [filas, eventos] = await Promise.all([
    db.rpc('senales_recuperacion', { p_studio_id: null }),
    db.rpc('adopcion_eventos', { p_dias: 30 }),
  ]);
  if (filas.error) return NextResponse.json({ error: 'No se han podido leer los estudios.' }, { status: 500 });

  const ahora = new Date();
  const estudios = ((filas.data ?? []) as FilaSenales[]).map(f => ({
    studioId: f.studio_id, nombre: f.nombre ?? f.studio_id, altaEn: f.alta_en, senales: senalesDeFila(f, ahora),
  }));
  const agregados: EventoAgregado[] = ((eventos.data ?? []) as { tipo: string; clave: string; eventos: number; estudios: number; personas: number }[])
    .map(e => ({ tipo: e.tipo, clave: e.clave, eventos: Number(e.eventos), estudios: Number(e.estudios), personas: Number(e.personas) }));
  return NextResponse.json({
    ...resumirAdopcion(estudios, agregados),
    // Lo que NO se mide todavía, dicho en claro: «—» antes que un número inventado.
    sinMedir: ['tiempo hasta la primera clase y la primera reserva', 'retención a 7 y 30 días', 'efectividad de la ayuda contextual'],
    eventosMedidos: agregados.length > 0,
  });
}
