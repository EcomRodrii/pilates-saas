// La única función de Inngest que ve la cola interna: la despierta un evento SIN
// datos y devuelve solo números. Ningún error sale de aquí con su texto: Inngest
// guarda mensaje y pila de lo que se lanza.
import * as Sentry from '@sentry/nextjs';
import { inngest } from '@/lib/inngest/client';
import { drenar, estaRetenido, EVENTO_TICK, type Manejador, type ResumenDrenado, type Trabajo } from '@/lib/cola/cola';
import { envioDeCampanasEnPausa } from '@/lib/marketing/campanas-pausadas';
import { almacenSupabase } from '@/lib/cola/supabase';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { COLA_VALORACIONES_ESTUDIO, manejadorValoraciones } from '@/lib/inngest/valoraciones';
import { manejadoresConfirmacion } from '@/lib/inngest/confirmacion-riesgo';
import { COLA_AUTOMATIZACIONES, manejadorAutomatizaciones } from '@/lib/inngest/automatizaciones';
import { COLA_IMPAGOS, manejadorImpagos } from '@/lib/inngest/dunning';
import { COLA_CAMPANAS, manejadorCampanas } from '@/lib/inngest/campanas';
import { COLA_DECISION_ANALIZAR, COLA_DECISION_EJECUTAR, COLA_DECISION_MEDIR, COLA_SUSTITUCION } from '@/lib/cola/producir';
import { manejadorDecisionAnalizar, manejadorDecisionEjecutar, manejadorDecisionMedir } from '@/lib/inngest/decision';
import { manejadorSustituciones } from '@/lib/inngest/sustituciones';

/**
 * Lo que escribe o cobra a alumnas por su cuenta solo se ejecuta de día: de noche el despertador de campañas no debe
 * retomar una tarea que quedó a medias. `COLA_FRANJA_UTC` es `desde-hasta` en horas UTC (hasta, sin incluir).
 */
function deDia(ahora = new Date()): boolean {
  const valor = process.env.COLA_FRANJA_UTC;
  const [, a, b] = /^(\d{1,2})-(\d{1,2})$/.exec(valor ?? '') ?? [];
  const vale = Number(a) < Number(b) && Number(b) <= 24;
  // Mal escrito no puede dejar sin ejecutar nada en silencio, ni abrir la madrugada.
  if (valor !== undefined && !vale) Sentry.captureMessage('COLA_FRANJA_UTC no vale; se usa 7-19', 'warning');
  const [desde, hasta] = vale ? [Number(a), Number(b)] : [7, 19];
  return ahora.getUTCHours() >= desde && ahora.getUTCHours() < hasta;
}

/** Estudio retenido, o campañas en pausa (también las que ya estaban encoladas). */
export function retenida(t: Trabajo): boolean {
  const id = String(t.carga.studioId ?? '');
  return estaRetenido(id) || (t.tipo === COLA_CAMPANAS && envioDeCampanasEnPausa(id));
}

/** Lo ejecutan el despertador de Inngest y, sin él, el cron HTTP. La base reparte: dos a la vez no cogen lo mismo. */
export async function drenarSinFiltrar(): Promise<ResumenDrenado> {
  try {
    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Service role no configurada');
    const conHorario: Record<string, Manejador> = deDia() ? { [COLA_AUTOMATIZACIONES]: manejadorAutomatizaciones, [COLA_IMPAGOS]: manejadorImpagos } : {};
    // Sustituciones primero: tienen la hora de la clase encima y los demás pueden agotar el presupuesto.
    return await drenar(almacenSupabase(admin), { [COLA_SUSTITUCION]: manejadorSustituciones, ...conHorario, ...manejadoresConfirmacion, [COLA_VALORACIONES_ESTUDIO]: manejadorValoraciones, [COLA_CAMPANAS]: manejadorCampanas,
      [COLA_DECISION_ANALIZAR]: manejadorDecisionAnalizar, [COLA_DECISION_EJECUTAR]: manejadorDecisionEjecutar, [COLA_DECISION_MEDIR]: manejadorDecisionMedir }, {
      retener: retenida,
      alFallar: (error, t, codigo) => {
        Sentry.captureException(error, { tags: { area: 'cola', tipo: t.tipo, codigo }, extra: { trabajoId: t.id } });
      },
    });
  } catch (error) {
    Sentry.captureException(error, { tags: { area: 'cola' } });
    throw new Error('cola_no_disponible');
  }
}

export const colaTick = inngest.createFunction(
  { id: 'cola-tick', triggers: [{ event: EVENTO_TICK }], retries: 3 },
  async ({ step }) => {
    const r = await step.run('drenar', drenarSinFiltrar);
    // Solo quien hizo algo encadena el siguiente: los ticks sobrantes mueren solos.
    if (r.reclamados > 0 && r.siguienteEnS !== null) {
      await step.sleep('esperar', `${Math.max(1, Math.ceil(r.siguienteEnS))}s`);
      await step.sendEvent('otro-tick', { name: EVENTO_TICK, data: {} });
    }
    return r;
  },
);
