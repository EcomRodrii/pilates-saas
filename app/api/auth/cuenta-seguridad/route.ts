import { NextRequest, NextResponse } from 'next/server';
import { verificarUsuarioSupabase } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { errorInterno } from '@/lib/errores-servidor';
import { nombreDispositivo, sesionDelToken } from '@/lib/auth/dispositivo-confianza-reglas';
import { motivoNoCerrar, type ActividadCuenta, type SesionAbierta } from '@/lib/auth/cuenta-seguridad-reglas';

// Mi perfil: las sesiones abiertas y la actividad de seguridad de LA PROPIA cuenta.
//   GET            ambas listas. `null` en una = todavía no se puede leer (no es «vacía»).
//   DELETE ?id=    cierra una sesión que no sea la de quien pregunta.
// La cuenta sale siempre del token, nunca de la petición. Quien tiene la verificación
// en dos pasos necesita haberla pasado (igual que en el resto del panel).
export const dynamic = 'force-dynamic';

const SIN_CACHE = { 'Cache-Control': 'no-store' };

async function cuenta(req: NextRequest) {
  // La puerta única: sin sesión, o con el segundo paso sin pasar, `null`.
  const usuario = await verificarUsuarioSupabase(req);
  const admin = getSupabaseAdmin();
  if (!usuario || !admin) return null;
  // El mismo Bearer que la puerta acaba de validar; de él solo sale qué sesión es esta.
  const token = req.headers.get('authorization')?.replace(/^Bearer /, '') ?? '';
  return { userId: usuario.userId, sesionId: sesionDelToken(token), admin };
}

export async function GET(req: NextRequest) {
  const c = await cuenta(req);
  if (!c) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const [s, a] = await Promise.all([
    c.admin.rpc('sesiones_de_cuenta', { p_usuario: c.userId }),
    c.admin.from('actividad_cuenta').select('tipo, detalle, creado_en')
      .eq('auth_user_id', c.userId).gte('creado_en', new Date(Date.now() - 365 * 86_400_000).toISOString()).order('creado_en', { ascending: false }).limit(20),
  ]);
  if (s.error) console.error('[cuenta-seguridad] sesiones', s.error.code);
  if (a.error) console.error('[cuenta-seguridad] actividad', a.error.code);
  const sesiones: SesionAbierta[] | null = s.error ? null
    : ((s.data ?? []) as { id: string; user_agent: string | null; ip: string | null; creada_en: string; ultima_en: string }[])
      .map(f => {
        // Sin navegador reconocible: así quedan las que abre nuestro servidor al entrar con
        // código, pero también un script de un tercero. No se atribuye a nadie y se enseña la IP.
        const sinIdentificar = !f.user_agent || /^node\b/i.test(f.user_agent);
        return {
          id: f.id, dispositivo: sinIdentificar ? 'Dispositivo no identificado' : nombreDispositivo(f.user_agent, false),
          ip: f.ip, creadaEn: f.creada_en, ultimaEn: f.ultima_en, esEsta: f.id === c.sesionId,
        };
      });
  const actividad: ActividadCuenta[] | null = a.error ? null
    : (a.data ?? []).map(f => ({ tipo: f.tipo as ActividadCuenta['tipo'], detalle: f.detalle as string | null, en: f.creado_en as string }));
  return NextResponse.json({ sesiones, actividad }, { headers: SIN_CACHE });
}

export async function DELETE(req: NextRequest) {
  const c = await cuenta(req);
  if (!c) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const id = new URL(req.url).searchParams.get('id');
  const motivo = motivoNoCerrar(id, c.sesionId);
  if (motivo) return NextResponse.json({ error: motivo }, { status: 400 });
  const { error } = await c.admin.rpc('cerrar_sesion_de_cuenta', { p_usuario: c.userId, p_sesion: id });
  if (error) return errorInterno('auth/cuenta-seguridad:DELETE', error, 'No se ha podido cerrar la sesión.');
  return NextResponse.json({ ok: true }, { headers: SIN_CACHE });
}
