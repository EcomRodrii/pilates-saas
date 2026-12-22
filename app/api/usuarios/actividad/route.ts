import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { puedeVerAuditoriaFinanciera } from '@/lib/permisos-reglas';
import { describirEntrada, entradaDeFila } from '@/lib/auditoria-estudio';

export const dynamic = 'force-dynamic';

const POR_PAGINA = 50;

// La actividad de un usuario (lo que ha hecho y lo que le han hecho) o la de todo el estudio.
// Solo la propietaria, como la RLS de `auditoria_estudio`.
export async function GET(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeVerAuditoriaFinanciera(sesion.rol)) return NextResponse.json({ error: 'La actividad la ve el propietario' }, { status: 403 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  const instructorId = req.nextUrl.searchParams.get('usuario');
  const { data: fichas, error: errFichas } = await admin.from('instructores')
    .select('*').eq('studio_id', sesion.studioId);
  const { data: estudio, error: errEstudio } = await admin.from('studios')
    .select('owner_auth_user_id').eq('id', sesion.studioId).single();
  if (errFichas || errEstudio) return NextResponse.json({ error: 'No se ha podido cargar la actividad' }, { status: 500 });

  let q = admin.from('auditoria_estudio').select('*').eq('studio_id', sesion.studioId)
    .order('id', { ascending: false }).limit(POR_PAGINA);
  if (instructorId) {
    const ficha = (fichas ?? []).find(f => f.id === instructorId);
    const cuenta = instructorId === 'duena' ? (estudio?.owner_auth_user_id as string | null) : ((ficha?.auth_user_id ?? ficha?.cuenta_bloqueada) as string | null | undefined) ?? null;
    if (!ficha && instructorId !== 'duena') return NextResponse.json({ error: 'No encontrado' }, { status: 404 });
    // Los dos valores salen de la base de datos (no de la petición): seguros dentro de `or()`.
    const filtros = [
      ...(cuenta ? [`actor_uid.eq.${cuenta}`] : []),
      ...(ficha ? [`and(tabla.eq.instructores,fila_id.eq."${String(ficha.id).replaceAll('"', '')}")`] : []),
    ];
    if (filtros.length === 0) return NextResponse.json({ entradas: [] });
    q = q.or(filtros.join(','));
  }
  const { data, error } = await q;
  if (error) return NextResponse.json({ error: 'No se ha podido cargar la actividad' }, { status: 500 });

  const nombres = new Map((fichas ?? []).flatMap(f => {
    const uid = (f.auth_user_id ?? f.cuenta_bloqueada) as string | null | undefined;
    return uid ? [[uid, f.nombre as string] as const] : [];
  }));
  const entradas = (data ?? [])
    .map(entradaDeFila)
    .filter(e => e !== null)
    .map(e => describirEntrada(e, { nombreDeActor: uid => nombres.get(uid) }));
  return NextResponse.json({ entradas });
}
