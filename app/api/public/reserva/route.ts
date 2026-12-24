import { NextRequest, NextResponse } from 'next/server';
import { crearReservaPublica, cancelarReservaPublica, valorarExperienciaReservaPublica, socioAutenticado } from '@/lib/db/supabase-data-admin';
import { bloqueoPorPreguntasAlta } from '@/lib/db/preguntas-alta-admin';
import { bloqueoPorFirmaAcuerdos } from '@/lib/db/firma-acuerdos-admin';
import { verificarUsuarioSupabase } from '@/lib/auth-server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { respuestaPreflightWidget, conCorsWidget } from '@/lib/cors-widget';
import { bloqueoPorSuspension } from '@/lib/billing/billing-guard';
import { paginaCerradaParaPeticion } from '@/lib/publico/pagina-cerrada-peticion';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { concederClasePruebaGratis } from '@/lib/billing/clase-prueba';
import { accionesDeRechazo } from '@/lib/student/reserva-acciones';

// Crear o cancelar una reserva desde las páginas públicas (reserva/portal).
// SEGURIDAD: exige sesión real de socia (JWT de Supabase Auth) y deriva su id
// del token verificado — ya NO se acepta {socioId,email} del body, así nadie
// puede reservar/cancelar en nombre de otra socia conociendo su id+email.
//
// CORS: el bundle embebible manda ?studioId= en la URL (además del body) para
// que el preflight pueda resolver la lista blanca sin leer el body.
export async function OPTIONS(req: NextRequest) {
  return respuestaPreflightWidget(req);
}

export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'public-reserva', { max: 20, windowSeconds: 60 });
  if (limited) return limited;

  const body = await req.json().catch(() => null) as {
    accion?: 'crear' | 'cancelar' | 'valorar';
    studioId?: string;
    sesionId?: string;
    reservaId?: string;
    spotId?: string | null;
    valoracion?: number;
    /** «Clase de prueba» GRATIS: el plan de prueba que se estrena con esta reserva. */
    pruebaPlanId?: string;
    /** `'app'` = reserva desde la app de la alumna. */
    origen?: string;
  } | null;

  if (!body?.studioId) {
    return conCorsWidget(req, NextResponse.json({ error: 'Falta el estudio' }, { status: 400 }));
  }

  const user = await verificarUsuarioSupabase(req);
  if (!user) return conCorsWidget(req, NextResponse.json({ error: 'No autorizado' }, { status: 401 }));
  const socioId = await socioAutenticado(user.userId, body.studioId);
  if (!socioId) return conCorsWidget(req, NextResponse.json({ error: 'No autorizado' }, { status: 401 }));

  // El `codigo` del rechazo VIAJA al cliente además del texto: sin él, el
  // `switch` de lib/student/reserva-codigos.ts caía siempre en el `default`
  // y la app de la alumna pintaba «algo ha fallado, inténtalo de nuevo» para
  // TODO — clase completa, reserva duplicada, choque de horario— además de
  // reportar a Sentry cada rechazo normal de negocio como si fuera una avería.
  try {
    if (body.accion === 'crear') {
      // M-3 (auditoría 58ª pasada): solo para CREAR — cancelar o valorar una
      // reserva ya existente tiene que seguir funcionando aunque el estudio
      // esté suspendido; bloquearlo atraparía a una socia en una reserva que
      // no puede soltar.
      // Con la página oculta no se reserva desde fuera (solo CREAR: cancelar o
      // valorar lo ya reservado sigue abierto, por el mismo motivo de arriba).
      const cerrada = await paginaCerradaParaPeticion(req, body.studioId);
      if (cerrada) return conCorsWidget(req, cerrada);
      const bloqueo = await bloqueoPorSuspension(body.studioId);
      if (bloqueo) return conCorsWidget(req, bloqueo);
      if (!body.sesionId) return conCorsWidget(req, NextResponse.json({ error: 'Falta la sesión' }, { status: 400 }));
      // El estudio pide sus preguntas antes de reservar y le falta alguna.
      const sinPreguntas = await bloqueoPorPreguntasAlta(body.studioId, socioId, 'reservar');
      if (sinPreguntas) return conCorsWidget(req, sinPreguntas);
      // El estudio pide firmar sus acuerdos antes de reservar y no los ha firmado (lib/firma-acuerdos.ts).
      const sinFirma = await bloqueoPorFirmaAcuerdos(body.studioId, socioId, body.sesionId);
      if (sinFirma) return conCorsWidget(req, sinFirma);
      // «Clase de prueba» gratis: primero se le concede su bono de prueba (una
      // sola vez, lib/billing/clase-prueba.ts) y la reserva de siempre lo gasta.
      // Si ya lo tenía, se sigue igual: gasta lo que le quede o dice «sin plan».
      if (body.pruebaPlanId) {
        const admin = getSupabaseAdmin();
        if (!admin) return conCorsWidget(req, NextResponse.json({ error: 'Servicio no disponible' }, { status: 503 }));
        const prueba = await concederClasePruebaGratis(admin, {
          studioId: body.studioId, socioId, planId: body.pruebaPlanId, sesionId: body.sesionId,
        });
        if (!prueba.ok) {
          return conCorsWidget(req, NextResponse.json(
            { error: prueba.error, codigo: prueba.codigo },
            { status: prueba.codigo === 'error' ? 500 : 409 },
          ));
        }
      }
      const r = await crearReservaPublica({
        studioId: body.studioId, sesionId: body.sesionId, socioId, authUserId: user.userId, spotId: body.spotId ?? null,
        // La web y el widget mandan correo de confirmación; la app de la alumna ya avisa dentro (`origen: 'app'`).
        correo: body.origen !== 'app',
      });
      // El rechazo lleva el CÓDIGO (por qué) y las ACCIONES (qué puede hacer ahora), derivadas del código en
      // `lib/student/reserva-acciones.ts`: quien pinte la pantalla no tiene que comparar la frase del error.
      if ('error' in r) {
        return conCorsWidget(req, NextResponse.json({
          error: r.error,
          ...('codigo' in r ? { codigo: r.codigo, acciones: accionesDeRechazo(r.codigo) } : {}),
        }, { status: r.error === 'No autorizado' ? 401 : 400 }));
      }
      return conCorsWidget(req, NextResponse.json(r));
    }
    if (body.accion === 'cancelar') {
      if (!body.reservaId) return conCorsWidget(req, NextResponse.json({ error: 'Falta la reserva' }, { status: 400 }));
      const r = await cancelarReservaPublica({
        studioId: body.studioId, reservaId: body.reservaId, socioId, authUserId: user.userId,
      });
      if ('error' in r) return conCorsWidget(req, NextResponse.json({ error: r.error, ...('codigo' in r ? { codigo: r.codigo } : {}) }, { status: r.error === 'No autorizado' ? 401 : 400 }));
      return conCorsWidget(req, NextResponse.json(r));
    }
    if (body.accion === 'valorar') {
      if (!body.reservaId) return conCorsWidget(req, NextResponse.json({ error: 'Falta la reserva' }, { status: 400 }));
      if (typeof body.valoracion !== 'number') return conCorsWidget(req, NextResponse.json({ error: 'Falta la valoración' }, { status: 400 }));
      const r = await valorarExperienciaReservaPublica({
        studioId: body.studioId, reservaId: body.reservaId, socioId, authUserId: user.userId, valoracion: body.valoracion,
      });
      if ('error' in r) return conCorsWidget(req, NextResponse.json({ error: r.error, ...('codigo' in r ? { codigo: r.codigo } : {}) }, { status: r.error === 'No autorizado' ? 401 : 400 }));
      return conCorsWidget(req, NextResponse.json(r));
    }
    return conCorsWidget(req, NextResponse.json({ error: 'Acción no válida' }, { status: 400 }));
  } catch (err) {
    return conCorsWidget(req, errorInterno('public/reserva:POST', err, 'No se ha podido procesar la reserva.'));
  }
}
