import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { puedeActivarAccesoDelRol, puedeGestionarEquipo, rolesQuePuedeAsignar } from '@/lib/permisos-reglas';
import { estadoDeUsuario, vetoAcceso } from '@/lib/usuarios/reglas';
import type { DatosUsuarios, Usuario } from '@/lib/usuarios/tipos';
import type { Rol } from '@/lib/types';

export const dynamic = 'force-dynamic';

// Las personas con usuario (o que pueden tenerlo) de la sede de la sesión. Solo propietaria y
// gerencia. El estudio sale SIEMPRE de la sesión, nunca de la petición.
export async function GET(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeGestionarEquipo(sesion.rol)) return NextResponse.json({ error: 'No tienes permiso para ver los usuarios' }, { status: 403 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  const [estudio, fichas] = await Promise.all([
    admin.from('studios')
      .select('nombre, slug, owner_auth_user_id, recepcion_da_cortesias, instructoras_crean_clases')
      .eq('id', sesion.studioId).single(),
    // `*` a propósito: si la migración de este módulo aún no está aplicada, las columnas nuevas
    // simplemente no vienen y todo se comporta como antes.
    admin.from('instructores').select('*').eq('studio_id', sesion.studioId).order('nombre'),
  ]);
  if (estudio.error || fichas.error || !estudio.data) return NextResponse.json({ error: 'No se han podido cargar los usuarios' }, { status: 500 });
  const duena = (estudio.data.owner_auth_user_id as string | null) ?? null;

  const usuarios: Usuario[] = [];
  let duenaConFicha = false;
  for (const f of fichas.data ?? []) {
    const rol = ((f.rol as Rol | null) ?? 'INSTRUCTOR');
    const conCuenta = f.auth_user_id != null;
    const bloqueado = f.acceso_bloqueado === true;
    const esDuena = conCuenta && f.auth_user_id === duena;
    if (esDuena) duenaConFicha = true;
    // Sin cuenta, sin correo y en la app: es una instructora sin usuario, no un usuario.
    if (rol === 'INSTRUCTOR' && !conCuenta && !f.email && !bloqueado) continue;
    const esYo = f.auth_user_id === sesion.userId;
    const activo = f.activo !== false;
    const asignable = rolesQuePuedeAsignar(sesion.rol).includes(rol);
    usuarios.push({
      id: f.id as string,
      nombre: f.nombre as string,
      email: (f.email as string | null) ?? null,
      telefono: (f.telefono as string | null) ?? null,
      rol,
      estado: estadoDeUsuario({ activo, conCuenta, accesoBloqueado: bloqueado }),
      daClases: f.da_clases !== false,
      esDuena,
      esYo,
      conCuenta,
      accesoBloqueado: bloqueado,
      color: (f.color as string | null) ?? null,
      avatar: (f.avatar as string | null) ?? null,
      fotoUrl: (f.foto_url as string | null) ?? null,
      puedeCambiarAcceso: activo && vetoAcceso({ rolActor: sesion.rol, rolFicha: rol, esPropia: esYo, esDuena }) === null,
      puedeCambiarRol: !esDuena && !esYo && asignable && (!conCuenta || puedeActivarAccesoDelRol(sesion.rol, rol)),
      puedeInvitar: activo && !conCuenta && !bloqueado && !!f.email && asignable && puedeActivarAccesoDelRol(sesion.rol, rol),
    });
  }

  if (duena && !duenaConFicha) {
    const { data } = await admin.auth.admin.getUserById(duena);
    const email = data?.user?.email ?? null;
    const nombre = (data?.user?.user_metadata?.full_name as string | undefined)?.trim() || email?.split('@')[0] || 'Propietario';
    usuarios.unshift({
      id: 'duena', nombre, email, telefono: null, rol: 'PROPIETARIO', estado: 'ACTIVO', daClases: false,
      esDuena: true, esYo: duena === sesion.userId, color: null, avatar: null, fotoUrl: null,
      puedeCambiarAcceso: false, puedeCambiarRol: false, puedeInvitar: false,
    });
  }

  const respuesta: DatosUsuarios = {
    yo: { rol: sesion.rol, esDuena: duena === sesion.userId },
    usuarios,
    ajustes: {
      recepcionDaCortesias: estudio.data.recepcion_da_cortesias === true,
      instructorasCreanClases: estudio.data.instructoras_crean_clases !== false,
    },
    estudio: { nombre: (estudio.data.nombre as string) ?? '', slug: (estudio.data.slug as string | null) ?? null },
  };
  return NextResponse.json(respuesta);
}
