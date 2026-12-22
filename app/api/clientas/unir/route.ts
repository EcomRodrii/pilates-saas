import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { errorInterno } from '@/lib/errores-servidor';
import { puedeGestionarClientas } from '@/lib/permisos-reglas';
import { conPosibleFicha, sugerirUniones } from '@/lib/clientas/sugerir-union';

// ─────────────────────────────────────────────────────────────────────────────
// Clientes que han entrado en la app con una ficha NUEVA y vacía porque el estudio importó la suya sin correo.
//
// GET: las fichas nuevas (cuenta, sin plan ni plazas), las fichas del estudio sin cuenta ni correo con las que podrían casar
//      y una sugerencia por nombre. Todo del estudio de la sesión: el cliente no manda ningún id para leer.
// POST: las une con `unir_fichas_clienta` (solo service_role, vuelve a comprobar estudio y que la nueva no tenga plan ni
//      cobros). El cliente solo manda los dos ids; el estudio sale de la sesión.
// ─────────────────────────────────────────────────────────────────────────────

const MENSAJES: Record<string, string> = {
  ficha_no_valida: 'Una de las dos fichas ya no existe o no es de tu estudio.',
  la_nueva_no_tiene_cuenta: 'Esa ficha no ha entrado en la app.',
  el_destino_ya_tiene_cuenta_o_correo: 'La ficha de destino ya tiene correo o cuenta: no hace falta unirla.',
  la_nueva_tiene_plan_o_cobros: 'La ficha nueva ya tiene plan, cobros o plazas; no se puede unir sola. Revísala a mano.',
  las_dos_tienen_reserva_en_la_misma_clase: 'Las dos fichas tienen reserva en la misma clase. Cancela una y vuelve a intentarlo.',
};

async function sesionConPermiso(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return { error: NextResponse.json({ error: 'No autorizado' }, { status: 401 }) } as const;
  if (!puedeGestionarClientas(sesion.rol)) return { error: NextResponse.json({ error: 'No tienes permiso para esto' }, { status: 403 }) } as const;
  const admin = getSupabaseAdmin();
  if (!admin) return { error: NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 }) } as const;
  return { sesion, admin } as const;
}

export async function GET(req: NextRequest) {
  const ctx = await sesionConPermiso(req);
  if ('error' in ctx) return ctx.error;
  const { sesion, admin } = ctx;
  try {
    const { data: socios } = await admin
      .from('socios')
      .select('id, nombre, apellidos, email, auth_user_id, fecha_alta, aceptacion_origen')
      .eq('studio_id', sesion.studioId)
      .is('borrado_en', null);
    const filas = socios ?? [];
    const [{ data: subs }, { data: plazas }] = await Promise.all([
      admin.from('suscripciones').select('socio_id').eq('studio_id', sesion.studioId),
      admin.from('plazas_fijas').select('socio_id').eq('studio_id', sesion.studioId),
    ]);
    const conPlan = new Set([...(subs ?? []), ...(plazas ?? [])].map((r) => r.socio_id as string));
    const hace30 = Date.now() - 30 * 24 * 3600 * 1000;

    const candidatas = filas.filter((s) => !s.auth_user_id && !String(s.email ?? '').trim());
    const ficha = (s: (typeof filas)[number]) => ({ id: s.id as string, nombre: s.nombre as string, apellidos: s.apellidos as string | null });
    const entradas = filas.filter((s) =>
      s.auth_user_id && !conPlan.has(s.id as string) && s.aceptacion_origen === 'PORTAL'
      && Date.parse(String(s.fecha_alta)) > hace30);
    const posibles = new Set(conPosibleFicha(entradas.map(ficha), candidatas.map(ficha)).map((f) => f.id));
    const nuevas = entradas.filter((s) => posibles.has(s.id as string));
    const sugerencias = sugerirUniones(nuevas.map(ficha), candidatas.map(ficha));
    return NextResponse.json({
      nuevas: nuevas.map((s) => {
        const sug = sugerencias.find((x) => x.nuevaId === s.id);
        return {
          id: s.id, nombre: `${s.nombre ?? ''} ${s.apellidos ?? ''}`.trim(), email: s.email,
          sugerido: sug?.destinoId ?? null, seguridad: sug?.seguridad ?? 'ninguna',
        };
      }),
      candidatas: candidatas.map((s) => ({ id: s.id, nombre: `${s.nombre ?? ''} ${s.apellidos ?? ''}`.trim() })),
      sinCorreo: candidatas.length,
    });
  } catch (err) {
    return errorInterno('clientas/unir GET', err);
  }
}

export async function POST(req: NextRequest) {
  const ctx = await sesionConPermiso(req);
  if ('error' in ctx) return ctx.error;
  const { sesion, admin } = ctx;
  const body = (await req.json().catch(() => null)) as { nuevaId?: unknown; destinoId?: unknown } | null;
  if (!body || typeof body.nuevaId !== 'string' || typeof body.destinoId !== 'string') {
    return NextResponse.json({ error: 'Faltan las dos fichas' }, { status: 400 });
  }
  try {
    const { error } = await admin.rpc('unir_fichas_clienta', {
      p_studio: sesion.studioId, p_nueva: body.nuevaId, p_destino: body.destinoId,
    });
    if (error) {
      const clave = Object.keys(MENSAJES).find((k) => error.message.includes(k));
      if (clave) return NextResponse.json({ error: MENSAJES[clave] }, { status: 409 });
      return errorInterno('clientas/unir POST', error);
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorInterno('clientas/unir POST', err);
  }
}
