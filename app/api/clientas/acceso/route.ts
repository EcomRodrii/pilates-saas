import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { errorInterno } from '@/lib/errores-servidor';
import { puedeGestionarClientas } from '@/lib/permisos-reglas';
import { heredarDeLaCuenta } from '@/lib/student/heredar-cuenta-servidor';
import { DIAS_SOLICITUD, TOPE_PENDIENTES, proponerFicha, sinMigracion } from '@/lib/clientas/acceso-ficha-reglas';
import { crearInvitacion, rechazarSolicitud, revocarInvitacion } from '@/lib/clientas/acceso-ficha-servidor';

// ─────────────────────────────────────────────────────────────────────────────
// Lado del estudio de «Ya soy cliente»: las solicitudes para entrar en una ficha y las invitaciones personales.
//
// El estudio sale SIEMPRE de la sesión. Aprobar pasa por `vincular_ficha_clienta` (solo service_role, con candados):
// vuelve a comprobar estudio, que la solicitud siga pendiente, que la ficha no tenga cuenta y que esa cuenta no tenga
// otra ficha. Aquí no se vincula nada por nombre ni por móvil: eso solo propone.
// ─────────────────────────────────────────────────────────────────────────────

/** Lo que contesta `vincular_ficha_clienta` cuando no vincula. */
const MENSAJES: Record<string, string> = {
  solicitud_no_pendiente: 'Esa solicitud ya está resuelta.',
  ficha_no_valida: 'Esa ficha ya no existe o no es de tu estudio.',
  la_ficha_ya_tiene_cuenta: 'Esa ficha ya tiene a alguien dentro. Elige otra o rechaza la solicitud.',
  esa_cuenta_ya_tiene_ficha: 'Esa persona ya tiene otra ficha en tu estudio. Únelas desde Clientas o rechaza la solicitud.',
  correo_en_otra_ficha: 'Hay otra ficha con ese correo, quizá de una compra sin cuenta. Revísala: si es la buena, elígela; si sobra, cámbiale o quítale el correo y vuelve a confirmar.',
  correo_distinto: 'Esa ficha tiene otro correo. Si confirmas, se sustituye por el de la solicitud.',
  correo_cambiado: 'Ha cambiado su correo desde que lo pidió. Revisa la solicitud y vuelve a confirmar.',
  correo_sin_confirmar: 'Todavía no ha confirmado su correo.',
};

async function sesionConPermiso(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return { error: NextResponse.json({ error: 'No autorizado' }, { status: 401 }) } as const;
  if (!puedeGestionarClientas(sesion.rol)) return { error: NextResponse.json({ error: 'No tienes permiso para esto' }, { status: 403 }) } as const;
  const admin = getSupabaseAdmin();
  if (!admin) return { error: NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 }) } as const;
  return { sesion, admin } as const;
}

const nombreDe = (f: { nombre?: unknown; apellidos?: unknown }) => `${f.nombre ?? ''} ${f.apellidos ?? ''}`.trim();

export async function GET(req: NextRequest) {
  const ctx = await sesionConPermiso(req);
  if ('error' in ctx) return ctx.error;
  const { sesion, admin } = ctx;
  const socioId = req.nextUrl.searchParams.get('socioId');
  try {
    if (socioId) {
      // La ficha de una clienta: ¿tiene cuenta ya, o un enlace vivo?
      const { data: ficha, error: errorFicha } = await admin.from('socios').select('auth_user_id')
        .eq('id', socioId).eq('studio_id', sesion.studioId).is('borrado_en', null).maybeSingle();
      if (errorFicha) throw errorFicha;
      if (!ficha) return NextResponse.json({ activo: false, conCuenta: false, caduca: null });
      const { data, error } = await admin.from('accesos_ficha').select('expira_en')
        .eq('studio_id', sesion.studioId).eq('socio_id', socioId).eq('estado', 'INVITADA')
        .gt('expira_en', new Date().toISOString()).limit(1);
      if (sinMigracion(error)) return NextResponse.json({ activo: false, conCuenta: false, caduca: null });
      if (error) throw error;
      return NextResponse.json({ activo: true, conCuenta: !!ficha.auth_user_id, caduca: (data?.[0]?.expira_en as string | undefined) ?? null });
    }

    // La base no deja pasar de TOPE_PENDIENTES en espera; se pide el doble para que un desfase de reloj en el filtro de
    // caducidad no deje ninguna fuera.
    const { data: pendientes, error } = await admin.from('accesos_ficha')
      .select('id, nombre, email, telefono, socio_id, creada_en')
      .eq('studio_id', sesion.studioId).eq('estado', 'PENDIENTE')
      .gte('creada_en', new Date(Date.now() - DIAS_SOLICITUD * 86_400_000).toISOString())
      .order('creada_en', { ascending: true }).limit(TOPE_PENDIENTES * 2);
    if (sinMigracion(error)) return NextResponse.json({ activo: false, solicitudes: [], candidatas: [] });
    if (error) throw error;
    if (!pendientes?.length) return NextResponse.json({ activo: true, solicitudes: [], candidatas: [] });

    const fichas: { id: string; nombre: string; apellidos: string | null; email: string | null; telefono: string | null }[] = [];
    for (let desde = 0; ; desde += 1000) {
      const { data, error: errorFichas } = await admin.from('socios').select('id, nombre, apellidos, email, telefono')
        .eq('studio_id', sesion.studioId).is('auth_user_id', null).is('borrado_en', null)
        .order('nombre').order('id').range(desde, desde + 999);
      if (errorFichas) throw errorFichas;
      fichas.push(...(data ?? []));
      if ((data ?? []).length < 1000) break;
    }

    return NextResponse.json({
      activo: true,
      solicitudes: pendientes.map((p) => {
        const sug = proponerFicha(
          { id: p.id as string, nombre: (p.nombre as string | null) ?? '', telefono: p.telefono as string | null, socioId: p.socio_id as string | null },
          fichas,
        );
        return {
          id: p.id, nombre: p.nombre ?? '', email: p.email, telefono: p.telefono, pedidaEn: p.creada_en,
          sugerida: sug.socioId, coincide: sug.coincide,
        };
      }),
      // Para no confundir a dos con el mismo nombre, y para comparar con lo que ha escrito quien pide: los contactos de la
      // ficha, que son del propio estudio.
      candidatas: fichas.map((f) => ({
        id: f.id, nombre: nombreDe(f), detalle: f.email?.trim() || f.telefono?.trim() || '',
        email: f.email?.trim() || null, telefono: f.telefono?.trim() || null,
      })),
    });
  } catch (err) {
    return errorInterno('clientas/acceso GET', err);
  }
}

export async function POST(req: NextRequest) {
  const ctx = await sesionConPermiso(req);
  if ('error' in ctx) return ctx.error;
  const { sesion, admin } = ctx;
  const body = (await req.json().catch(() => null)) as
    { accion?: unknown; id?: unknown; socioId?: unknown; confirmaCorreo?: unknown } | null;
  const id = typeof body?.id === 'string' ? body.id : '';
  const socioId = typeof body?.socioId === 'string' ? body.socioId : '';
  const base = { studioId: sesion.studioId, por: sesion.userId };
  const falta = () => NextResponse.json({ error: 'Faltan datos' }, { status: 400 });
  try {
    switch (body?.accion) {
      case 'aprobar': {
        if (!/^[0-9a-f-]{36}$/i.test(id) || !socioId) return falta();
        const { data: resultado, error } = await admin.rpc('vincular_ficha_clienta', {
          p_studio: base.studioId, p_acceso: id, p_socio: socioId, p_por: base.por,
          p_confirma_correo: body.confirmaCorreo === true,
        });
        // 23505: la ficha o el correo se han cruzado entretanto. No se ha vinculado nada.
        if (error?.code === '23505') return NextResponse.json({ error: MENSAJES.correo_en_otra_ficha }, { status: 409 });
        if (error) return errorInterno('clientas/acceso aprobar', error);
        if (resultado !== 'ok') {
          const codigo = String(resultado);
          return NextResponse.json({ error: MENSAJES[codigo] ?? MENSAJES.solicitud_no_pendiente, codigo }, { status: 409 });
        }
        await despuesDeVincular(admin, base.studioId, socioId);
        return NextResponse.json({ ok: true });
      }
      case 'rechazar': {
        if (!/^[0-9a-f-]{36}$/i.test(id)) return falta();
        const hecho = await rechazarSolicitud(admin, { ...base, id });
        return hecho ? NextResponse.json({ ok: true }) : NextResponse.json({ error: MENSAJES.solicitud_no_pendiente }, { status: 409 });
      }
      case 'invitar': {
        if (!socioId) return falta();
        const r = await crearInvitacion(admin, { ...base, socioId });
        if (r === 'apagado') return NextResponse.json({ error: 'Los enlaces personales aún no están activados.' }, { status: 503 });
        if (r === 'ficha_no_valida') return NextResponse.json({ error: MENSAJES.ficha_no_valida }, { status: 404 });
        if (r === 'la_ficha_ya_tiene_cuenta') return NextResponse.json({ error: 'Ya ha entrado en la app: no necesita enlace.' }, { status: 409 });
        return NextResponse.json({ ok: true, ...r });
      }
      case 'revocar': {
        if (!socioId) return falta();
        await revocarInvitacion(admin, { ...base, socioId, yLoPedidoConElla: true });
        return NextResponse.json({ ok: true });
      }
      default:
        return NextResponse.json({ error: 'Acción no válida' }, { status: 400 });
    }
  } catch (err) {
    return errorInterno('clientas/acceso POST', err);
  }
}

/** Lo mismo que al vincularse sola por correo: recupera sus conversaciones y lo de su cuenta. Un fallo no deshace la unión. */
async function despuesDeVincular(admin: NonNullable<ReturnType<typeof getSupabaseAdmin>>, studioId: string, socioId: string) {
  try {
    const { data } = await admin.from('socios').select('auth_user_id').eq('id', socioId).eq('studio_id', studioId).maybeSingle();
    const cuenta = data?.auth_user_id as string | undefined;
    if (!cuenta) return;
    const { error } = await admin.from('conversacion_participantes')
      .update({ auth_user_id: cuenta }).eq('socio_id', socioId).eq('rol_en_conversacion', 'SOCIO').is('auth_user_id', null);
    if (error) console.error('[clientas/acceso] no se pudieron revincular sus conversaciones:', error.message);
    await heredarDeLaCuenta(admin, cuenta, socioId);
  } catch (err) {
    console.error('[clientas/acceso] vinculada, pero sin heredar los datos de su cuenta:', err);
  }
}
