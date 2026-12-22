import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { exigirPermiso } from '@/lib/interno/auth';
import { registrar } from '@/lib/interno/auditoria';
import { interruptorGlobal } from '@/lib/activacion/recuperacion-servidor';
import { leerAccionRecuperacion, metricasRecuperacion, type CasoMetrica } from '@/lib/activacion/recuperacion';
import { hoyEnEstudio, masDias } from '@/lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// /interno → Recuperación automática de estudios nuevos (lib/activacion/recuperacion-servidor.ts).
// GET: el interruptor global, los casos con su historial de comunicación y las métricas (`growth.read`).
// POST: encender/apagar el interruptor global, pausar un estudio, marcar contactada / aplazar / cerrar un caso
// (`studios.update`, con auditoría). Enseña nombres de estudio y cifras; nunca correos ni datos de personas.

export async function GET(req: NextRequest) {
  const g = await exigirPermiso(req, 'growth.read');
  if ('error' in g) return g.error;
  const db = getSupabaseAdmin();
  if (!db) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  const [activo, casos, pausas] = await Promise.all([
    interruptorGlobal(db),
    db.from('recuperacion_casos').select('id, studio_id, tipo_bloqueo, canal, estado, tarea, motivo, horas_sin_actividad, ultima_pantalla, error, creado_en, enviado_en, entregado_en, resuelto_en, resolucion, gestion, aplazada_hasta')
      .order('creado_en', { ascending: false }).limit(300),
    db.from('recuperacion_pausas').select('studio_id'),
  ]);
  if (casos.error) return NextResponse.json({ error: 'No se han podido leer los casos.' }, { status: 500 });
  const ids = [...new Set((casos.data ?? []).map(c => c.studio_id as string))];
  const nombres = ids.length ? await db.from('studios').select('id, nombre, slug').in('id', ids) : { data: [] as { id: string; nombre: string | null; slug: string }[] };
  const nombre = new Map((nombres.data ?? []).map(s => [s.id, s.nombre ?? s.slug]));

  const filas = (casos.data ?? []).map(c => ({
    id: c.id as string, studioId: c.studio_id as string, estudio: nombre.get(c.studio_id as string) ?? '—',
    tipo: c.tipo_bloqueo as string, canal: c.canal as string, estado: c.estado as string,
    tarea: c.tarea as string, motivo: c.motivo as string, horasSinActividad: c.horas_sin_actividad as number,
    ultimaPantalla: (c.ultima_pantalla as string | null) ?? null, error: (c.error as string | null) ?? null,
    creadoEn: c.creado_en as string, enviadoEn: (c.enviado_en as string | null) ?? null, entregadoEn: (c.entregado_en as string | null) ?? null,
    resueltoEn: (c.resuelto_en as string | null) ?? null, resolucion: (c.resolucion as string | null) ?? null,
    gestion: (c.gestion as string | null) ?? null, aplazadaHasta: (c.aplazada_hasta as string | null) ?? null,
  }));
  const metricas = metricasRecuperacion(filas.map((f): CasoMetrica => ({
    tipo: f.tipo as CasoMetrica['tipo'], canal: f.canal as CasoMetrica['canal'], estado: f.estado as CasoMetrica['estado'],
    enviadoEn: f.enviadoEn, resueltoEn: f.resueltoEn, resolucion: f.resolucion as CasoMetrica['resolucion'],
  })));
  return NextResponse.json({
    activo, pausados: (pausas.data ?? []).map(p => p.studio_id as string), casos: filas, metricas,
    // Hoy no existe canal de WhatsApp de plataforma: todo sale por correo.
    whatsapp: { disponible: false },
  });
}

export async function POST(req: NextRequest) {
  const g = await exigirPermiso(req, 'studios.update');
  if ('error' in g) return g.error;
  const db = getSupabaseAdmin();
  if (!db) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });
  const a = leerAccionRecuperacion(await req.json().catch(() => null));
  if (!a) return NextResponse.json({ error: 'Acción no válida.' }, { status: 400 });

  if (a.accion === 'interruptor') {
    const antes = await interruptorGlobal(db);
    const { error } = await db.from('ajustes_plataforma').upsert({
      clave: 'recuperacion_automatica', valor: { activa: a.activar }, actualizado_en: new Date().toISOString(), actualizado_por: g.admin.userId,
    }, { onConflict: 'clave' });
    if (error) return NextResponse.json({ error: 'No se ha podido guardar el interruptor.' }, { status: 500 });
    await registrar(db, req, {
      actor: g.admin, accion: 'recuperacion.interruptor.cambiado', objetivoTipo: 'ajuste', objetivoId: 'recuperacion_automatica',
      resumen: `Recuperación automática: ${a.activar ? 'encendida' : 'apagada'}`, antes: { activa: antes }, despues: { activa: a.activar },
    });
    return NextResponse.json({ ok: true, activo: a.activar });
  }

  if (a.accion === 'pausar') {
    const { data: e } = await db.from('studios').select('id').eq('id', a.studioId).maybeSingle();
    if (!e) return NextResponse.json({ error: 'Estudio no encontrado.' }, { status: 404 });
    const { error } = a.pausar
      ? await db.from('recuperacion_pausas').upsert({ studio_id: a.studioId, por: g.admin.userId }, { onConflict: 'studio_id' })
      : await db.from('recuperacion_pausas').delete().eq('studio_id', a.studioId);
    if (error) return NextResponse.json({ error: 'No se ha podido guardar.' }, { status: 500 });
    await registrar(db, req, {
      actor: g.admin, accion: a.pausar ? 'recuperacion.estudio.pausado' : 'recuperacion.estudio.reanudado',
      objetivoTipo: 'studio', objetivoId: a.studioId, resumen: `Recuperación automática ${a.pausar ? 'pausada' : 'reanudada'} en un estudio`,
    });
    return NextResponse.json({ ok: true });
  }

  const hasta = a.gestion === 'aplazada' ? masDias(hoyEnEstudio(), a.dias ?? 7) : null;
  const { data, error } = await db.from('recuperacion_casos').update({
    gestion: a.gestion, aplazada_hasta: hasta, gestion_en: new Date().toISOString(), gestion_por: g.admin.userId,
    ...(a.gestion === 'cerrada' ? { resuelto_en: new Date().toISOString(), resolucion: 'manual' } : {}),
  }).eq('id', a.id).select('id, studio_id').maybeSingle();
  if (error) return NextResponse.json({ error: 'No se ha podido guardar.' }, { status: 500 });
  if (!data) return NextResponse.json({ error: 'Caso no encontrado.' }, { status: 404 });
  await registrar(db, req, {
    actor: g.admin, accion: `recuperacion.caso.${a.gestion}`, objetivoTipo: 'studio', objetivoId: data.studio_id as string,
    resumen: `Caso de recuperación: ${a.gestion}`,
  });
  return NextResponse.json({ ok: true });
}
