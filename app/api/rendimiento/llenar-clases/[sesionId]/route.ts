import { modoColaSugerencias } from '@/lib/cola/cola';
import { COLA_DECISION_EJECUTAR, encolarYDespertar, porCola } from '@/lib/cola/producir';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { NextRequest, NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import { verificarSesionStaff } from '@/lib/auth-server';
import { bloqueoPorPlan } from '@/lib/decision/plan-servidor';
import { dbDiasEntreMensajes } from '@/lib/decision/db';
import { emailConfigurado } from '@/lib/decision/efecto-aprobar';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno, errorPeticion } from '@/lib/errores-servidor';
import { inngest } from '@/lib/inngest/client';
import { eventoInvitacion } from '@/lib/inngest/decision-ids';
import { invitarAClase, listaInvitacion, TEXTO_MOTIVO, TOPE_INVITACIONES_POR_CLASE, type ResultadoInvitar } from '@/lib/crecimiento/llenar-clases';
import { clientasAfines, contextoClientas, invitacionesDeClase, leerClase, puertoInvitar } from '@/lib/crecimiento/llenar-clases-servidor';

export const dynamic = 'force-dynamic';

// Rendimiento · Llenar clases (lib/crecimiento/llenar-clases.ts).
//
//  GET  → a quién se puede invitar a esta clase y, de las que encajan pero no, por qué.
//  POST → crea las invitaciones de las elegidas (`{ socioIds }`) y se las pasa al
//         ejecutor. El clic de la propietaria ES la aprobación: nada sale sin él.
//
// Solo PROPIETARIO y con el plan que lo incluye, como Rendimiento. El
// estudio sale SIEMPRE de la sesión: las lecturas van con service-role.
async function autorizar(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return { error: NextResponse.json({ error: 'No autorizado' }, { status: 401 }) };
  if (sesion.rol !== 'PROPIETARIO') return { error: NextResponse.json({ error: 'No autorizado' }, { status: 403 }) };
  const sinPlan = await bloqueoPorPlan(sesion.studioId);
  if (sinPlan) return { error: sinPlan };
  const limited = await enforceRateLimit(req, 'rendimiento-llenar-clases', { max: 30, windowSeconds: 60 }, sesion.studioId);
  return limited ? { error: limited } : { sesion };
}

const NO_GUARDAR = { headers: { 'Cache-Control': 'no-store' } };

export async function GET(req: NextRequest, { params }: { params: Promise<{ sesionId: string }> }) {
  const a = await autorizar(req);
  if (a.error) return a.error;
  const { studioId } = a.sesion;
  const { sesionId } = await params;
  try {
    const ahora = new Date();
    const clase = await leerClase(studioId, sesionId, ahora);
    if (!clase) return errorPeticion('No encontrada', 404);
    const [diasEntreMensajes, afines, invitaciones] = await Promise.all([
      dbDiasEntreMensajes(studioId), clientasAfines(studioId, clase.sesion, ahora), invitacionesDeClase(studioId, sesionId),
    ]);
    const contexto = await contextoClientas({ studioId, clase, socioIds: afines.map(e => e.socioId), diasEntreMensajes, ahora });
    const lista = listaInvitacion(afines, contexto, {
      plazasLibres: clase.plazasLibres ?? 0, diasEntreMensajes, yaInvitadas: invitaciones,
    });
    return NextResponse.json({
      clase: { id: sesionId, nombre: clase.nombre, inicio: clase.sesion.inicio, plazasLibres: clase.plazasLibres },
      invitadas: [...invitaciones.values()].filter(i => i.cuenta).length,
      // Creadas y aún sin cerrar: «Invitar» con estas mismas clientas repite el aviso, no las duplica.
      sinCerrar: [...invitaciones].filter(([, i]) => i.sinCerrar).map(([socioId]) => socioId),
      tope: lista.tope,
      invitables: lista.invitables,
      fueraDelTope: lista.fueraDelTope,
      noInvitables: lista.noInvitables.map(c => ({ ...c, porQue: c.noInvitable ? TEXTO_MOTIVO[c.noInvitable] : null })),
    }, NO_GUARDAR);
  } catch (err) {
    return errorInterno('rendimiento/llenar-clases:GET', err, 'No se ha podido preparar la lista de clientes.');
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ sesionId: string }> }) {
  const a = await autorizar(req);
  if (a.error) return a.error;
  const { studioId, userId } = a.sesion;
  const { sesionId } = await params;

  const cuerpo = await req.json().catch(() => null) as { socioIds?: unknown } | null;
  const socioIds = cuerpo?.socioIds;
  if (!Array.isArray(socioIds) || socioIds.length === 0 || socioIds.length > TOPE_INVITACIONES_POR_CLASE
    || !socioIds.every((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 100)) {
    return errorPeticion(`Elige entre 1 y ${TOPE_INVITACIONES_POR_CLASE} clientes`);
  }
  // Sin el correo configurado todas acabarían en error, y cada clase admite UNA invitación por clienta.
  if (!emailConfigurado(process.env.RESEND_API_KEY)) return errorPeticion('El envío de emails no está configurado', 503);

  let resultado: ResultadoInvitar;
  try {
    const ahora = new Date();
    const clase = await leerClase(studioId, sesionId, ahora);
    if (!clase) return errorPeticion('No encontrada', 404);
    const diasEntreMensajes = await dbDiasEntreMensajes(studioId);
    resultado = await invitarAClase(puertoInvitar({ studioId, clase, userId, diasEntreMensajes, ahora }), { socioIds, diasEntreMensajes });
  } catch (err) {
    return errorInterno('rendimiento/llenar-clases:POST', err, 'No se han podido preparar las invitaciones. Vuelve a intentarlo.');
  }

  if (resultado.enCola.length > 0) {
    try {
      if (porCola(modoColaSugerencias(), studioId)) {
        await encolarYDespertar(getSupabaseAdmin(), COLA_DECISION_EJECUTAR, resultado.enCola.map(x => ({
          clave: x.recomendacionId, carga: { studioId, ...eventoInvitacion(x.recomendacionId).data },
        })));
      } else {
        await inngest.send(resultado.enCola.map(x => eventoInvitacion(x.recomendacionId)));
      }
    } catch (e) {
      // No se deshace nada: el envío pudo dar error con los avisos ya dentro, y borrar
      // las invitaciones abriría la puerta a mandarlas dos veces. Al volver a pulsar se
      // reenvía el aviso con el mismo id (`sinCerrar`); si nadie pulsa, lo repite el barrido diario.
      Sentry.captureException(e instanceof Error ? e : new Error('llenar-clases: encolado'), {
        level: 'error', tags: { area: 'rendimiento' }, extra: { studioId, sesionId, invitaciones: resultado.enCola.length },
      });
      return errorPeticion('No se han podido poner en marcha. Vuelve a pulsar «Invitar»: no se duplicará ninguna.', 503);
    }
  }
  if (resultado.error) {
    return errorInterno('rendimiento/llenar-clases:POST', resultado.error, resultado.enCola.length > 0
      ? 'No se han podido preparar todas las invitaciones. Vuelve a pulsar «Invitar»: no se duplicará ninguna.'
      : 'No se han podido preparar las invitaciones. Vuelve a intentarlo.');
  }
  return NextResponse.json({
    enCola: resultado.enCola.map(x => x.socioId),
    noEnviadas: resultado.noEnviadas.map(n => ({ ...n, porQue: TEXTO_MOTIVO[n.motivo] })),
  }, NO_GUARDAR);
}
