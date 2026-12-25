'use server';

import { requireAuthInServerAction } from '@/lib/auth-server-action';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { puedeActivarAccesoDelRol, puedeGestionarClientas, puedeGuardarAccesoDeFicha, puedeGestionarEquipo, rolesQuePuedeAsignar } from '@/lib/permisos-reglas';
import { leerSnapshotParaBaja, registrarBajaCartera } from '@/lib/instructor-dependency';
import { obtenerOFirmarEnlace, marcarEnlaceEnviadoPorEmail } from '@/lib/sustituciones/enlaces';
import { enviarEmailSolicitudDisponibilidad } from '@/lib/emails/solicitud-disponibilidad-server';
import { quienFirma } from '@/lib/equipo/quien-firma';
import * as Sentry from '@sentry/nextjs';
import { ErrorAccion } from '@/lib/actions/errores';
import { reiniciaAccesoAlCambiarEmail } from '@/lib/equipo/reinicio-acceso';
import type { Rol } from '@/lib/types';
import { registrarAuditoriaServidor } from '@/lib/auditoria/registrar-servidor';
import { errorDeAcceso } from '@/lib/usuarios/errores';

/**
 * equipoAction
 * Migrated from: app/api/equipo/route.ts
 * HTTP Methods: POST (crear), PATCH (editar), DELETE (baja)
 */

const EMAIL_DUPLICADO = 'instructores_email_unico_por_estudio';
function esEmailDuplicado(error: { code?: string; message?: string } | null): boolean {
  return error?.code === '23505' && (error.message ?? '').includes(EMAIL_DUPLICADO);
}

const ROLES_VALIDOS = new Set(['PROPIETARIO', 'MANAGER', 'RECEPCION', 'INSTRUCTOR']);

/**
 * La cuenta propietaria del estudio. Su ficha manda sobre `owner_auth_user_id` al resolver el rol,
 * así que otra persona (aunque tenga rol de propietaria) no puede degradarla, darla de baja ni
 * cambiarle el correo de acceso. Aquí se escribe con service-role: la guardia SQL no lo ve.
 */
async function cuentaPropietaria(
  admin: NonNullable<ReturnType<typeof getSupabaseAdmin>>,
  studioId: string,
): Promise<string | null> {
  const { data, error } = await admin.from('studios').select('owner_auth_user_id').eq('id', studioId).maybeSingle();
  // Sin poder leerlo no se sigue: se daría por hecho que no hay dueña que proteger.
  if (error) throw new ErrorAccion('No se ha podido comprobar el estudio.', 500);
  return (data?.owner_auth_user_id as string | null | undefined) ?? null;
}

const FICHA_PROPIETARIA = 'Es la cuenta propietaria del estudio: eso solo lo puede cambiar ella.';

async function quedariaSinPropietaria(
  admin: NonNullable<ReturnType<typeof getSupabaseAdmin>>,
  studioId: string,
  idExcluido: string,
): Promise<boolean> {
  const { count } = await admin!
    .from('instructores')
    .select('id', { count: 'exact', head: true })
    .eq('studio_id', studioId)
    .eq('rol', 'PROPIETARIO')
    .eq('activo', true)
    .neq('id', idExcluido);
  return (count ?? 0) === 0;
}

// `bio` es la bio pública que pinta la ficha de instructora del portal
// (app/portal/[slug]/instructores/[instructorId]/page.tsx:148). El formulario
// de Equipo la edita y la envía desde siempre, pero ninguna de las dos listas
// blancas la copiaba: la pantalla decía "Cambios guardados" y la columna
// `instructores.bio` nunca se escribía. El límite de 400 es el mismo que
// muestra el contador del formulario — la validación de cliente no puede ser
// la única.
function saneaBio(src: Record<string, unknown>): string | null {
  const v = src.bio;
  if (v == null || v === '') return null;
  return String(v).trim().slice(0, 400) || null;
}

function saneaFieldsPropietario(src: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if ('bio' in src) out.bio = saneaBio(src);
  if ('nombre' in src) out.nombre = String(src.nombre ?? '').trim();
  if ('email' in src) out.email = src.email == null || src.email === '' ? null : String(src.email).trim();
  if ('telefono' in src) out.telefono = src.telefono == null || src.telefono === '' ? null : String(src.telefono).trim();
  if ('color' in src) out.color = String(src.color ?? '');
  if ('avatar' in src) out.avatar = src.avatar == null ? null : String(src.avatar);
  if ('fotoUrl' in src) out.foto_url = src.fotoUrl == null ? null : String(src.fotoUrl);
  if ('activo' in src) out.activo = Boolean(src.activo);
  if ('rol' in src && ROLES_VALIDOS.has(String(src.rol))) out.rol = String(src.rol);
  if ('daClases' in src) out.da_clases = Boolean(src.daClases);
  return out;
}

function saneaFieldsPropios(src: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if ('bio' in src) out.bio = saneaBio(src);
  if ('nombre' in src) out.nombre = String(src.nombre ?? '').trim();
  if ('email' in src) out.email = src.email == null || src.email === '' ? null : String(src.email).trim();
  if ('telefono' in src) out.telefono = src.telefono == null || src.telefono === '' ? null : String(src.telefono).trim();
  if ('color' in src) out.color = String(src.color ?? '');
  if ('avatar' in src) out.avatar = src.avatar == null ? null : String(src.avatar);
  if ('fotoUrl' in src) out.foto_url = src.fotoUrl == null ? null : String(src.fotoUrl);
  return out;
}

async function crearInstructora(
  admin: NonNullable<ReturnType<typeof getSupabaseAdmin>>,
  sesion: Awaited<ReturnType<typeof requireAuthInServerAction>>,
  body: Record<string, unknown>,
) {
  const id = typeof body?.id === 'string' ? body.id : null;
  const nombre = String(body?.nombre ?? '').trim();
  if (!id || !nombre) throw new ErrorAccion('Faltan datos obligatorios (id, nombre)', 400);

  const rol = ROLES_VALIDOS.has(String(body?.rol)) ? String(body?.rol) : 'INSTRUCTOR';
  if (!rolesQuePuedeAsignar(sesion.rol).includes(rol as never)) {
    throw new ErrorAccion('No puedes dar ese nivel de acceso. Pídeselo al propietario.', 403);
  }

  const email = body?.email == null || body?.email === '' ? null : String(body.email).trim();

  type EstudioAlta = { cadena_id: string | null; nombre: string | null; color_primario: string | null; logo_url: string | null };
  let authUserIdVinculado: string | null = null;
  let estudio: EstudioAlta | null = null;

  if (email) {
    const { data } = await admin.from('studios')
      .select('cadena_id, nombre, color_primario, logo_url').eq('id', sesion.studioId).maybeSingle();
    estudio = data as EstudioAlta | null;
    const cadenaId = estudio?.cadena_id ?? null;
    if (cadenaId) {
      const { data: existente } = await admin
        .from('instructores')
        .select('auth_user_id, studios!inner(cadena_id)')
        .eq('email', email)
        .eq('activo', true)
        .not('auth_user_id', 'is', null)
        .eq('studios.cadena_id', cadenaId)
        .neq('studio_id', sesion.studioId)
        .limit(1)
        .maybeSingle();
      authUserIdVinculado = (existente as { auth_user_id: string | null } | null)?.auth_user_id ?? null;
      // Un manager da de alta a su recepcionista, pero no le deja la cuenta en
      // marcha: vincularla aquí saltaría el paso de quien puede mover dinero (el
      // enlace firmado, `emisorPuedeDarlo`). La ficha se crea igualmente, sin
      // cuenta, y su acceso lo activa quien puede.
      if (authUserIdVinculado && !puedeActivarAccesoDelRol(sesion.rol, rol as Rol)) {
        authUserIdVinculado = null;
      }
    }
  }

  const row = {
    id,
    studio_id: sesion.studioId,
    nombre,
    email,
    telefono: body?.telefono == null || body?.telefono === '' ? null : String(body.telefono).trim(),
    color: String(body?.color ?? '#F7A6C4'),
    activo: body?.activo == null ? true : Boolean(body.activo),
    avatar: body?.avatar == null ? null : String(body.avatar),
    foto_url: body?.fotoUrl == null ? null : String(body.fotoUrl),
    // Mismo motivo que en las dos listas blancas de arriba: el alta también
    // envía `bio` desde el formulario de Equipo.
    bio: saneaBio(body),
    rol,
    auth_user_id: authUserIdVinculado,
    // Solo lo manda «Usuarios y permisos» (una persona que no da clases). Sin él, el valor de la
    // base de datos (true), como siempre.
    ...(body?.daClases === false ? { da_clases: false } : {}),
  };

  if (authUserIdVinculado && rol !== 'PROPIETARIO' && authUserIdVinculado !== sesion.userId
      && authUserIdVinculado === await cuentaPropietaria(admin, sesion.studioId)) {
    throw new ErrorAccion(FICHA_PROPIETARIA, 403);
  }

  const { error } = await admin.from('instructores').insert(row);
  if (esEmailDuplicado(error)) {
    throw new ErrorAccion('Ya hay una ficha con ese correo en tu equipo. Si está de baja, reactívala; si se le quitó el acceso, devuélveselo en Usuarios y permisos. Así conserva su historial.', 409);
  }
  if (error?.message?.includes('CUENTA_BLOQUEADA')) {
    throw new ErrorAccion(errorDeAcceso(error.message).error, 409);
  }
  if (error) {
    Sentry.captureException(error, { tags: { area: 'equipo', accion: 'crear' } });
    throw new ErrorAccion('No se ha podido guardar el miembro del equipo.', 500);
  }

  if (email && rol === 'INSTRUCTOR') {
    try {
      const token = await obtenerOFirmarEnlace(admin, sesion.studioId, id, 'disponibilidad');
      const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3001';
      const r = await enviarEmailSolicitudDisponibilidad({
        to: email,
        nombre,
        propietariaNombre: await quienFirma(admin, sesion, estudio?.nombre),
        estudioNombre: estudio?.nombre ?? 'tu estudio',
        colorPrimario: estudio?.color_primario,
        logoUrl: estudio?.logo_url,
        url: `${appUrl}/disponibilidad/${token}`,
      });
      if (r.ok) await marcarEnlaceEnviadoPorEmail(admin, id, 'disponibilidad');
    } catch (e) {
      Sentry.captureException(e);
    }
  }

  await registrarAuditoriaServidor(admin, {
    sesion, tabla: 'instructores', filaId: id, operacion: 'INSERT',
    despues: { rol }, contexto: { accion: 'USUARIO_CREADO', nombre },
  });

  return { ok: true, vinculada: authUserIdVinculado !== null };
}

async function editarInstructora(
  admin: NonNullable<ReturnType<typeof getSupabaseAdmin>>,
  sesion: Awaited<ReturnType<typeof requireAuthInServerAction>>,
  body: { id?: unknown; changes?: unknown },
) {
  const id = typeof body?.id === 'string' ? body.id : null;
  const changes = (body?.changes ?? {}) as Record<string, unknown>;
  if (!id) throw new ErrorAccion('Falta el id', 400);

  const { data: ficha } = await admin
    .from('instructores')
    .select('id, studio_id, auth_user_id, rol, nombre, activo, email')
    .eq('id', id)
    .eq('studio_id', sesion.studioId)
    .maybeSingle();

  if (!ficha) throw new ErrorAccion('Ficha no encontrada', 404);

  const esPropietario = sesion.rol === 'PROPIETARIO';
  const esPropia = ficha.auth_user_id === sesion.userId;
  const puedeEditarEsaFicha =
    sesion.rol === 'MANAGER' && rolesQuePuedeAsignar('MANAGER').includes(ficha.rol as never);

  if (!esPropietario && !esPropia && !puedeEditarEsaFicha) {
    throw new ErrorAccion('Solo puedes editar tu propia ficha', 403);
  }

  const update = (esPropietario || puedeEditarEsaFicha)
    ? saneaFieldsPropietario(changes)
    : saneaFieldsPropios(changes);

  if (!esPropietario && 'rol' in update
      && !rolesQuePuedeAsignar(sesion.rol).includes(update.rol as never)) {
    throw new ErrorAccion('No puedes dar ese nivel de acceso. Pídeselo al propietario.', 403);
  }

  // Cambiar el rol de una ficha SIN cuenta es preparar un alta (un manager puede). En una ficha CON
  // cuenta, cambiar el rol o reactivarla activa ese acceso ahora mismo: si mueve dinero, lo decide quien
  // puede moverlo, igual que en el enlace firmado. La misma regla la aplica en base de datos el trigger
  // `instructores_rol_dinero_exige_permiso`.
  if (!puedeGuardarAccesoDeFicha(
    sesion.rol,
    { rol: ficha.rol as Rol, activo: ficha.activo as boolean | null, tieneCuenta: Boolean(ficha.auth_user_id) },
    update,
  )) {
    throw new ErrorAccion('Esa persona tiene cuenta: darle acceso a cobrar lo decide el propietario.', 403);
  }

  if ('nombre' in update && !String(update.nombre).trim()) {
    throw new ErrorAccion('El nombre no puede quedar vacío', 400);
  }

  if (Object.keys(update).length === 0) {
    throw new ErrorAccion('Nada que actualizar', 400);
  }

  const dejaDeSerPropietariaActiva = ficha.rol === 'PROPIETARIO'
    && ((update.rol !== undefined && update.rol !== 'PROPIETARIO') || update.activo === false);
  if (dejaDeSerPropietariaActiva && await quedariaSinPropietaria(admin, sesion.studioId, ficha.id)) {
    throw new ErrorAccion('No puedes hacer esto: dejarías el estudio sin ningún propietario activo. Da de alta a otro propietario antes.', 409);
  }

  const tocaElAcceso = (update.rol !== undefined && update.rol !== ficha.rol)
    || (update.activo === false && ficha.activo !== false)
    || ('email' in update && (update.email ?? null) !== (ficha.email ?? null));
  if (tocaElAcceso && !esPropia && ficha.auth_user_id
      && ficha.auth_user_id === await cuentaPropietaria(admin, sesion.studioId)) {
    throw new ErrorAccion(FICHA_PROPIETARIA, 403);
  }

  const pasaAInactiva = ficha.activo === true && update.activo === false;

  // Cambiarle el correo le reinicia el acceso: entra con el nuevo (ver
  // `lib/equipo/reinicio-acceso.ts`). Sin esto seguía unida a la cuenta del
  // correo antiguo y, al entrar en la app con el nuevo, se la daba de alta como
  // alumna (15-sep-2026).
  const accesoReiniciado = 'email' in update && reiniciaAccesoAlCambiarEmail({
    emailAntes: (ficha.email as string | null) ?? null,
    emailNuevo: (update.email as string | null) ?? null,
    tieneCuenta: Boolean(ficha.auth_user_id),
    rol: (ficha.rol as Rol | null) ?? null,
    esPropia,
  });
  if (accesoReiniciado) update.auth_user_id = null;

  const { error } = await admin
    .from('instructores')
    .update(update)
    .eq('id', id)
    .eq('studio_id', sesion.studioId);

  if (esEmailDuplicado(error)) {
    throw new ErrorAccion('Ya hay alguien en tu equipo con ese email.', 409);
  }
  if (error) {
    Sentry.captureException(error, { tags: { area: 'equipo', accion: 'editar' } });
    throw new ErrorAccion('No se ha podido guardar la ficha.', 500);
  }

  if ('rol' in update && update.rol !== ficha.rol) {
    await registrarAuditoriaServidor(admin, {
      sesion, tabla: 'instructores', filaId: id, operacion: 'UPDATE',
      antes: { rol: ficha.rol }, despues: { rol: update.rol }, contexto: { accion: 'ROL_CAMBIADO', nombre: ficha.nombre },
    });
  }

  // Sus seguimientos de clientas pendientes pasan a no ser de nadie (los ve todo
  // el mostrador en «Por decidir»): si no, nadie los vería nunca. También si su
  // rol nuevo ya no gestiona clientas (p. ej. de recepción a instructora).
  const dejaDeGestionarClientas = 'rol' in update && update.rol !== ficha.rol
    && !puedeGestionarClientas(update.rol as Rol);
  if ((pasaAInactiva || accesoReiniciado || dejaDeGestionarClientas) && ficha.auth_user_id) {
    await desasignarSeguimientos(admin, sesion.studioId, ficha.auth_user_id as string);
  }

  if (pasaAInactiva && ficha.nombre) {
    const snapshotBaja = await leerSnapshotParaBaja(admin, sesion.studioId, id).catch(() => null);
    if (snapshotBaja) {
      await registrarBajaCartera(admin, {
        studioId: sesion.studioId,
        instructorId: id,
        instructorNombre: ficha.nombre,
        snapshot: snapshotBaja,
      }).catch(e => { Sentry.captureException(e); });
    }
  }

  return { ok: true, accesoReiniciado };
}

/**
 * Los seguimientos de clientas pendientes de una cuenta que deja el equipo (o
 * pierde su acceso) pasan a «de nadie», que los ve todo el mostrador. Lo que
 * falle aquí no deshace la baja: se avisa a Sentry y la baja sigue.
 */
async function desasignarSeguimientos(
  admin: NonNullable<ReturnType<typeof getSupabaseAdmin>>,
  studioId: string,
  cuenta: string,
) {
  const { error } = await admin.from('tareas')
    .update({ asignada_a: null })
    .eq('studio_id', studioId).eq('estado', 'PENDIENTE').eq('asignada_a', cuenta);
  if (error) Sentry.captureException(error, { tags: { area: 'equipo', accion: 'desasignar-seguimientos' } });
}

async function bajaInstructora(
  admin: NonNullable<ReturnType<typeof getSupabaseAdmin>>,
  sesion: Awaited<ReturnType<typeof requireAuthInServerAction>>,
  body: { id?: unknown },
) {
  const id = typeof body?.id === 'string' ? body.id : null;
  if (!id) throw new ErrorAccion('Falta el id', 400);

  const { data: victima } = await admin
    .from('instructores').select('rol, nombre, auth_user_id').eq('id', id).eq('studio_id', sesion.studioId).maybeSingle();

  if (sesion.rol !== 'PROPIETARIO') {
    if (!victima || !rolesQuePuedeAsignar(sesion.rol).includes(victima.rol as never)) {
      throw new ErrorAccion('No puedes dar de baja a esta persona.', 403);
    }
  }

  if (victima?.auth_user_id && victima.auth_user_id !== sesion.userId
      && victima.auth_user_id === await cuentaPropietaria(admin, sesion.studioId)) {
    throw new ErrorAccion(FICHA_PROPIETARIA, 403);
  }

  if (victima?.rol === 'PROPIETARIO' && await quedariaSinPropietaria(admin, sesion.studioId, id)) {
    throw new ErrorAccion('No puedes hacer esto: dejarías el estudio sin ningún propietario activo.', 409);
  }

  const snapshotBaja = victima?.nombre
    ? await leerSnapshotParaBaja(admin, sesion.studioId, id).catch(() => null)
    : null;

  // Auditoría de producto (P0-5): esto era un DELETE duro, pero el modal de
  // confirmación (app/(dashboard)/equipo/page.tsx) promete "las clases y citas
  // ya asignadas no se borran". `sesiones_instructor_id_fkey` es NO ACTION (no
  // SET NULL) — el DELETE fallaba con 23503 en cuanto la instructora tenía una
  // sola clase asignada, contradiciendo esa promesa. `activo` ya es el flag de
  // baja que usa el resto del producto (PATCH lo reactiva, los listados de
  // equipo/candidatas ya filtran por él) — dar de baja es solo desactivar.
  const { error } = await admin.from('instructores')
    .update({ activo: false }).eq('id', id).eq('studio_id', sesion.studioId);
  if (error) {
    Sentry.captureException(error, { tags: { area: 'equipo', accion: 'baja' } });
    throw new ErrorAccion('No se ha podido dar de baja.', 500);
  }

  if (victima?.auth_user_id) await desasignarSeguimientos(admin, sesion.studioId, victima.auth_user_id as string);

  if (snapshotBaja && victima?.nombre) {
    await registrarBajaCartera(admin, {
      studioId: sesion.studioId,
      instructorId: id,
      instructorNombre: victima.nombre,
      snapshot: snapshotBaja,
    }).catch(e => { Sentry.captureException(e); });
  }

  return { ok: true };
}

export async function equipoAction(input: {
  method?: string;
  id?: string;
  changes?: Record<string, unknown>;
  [key: string]: unknown;
}) {
  const sesion = await requireAuthInServerAction();
  const admin = getSupabaseAdmin();

  if (!admin) throw new ErrorAccion('Servidor no configurado', 503);

  const method = (input.method || 'POST').toUpperCase();

  if (method === 'POST') {
    if (!puedeGestionarEquipo(sesion.rol)) {
      throw new ErrorAccion('No tienes permiso para gestionar el equipo', 403);
    }
    return await crearInstructora(admin, sesion, input);
  }

  if (method === 'PATCH') {
    return await editarInstructora(admin, sesion, input as { id?: unknown; changes?: unknown });
  }

  if (method === 'DELETE') {
    if (!puedeGestionarEquipo(sesion.rol)) {
      throw new ErrorAccion('No tienes permiso para dar de baja a nadie', 403);
    }
    return await bajaInstructora(admin, sesion, input as { id?: unknown });
  }

  throw new ErrorAccion(`Método ${method} no soportado`, 405);
}
