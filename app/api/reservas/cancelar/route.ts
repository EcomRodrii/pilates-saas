import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { puedeGestionarCalendario } from '@/lib/permisos-reglas';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { errorInterno } from '@/lib/errores-servidor';
import { ejecutarCancelacionReserva } from '@/lib/db/supabase-data-admin';

export const dynamic = 'force-dynamic';

// Auditoría 21ª pasada (2-sep-2026), P-1: `cancelarReserva`/`bajaConRecuperacion`
// (lib/studio-context.tsx) llamaban a `cancelar_reserva_plaza` DIRECTO desde el
// navegador (`dbCancelarReservaPlaza`, cliente autenticado) en vez de pasar por
// `ejecutarCancelacionReserva` — el mismo camino que YA usa el portal
// (`cancelarReservaPublica`). Consecuencia real: ninguna de las 3 notificaciones
// del Notification Engine (`emitirReservaCancelada`, `emitirPlazaLiberada`,
// `emitirOfertaListaEspera`) se disparaba desde el panel. Peor caso, con la
// lista de espera con oferta activa: se abre una oferta con plazo, nadie se lo
// dice a la socia, y el cron se la quita al caducar sin que se haya enterado de
// que la tuvo.
//
// El estudio SIEMPRE se resuelve de la sesión de staff, nunca del body — mismo
// criterio que el resto de rutas de `app/api/reservas/`.
export async function POST(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const body = await req.json().catch(() => null) as { reservaId?: string; siSigue?: string } | null;
  if (!body?.reservaId) return NextResponse.json({ error: 'Falta reservaId' }, { status: 400 });

  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  // Solo quien gestiona el calendario. La instructora cancelaba reservas de sus
  // clases desde el panel; con Tentare Core retirado (14-sep-2026) eso es trabajo
  // de mostrador y aquí recibe 403 como cualquier otro rol sin permiso.
  if (!puedeGestionarCalendario(sesion.rol)) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
  }

  // IDEMPOTENTE: una reserva que ya está cancelada contesta «ya estaba», sin tocar nada y sin avisar otra vez a la alumna.
  // Hace falta para que el panel pueda REPETIR la petición cuando se le pierde la respuesta (red caída, 502): sin saber si la
  // primera llegó, la única forma honesta de resolverlo es preguntar de nuevo, y eso solo es seguro si repetir no tiene efectos.
  const { data: previa, error: errPrevia } = await admin.from('reservas')
    .select('estado').eq('id', body.reservaId).eq('studio_id', sesion.studioId).maybeSingle();
  // Sin leerla no se sabe si ya está cancelada ni si acaba de llegar: se pide otra vez, no se cancela a ciegas.
  if (errPrevia) return errorInterno('reservas/cancelar:previa', errPrevia, 'No se ha podido comprobar la reserva. Vuelve a intentarlo.', 503);
  if (previa?.estado === 'CANCELADA') {
    return NextResponse.json({
      ok: true, yaCancelada: true, tardia: false, bonoDevuelto: false, eraConfirmada: false,
      promovidaSocioId: null, ofertaSocioId: null, ofertaExpiraEn: null,
      recuperacionCreada: false, recuperacionCaducaEl: null, recuperacionAlCerrarSemana: false, recuperacionSoloEstaSemana: false,
    });
  }

  // Quien pulsa la vio en un estado (Tentare Manager lo manda): si entretanto alguien ha marcado «Vino» o la ha movido de
  // sitio, no se quita a ciegas. Sin `siSigue`, como siempre.
  if (typeof body.siSigue === 'string' && previa?.estado !== body.siSigue) {
    return NextResponse.json({ error: 'Alguien la ha cambiado a la vez. Ya ves cómo está ahora.' }, { status: 409 });
  }

  const r = await ejecutarCancelacionReserva(admin, {
    studioId: sesion.studioId, reservaId: body.reservaId, socioId: null,
  });
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: 400 });
  return NextResponse.json(r);
}
