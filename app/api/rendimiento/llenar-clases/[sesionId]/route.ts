import { NextRequest, NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import { verificarSesionStaff } from '@/lib/auth-server';
import { bloqueoPorPlan } from '@/lib/decision/plan-servidor';
import { dbGetAutonomiaConfig } from '@/lib/decision/db';
import { emailConfigurado } from '@/lib/decision/efecto-aprobar';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno, errorPeticion } from '@/lib/errores-servidor';
import { inngest, EVENTS } from '@/lib/inngest/client';
import { invitarAClase, listaInvitacion, TEXTO_MOTIVO, TOPE_INVITACIONES_POR_CLASE, type ResultadoInvitar } from '@/lib/crecimiento/llenar-clases';
import { clientasAfines, contextoClientas, invitacionesDeClase, leerClase, puertoInvitar } from '@/lib/crecimiento/llenar-clases-servidor';

export const dynamic = 'force-dynamic';

// Rendimiento · Llenar clases (lib/crecimiento/llenar-clases.ts).
//
//  GET  → a quién se puede invitar a esta clase y, de las que encajan pero no, por qué.
//  POST → crea las invitaciones de las elegidas (`{ socioIds }`) y se las pasa al
//         ejecutor. El clic de la propietaria ES la aprobación: nada sale sin él.
//
// Solo PROPIETARIO y con el plan que lo incluye, como el Centro de Control. El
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
    const [{ diasEntreMensajes }, afines, invitaciones] = await Promise.all([
      dbGetAutonomiaConfig(studioId), clientasAfines(studioId, clase.sesion, ahora), invitacionesDeClase(studioId, sesionId),
    ]);
    const contexto = await contextoClientas({ studioId, sesionId, socioIds: afines.map(e => e.socioId), diasEntreMensajes, ahora });
    const lista = listaInvitacion(afines, contexto, {
      plazasLibres: clase.plazasLibres ?? 0, diasEntreMensajes, yaInvitadas: new Set(invitaciones.keys()),
    });
    return NextResponse.json({
      clase: { id: sesionId, nombre: clase.nombre, inicio: clase.sesion.inicio, plazasLibres: clase.plazasLibres },
      invitadas: invitaciones.size,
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
    const { diasEntreMensajes } = await dbGetAutonomiaConfig(studioId);
    resultado = await invitarAClase(puertoInvitar({ studioId, clase, userId, diasEntreMensajes, ahora }), { socioIds, diasEntreMensajes });
  } catch (err) {
    // Si falló a mitad, las ya creadas siguen APROBADA: volver a pulsar las pasa al ejecutor sin duplicarlas.
    return errorInterno('rendimiento/llenar-clases:POST', err, 'No se han podido preparar las invitaciones. Vuelve a intentarlo.');
  }

  if (resultado.enCola.length > 0) {
    try {
      await inngest.send(resultado.enCola.map(x => ({
        name: EVENTS.DECISION_APPROVED, data: { recomendacionId: x.recomendacionId, efecto: 'ENVIAR_EMAIL' },
      })));
    } catch (e) {
      // No se deshace nada: el envío pudo dar error con los avisos ya dentro, y borrar
      // las invitaciones abriría la puerta a mandarlas dos veces. Al volver a pulsar se
      // reenvía el aviso con el mismo id (`sinCerrar`), y el ejecutor no repite el correo.
      Sentry.captureException(e instanceof Error ? e : new Error('llenar-clases: encolado'), {
        level: 'error', tags: { area: 'rendimiento' }, extra: { studioId, sesionId, invitaciones: resultado.enCola.length },
      });
      return errorPeticion('No se han podido poner en marcha. Vuelve a pulsar «Invitar»: no se duplicará ninguna.', 503);
    }
  }
  return NextResponse.json({
    enCola: resultado.enCola.map(x => x.socioId),
    noEnviadas: resultado.noEnviadas.map(n => ({ ...n, porQue: TEXTO_MOTIVO[n.motivo] })),
  }, NO_GUARDAR);
}
