import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { verificarTokenInstructora } from '@/lib/sustituciones/token';
import { enlaceRevocado } from '@/lib/sustituciones/enlaces';
import { depsDeGoTrue, prepararCuentaParaCodigo } from '@/lib/equipo/preparar-acceso';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { enmascararCorreo } from '@/lib/student/entrada-codigo';

// Paso previo al código de una invitación de equipo (ver `lib/equipo/preparar-acceso.ts`). Sin sesión: la
// autoridad es el enlace firmado y vigente, y el correo sale de la ficha, nunca de la petición. No une
// ninguna cuenta a ninguna ficha: eso sigue siendo cosa de `/api/equipo/reclamar`.
//
// El correo que se ha escrito solo se COMPARA con el de la ficha: la pantalla lo conoce tapado y daba por buena
// una errata a partir de la tercera letra, así que el código salía a otra dirección y abría allí una cuenta.

const ENLACE_NO_VALIDO = 'Este enlace ya no vale. Pídele a tu estudio que te lo envíe de nuevo.';
const ERROR_SISTEMA = 'No hemos podido preparar tu acceso. Inténtalo de nuevo en unos segundos.';

/** `null` si es el mismo, o si no hay con qué comparar (una pestaña abierta desde antes no lo manda). */
function otroCorreo(escrito: unknown, deLaFicha: string | undefined): NextResponse | null {
  if (typeof escrito !== 'string' || !escrito.trim() || !deLaFicha) return null;
  if (escrito.trim().toLowerCase() === deLaFicha.toLowerCase()) return null;
  return NextResponse.json({ error: `Ese correo no es el de la invitación (${enmascararCorreo(deLaFicha)}). Revísalo, por si hay alguna letra cambiada.` }, { status: 400 });
}

export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'equipo-preparar-acceso', { max: 10, windowSeconds: 60 });
  if (limited) return limited;

  const body = await req.json().catch(() => null) as { token?: unknown; correo?: unknown } | null;
  const token = typeof body?.token === 'string' ? body.token : null;
  const claim = token ? verificarTokenInstructora(token, 'invitacion') : null;
  if (!token || !claim) return NextResponse.json({ error: ENLACE_NO_VALIDO }, { status: 400 });

  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: ERROR_SISTEMA }, { status: 503 });

  try {
    const { data: ficha, error } = await admin
      // `*`: `acceso_bloqueado` puede no existir aún en la base de datos.
      .from('instructores').select('*')
      .eq('id', claim.instructorId).eq('studio_id', claim.studioId)
      .maybeSingle();
    if (error) throw error;
    if (!ficha || ficha.activo === false || ficha.acceso_bloqueado === true) {
      return NextResponse.json({ error: ENLACE_NO_VALIDO }, { status: 400 });
    }
    // Con cuenta ya unida no hay nada que preparar. Antes de mirar la revocación: canjear el enlace
    // lo gasta, y quien vuelve a abrirlo tiene que poder pedir su código. Tampoco se compara el correo: el de
    // entrar puede haber cambiado desde entonces, una errata ya no abre cuenta y este enlace no debe decir cuál era.
    if (ficha.auth_user_id) return NextResponse.json({ ok: true });
    if (await enlaceRevocado(admin, claim.instructorId, 'invitacion', token)) {
      return NextResponse.json({ error: ENLACE_NO_VALIDO }, { status: 400 });
    }
    const email = (ficha.email as string | null)?.trim();
    const distinto = otroCorreo(body?.correo, email);
    if (distinto) return distinto;
    if (email) await prepararCuentaParaCodigo(depsDeGoTrue(admin), email);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorInterno('equipo/preparar-acceso:POST', err, ERROR_SISTEMA);
  }
}
