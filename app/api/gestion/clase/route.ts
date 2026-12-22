import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { puedeGestionarCalendario } from '@/lib/permisos-reglas';
import { clasesParaAviso, enviarAvisoCambioClase } from '@/lib/avisos-clase-servidor';
import { cancelarClaseGestion, crearClaseGestion, moverClaseGestion, opcionesClaseGestion } from '@/lib/gestion/clase-servidor';

// Tentare Manager (Fase 3a-1): crear una clase puntual y mover su hora o su sala.
//
//   POST { accion: 'opciones' }                                              → tipos, salas e instructoras
//   POST { accion: 'crear', tipoClaseId, salaId, instructorId, fecha, hora } → { sesionId, inicio }
//   POST { accion: 'mover', sesionId, fecha?, hora?, salaId? }               → { …, porCorreo, enApp, avisoFallido }
//   POST { accion: 'cancelar', sesionId }                                    → { …, reservasCanceladas, porCorreo, sinCorreo, … }
//
// La sede sale de la sesión, nunca del body. La instructora no entra por aquí (crea la suya por
// `/api/portal/instructora/clases`). Mover avisa a las apuntadas con el MISMO envío que el panel
// (`enviarAvisoCambioClase`): si el aviso falla, el cambio sigue en pie y se dice (`avisoFallido`).
// ⚠️ SIN `export` de nada que no sea un método HTTP (ver la nota de `portal/instructora/clases`).
const ACCIONES = ['opciones', 'crear', 'mover', 'cancelar'] as const;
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
      return NextResponse.json(await opcionesClaseGestion({ studioId: sesion.studioId }));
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

    if (accion === 'cancelar') {
      const c = await cancelarClaseGestion({ studioId: sesion.studioId, sesionId });
      if (!c.ok) return NextResponse.json({ error: c.error, ...(c.claseCancelada ? { claseCancelada: true } : {}) }, { status: c.status });
      return NextResponse.json({
        ok: true, sesionId: c.sesionId, reservasCanceladas: c.reservasCanceladas, porCorreo: c.porCorreo,
        sinCorreo: c.sinCorreo, correoFallido: c.correoFallido, bonosSinDevolver: c.bonosSinDevolver, rezagadas: c.rezagadas,
      });
    }

    // mover
    const r = await moverClaseGestion({
      studioId: sesion.studioId, sesionId, fecha: texto(body.fecha), hora: texto(body.hora), salaId: texto(body.salaId),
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
