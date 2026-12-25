'use server';

import { requireAuthInServerAction } from '@/lib/auth-server-action';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { puedeActivarAccesoDelRol, puedeGestionarEquipo, rolesQuePuedeAsignar } from '@/lib/permisos-reglas';
import type { Rol } from '@/lib/types';
import { enviarEmailInvitacionEquipo } from '@/lib/emails/invitacion-equipo-server';
import { emitirInvitacion } from '@/lib/sustituciones/enlaces';
import { quienFirma } from '@/lib/equipo/quien-firma';
import * as Sentry from '@sentry/nextjs';
import { registrarAuditoriaServidor } from '@/lib/auditoria/registrar-servidor';
import { ErrorAccion } from '@/lib/actions/errores';
import { origenDeAcceso } from '@/lib/auth/admin-host';

/**
 * equipoInvitarAction
 * Migrated from: app/api/equipo/invitar/route.ts
 * Envía (o reenvía) email de invitación a una instructora ya registrada
 */

export async function equipoInvitarAction(input: Record<string, unknown>) {
  const sesion = await requireAuthInServerAction();
  if (!puedeGestionarEquipo(sesion.rol)) {
    throw new ErrorAccion('No tienes permiso para invitar al equipo', 403);
  }

  const instructorId = typeof input?.instructorId === 'string' ? input.instructorId : null;
  if (!instructorId) {
    throw new ErrorAccion('Falta a quién invitar', 400);
  }

  const admin = getSupabaseAdmin();
  if (!admin) {
    throw new ErrorAccion('Servidor no configurado', 503);
  }

  const { data: instructor } = await admin
    .from('instructores')
    // `*`: `acceso_bloqueado` no existe hasta aplicar la migración de Usuarios y permisos.
    .select('*')
    .eq('id', instructorId)
    .eq('studio_id', sesion.studioId)
    .maybeSingle();

  if (!instructor) {
    throw new ErrorAccion('Esa persona ya no está en tu equipo.', 404);
  }

  // Y lo que la invitación no podría dar al abrirla (`ROL_POR_ENCIMA_DE_QUIEN_INVITA`,
  // lib/equipo/reclamar-reglas.ts): gerencia puede asignar recepción, pero no
  // activar el acceso de quien mueve dinero. Antes salía un correo que no servía.
  if (sesion.rol !== 'PROPIETARIO'
      && (!rolesQuePuedeAsignar(sesion.rol).includes(instructor.rol as never)
        || !puedeActivarAccesoDelRol(sesion.rol, instructor.rol as Rol))) {
    throw new ErrorAccion('No puedes invitar a esta persona. Pídeselo al propietario.', 403);
  }

  if (instructor.acceso_bloqueado === true) {
    throw new ErrorAccion('A esa persona se le quitó el acceso. Devuélveselo en Usuarios y permisos antes de invitarla.', 409);
  }

  if (!instructor.email) {
    throw new ErrorAccion('Esa persona no tiene email en su ficha. Añádeselo y vuelve a intentarlo.', 400);
  }

  if (instructor.auth_user_id) {
    throw new ErrorAccion('Esa persona ya tiene su acceso creado, no necesita invitación.', 409);
  }

  const { data: studio } = await admin
    .from('studios')
    .select('nombre, color_primario, logo_url')
    .eq('id', sesion.studioId)
    .maybeSingle();

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3001';

  // Cada envío firma un enlace NUEVO (7 días) y REVOCA el anterior
  // (instructor_enlaces_vigentes): corregir un correo mal tecleado y reenviar
  // deja sin valor la copia que fue a la dirección equivocada. Lleva firmados
  // quién invita y el rol de la ficha (lib/equipo/reclamar-reglas.ts).
  let token: string;
  try {
    token = await emitirInvitacion(admin, sesion.studioId, instructor.id as string, sesion.rol, instructor.rol as string);
  } catch (e) {
    Sentry.captureException(e, { tags: { area: 'equipo', accion: 'invitar' } });
    throw new ErrorAccion('No hemos podido preparar la invitación. Inténtalo de nuevo en unos segundos.', 500);
  }

  const envio = await enviarEmailInvitacionEquipo({
    to: instructor.email as string,
    nombre: instructor.nombre as string,
    propietariaNombre: await quienFirma(admin, sesion, studio?.nombre),
    estudioNombre: studio?.nombre ?? 'tu estudio',
    colorPrimario: studio?.color_primario,
    logoUrl: studio?.logo_url,
    rol: instructor.rol as string,
    url: `${origenDeAcceso(appUrl)}/invitacion?token=${encodeURIComponent(token)}`,
  });
  // Antes se contestaba «enviada» aunque el correo no saliera. Ahora además el
  // enlace anterior ya está revocado: decir la verdad para que se reintente.
  if (!envio.ok) {
    throw new ErrorAccion('No hemos podido enviar el correo de invitación. Vuelve a intentarlo en unos minutos.', 502);
  }

  await registrarAuditoriaServidor(admin, {
    sesion, tabla: 'instructores', filaId: instructor.id as string, operacion: 'UPDATE',
    antes: { invitacion: null }, despues: { invitacion: 'enviada' },
    contexto: { accion: 'USUARIO_INVITADO', nombre: instructor.nombre },
  });

  return { ok: true, email: instructor.email };
}
