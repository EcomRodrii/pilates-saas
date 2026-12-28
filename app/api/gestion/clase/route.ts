import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { puedeGestionarCalendario, puedeMoverDinero } from '@/lib/permisos-reglas';
import { clasesParaAviso, enviarAvisoCambioClase } from '@/lib/avisos-clase-servidor';
import { registrarAuditoriaServidor } from '@/lib/auditoria/registrar-servidor';
import { cambiarAforoClaseGestion, cambiarTipoClaseGestion, cancelarClaseGestion, crearClaseGestion, moverClaseGestion, opcionesClaseGestion } from '@/lib/gestion/clase-servidor';
import type { FilaCorregida } from '@/lib/db/supabase-data-admin';

// Tentare Manager (Fase 3a-1): crear una clase puntual y mover su hora o su sala.
//
//   POST { accion: 'opciones', sesionId? }                                   → tipos, salas e instructoras (sin las ausentes ese día)
//   POST { accion: 'crear', tipoClaseId, salaId, instructorId, fecha, hora } → { sesionId, inicio }
//   POST { accion: 'mover', sesionId, fecha?, hora?, salaId? }               → { …, porCorreo, enApp, avisoFallido }
//   POST { accion: 'aforo', sesionId, aforo, aceptadas? }                   → plazas de ESA clase (409 `requiereConfirmacion` si deja
//     reservas por encima o supera la sala)
//   POST { accion: 'cancelar', sesionId, confirmarCorreccion? }              → { …, reservasCanceladas, porCorreo, sinCorreo, correccion, … }
//     Con asistencias ya registradas responde 409 `requiereConfirmacion` SIN tocar nada; se repite con `confirmarCorreccion: true`.
//
// La sede sale de la sesión, nunca del body. La instructora no entra por aquí (crea la suya por
// `/api/portal/instructora/clases`). Mover avisa a las apuntadas con el MISMO envío que el panel
// (`enviarAvisoCambioClase`): si el aviso falla, el cambio sigue en pie y se dice (`avisoFallido`).
// ⚠️ SIN `export` de nada que no sea un método HTTP (ver la nota de `portal/instructora/clases`).
const ACCIONES = ['opciones', 'crear', 'mover', 'aforo', 'tipo', 'cancelar'] as const;
const texto = (v: unknown) => (typeof v === 'string' && v ? v : null);

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  const accion = ACCIONES.find((a) => a === body?.accion);
  if (!body || !accion) return NextResponse.json({ error: 'Acción no válida' }, { status: 400 });
  try {
    const sesion = await verificarSesionStaff(req);
    if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    if (!puedeGestionarCalendario(sesion.rol) || sesion.rol === 'INSTRUCTOR') {
      return NextResponse.json({ error: 'No tienes permiso para esto' }, { status: 403 });
    }
    const limited = await enforceRateLimit(req, 'gestion-clase', { max: 30, windowSeconds: 60 }, sesion.userId);
    if (limited) return limited;

    if (accion === 'opciones') {
      return NextResponse.json(await opcionesClaseGestion({ studioId: sesion.studioId, sesionId: texto(body.sesionId) }));
    }

    if (accion === 'crear') {
      const d = {
        tipoClaseId: texto(body.tipoClaseId), salaId: texto(body.salaId), instructorId: texto(body.instructorId),
        fecha: texto(body.fecha), hora: texto(body.hora),
      };
      if (!d.tipoClaseId || !d.salaId || !d.instructorId || !d.fecha || !d.hora) {
        return NextResponse.json({ error: 'Faltan datos de la clase' }, { status: 400 });
      }
      const r = await crearClaseGestion({
        studioId: sesion.studioId, tipoClaseId: d.tipoClaseId, salaId: d.salaId, instructorId: d.instructorId,
        fecha: d.fecha, hora: d.hora,
      });
      if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
      return NextResponse.json({ ok: true, sesionId: r.sesionId, inicio: r.inicio });
    }

    const sesionId = texto(body.sesionId);
    if (!sesionId) return NextResponse.json({ error: 'Falta la clase' }, { status: 400 });

    if (accion === 'aforo') {
      const a = await cambiarAforoClaseGestion({
        studioId: sesion.studioId, sesionId, aforo: body.aforo,
        aceptadas: typeof body.aceptadas === 'number' && Number.isInteger(body.aceptadas) && body.aceptadas >= 0 ? body.aceptadas : null,
      });
      if (!a.ok) {
        return NextResponse.json({
          error: a.error, ...(a.requiereConfirmacion ? { requiereConfirmacion: a.requiereConfirmacion } : {}),
        }, { status: a.status });
      }
      return NextResponse.json(a);
    }

    if (accion === 'cancelar') {
      // Anular el recibo de una penalización es mover dinero: solo si quien cancela puede (propietaria, recepción). La gerencia
      // cancela igual y corrige la asistencia, pero el recibo se deja, se desarma su reintento y se le dice a quién avisar.
      const mueveDinero = puedeMoverDinero(sesion.rol);
      const admin = getSupabaseAdmin();
      // La corrección la escribe el servidor (service-role): el trigger del libro no la ve, así que queda anotada aquí, una
      // entrada por asistencia corregida, con quién canceló la clase. Se escribe JUSTO tras corregir, antes de los correos y de
      // cualquier otro paso que pueda cortarse, así que una cancelación a medias no pierde quién la hizo. Fail-open.
      const alCorregir = async (filas: FilaCorregida[]) => {
        if (!admin) return;
        await Promise.all(filas.map(f => registrarAuditoriaServidor(admin, {
          sesion, tabla: 'reservas', filaId: f.reservaId, operacion: 'UPDATE', socioId: f.socioId,
          // `SOLO_PENALIZACION`: no era una asistencia, solo tenía una penalización con recibo que se ha resuelto.
          antes: f.estadoPrevio === 'SOLO_PENALIZACION' ? {} : { estado: f.estadoPrevio },
          despues: f.estadoPrevio === 'SOLO_PENALIZACION' ? {} : { estado: 'CANCELADA' },
          // El desenlace de la penalización queda en el libro: `COBRADA_REVISAR` / `EN_CURSO_REVISAR` es dinero que una persona decide.
          contexto: { ...(f.estadoPrevio === 'SOLO_PENALIZACION' ? { accion: 'PENALIZACION_REVISADA_POR_CANCELACION' } : { accion: 'ASISTENCIA_CORREGIDA_POR_CANCELACION' }), sesion_id: sesionId, ...(f.penalizacion ? { penalizacion: f.penalizacion } : {}) },
        })));
      };
      const c = await cancelarClaseGestion({
        studioId: sesion.studioId, sesionId, confirmarCorreccion: body.confirmarCorreccion === true,
        puedeMoverDinero: mueveDinero, alCorregir,
      });
      if (!c.ok) {
        return NextResponse.json({
          error: c.error,
          ...(c.claseCancelada ? { claseCancelada: true } : {}),
          ...(c.requiereRolConPermiso ? { requiereRolConPermiso: true } : {}),
          ...(c.requiereConfirmacion ? { requiereConfirmacion: c.requiereConfirmacion } : {}),
        }, { status: c.status });
      }
      // Lo que queda por revisar a mano (un cobro hecho, en marcha o devuelto por el banco) lleva dinero: las cifras solo se
      // detallan a quien mueve dinero; el resto recibe únicamente que hay algo por revisar y a quién avisar.
      const { penalizacionesAnuladas, penalizacionesEnCurso, penalizacionesCobradas } = c.correccion;
      const porRevisar = penalizacionesEnCurso + penalizacionesCobradas;
      return NextResponse.json({
        ok: true, sesionId: c.sesionId, reservasCanceladas: c.reservasCanceladas, porCorreo: c.porCorreo,
        sinCorreo: c.sinCorreo, correoFallido: c.correoFallido, bonosSinDevolver: c.bonosSinDevolver, rezagadas: c.rezagadas,
        asistenciasCorregidas: c.correccion.asistencias, noVinoCorregidas: c.correccion.noVino,
        asistenciasSinCorregir: c.correccion.sinCorregir, plataformaConVisita: c.plataformaConVisita,
        ...(mueveDinero ? { penalizacionesAnuladas, penalizacionesARevisar: porRevisar } : {}),
        cobrosPorRevisar: porRevisar > 0,
      });
    }

    if (accion === 'tipo') {
      const tipoClaseId = texto(body.tipoClaseId);
      if (!tipoClaseId) return NextResponse.json({ error: 'Elige el tipo de clase.' }, { status: 400 });
      const t = await cambiarTipoClaseGestion({ studioId: sesion.studioId, sesionId, tipoClaseId });
      if (!t.ok) return NextResponse.json({ error: t.error }, { status: t.status });
      return NextResponse.json(t);
    }

    // mover
    const r = await moverClaseGestion({
      studioId: sesion.studioId, sesionId, fecha: texto(body.fecha), hora: texto(body.hora), salaId: texto(body.salaId),
      duracionMin: typeof body.duracionMin === 'number' ? body.duracionMin : null, soloEsta: body.soloEsta === true,
    });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    if (r.sinCambios) return NextResponse.json({ ok: true, sinCambios: true, porCorreo: 0, enApp: 0 });

    // El cambio ya está guardado: un aviso que falla no lo deshace, pero tampoco se calla.
    // Dos canales distintos: una misma clienta puede recibir el correo Y el aviso en la app, así que NO se suman.
    let porCorreo = 0;
    let enApp = 0;
    let sinCorreo = 0;
    let avisoFallido = false;
    try {
      const admin = getSupabaseAdmin();
      const ps = admin ? await clasesParaAviso(admin, sesion, [r.sesionId]) : null;
      const clase = ps?.clases[0];
      if (!admin || !clase) {
        avisoFallido = true;
      } else {
        const a = await enviarAvisoCambioClase(admin, sesion.studioId, clase, { cambioHora: r.cambioHora, cambioSala: r.cambioSala });
        porCorreo = a.enviados;
        enApp = a.enApp;
        sinCorreo = a.sinEmail;
      }
    } catch (err) {
      avisoFallido = true;
      console.error('[gestion/clase:mover] aviso', err);
    }
    return NextResponse.json({
      ok: true, sesionId: r.sesionId, inicio: r.inicio, cambioHora: r.cambioHora, cambioSala: r.cambioSala,
      aforoAjustado: r.aforoAjustado, porCorreo, enApp, sinCorreo, avisoFallido,
    });
  } catch (err) {
    return errorInterno('gestion/clase:POST', err, 'No hemos podido guardar la clase. Vuelve a intentarlo.');
  }
}
