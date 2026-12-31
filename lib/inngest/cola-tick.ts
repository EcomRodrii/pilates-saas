// La única función de Inngest que ve la cola interna: la despierta un evento SIN
// datos y devuelve solo números. Ningún error sale de aquí con su texto: Inngest
// guarda mensaje y pila de lo que se lanza.
import * as Sentry from '@sentry/nextjs';
import { inngest } from '@/lib/inngest/client';
import { drenar, EVENTO_TICK, type ResumenDrenado } from '@/lib/cola/cola';
import { almacenSupabase } from '@/lib/cola/supabase';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { COLA_VALORACIONES_ESTUDIO, manejadorValoraciones } from '@/lib/inngest/valoraciones';
import { manejadoresConfirmacion } from '@/lib/inngest/confirmacion-riesgo';
import { COLA_AUTOMATIZACIONES, manejadorAutomatizaciones } from '@/lib/inngest/automatizaciones';
import { COLA_IMPAGOS, manejadorImpagos } from '@/lib/inngest/dunning';
import { COLA_CAMPANAS, manejadorCampanas } from '@/lib/inngest/campanas';

async function drenarSinFiltrar(): Promise<ResumenDrenado> {
  try {
    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Service role no configurada');
    return await drenar(almacenSupabase(admin), { [COLA_AUTOMATIZACIONES]: manejadorAutomatizaciones, ...manejadoresConfirmacion, [COLA_VALORACIONES_ESTUDIO]: manejadorValoraciones, [COLA_IMPAGOS]: manejadorImpagos, [COLA_CAMPANAS]: manejadorCampanas }, {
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
