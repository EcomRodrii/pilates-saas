// Motor de escalado de sustituciones (la pieza "puedes desaparecer de verdad").
//
// Se dispara con SUSTITUCION_CONTACTADA cada vez que se avisa a una candidata.
// Una instancia de escalado persigue a UNA candidata concreta y hace, de forma
// durable (step.sleep sobrevive reinicios):
//
//   1. espera        → recordatorio (email + WhatsApp/SMS a la candidata)
//   2. espera        → decide según el modo del estudio:
//        · autónomo/vacaciones: avanza a la siguiente del ranking (y emite un
//          nuevo evento → nueva instancia). Si se agota → 'agotada' + alerta dueña.
//        · asistido: alerta a la dueña ("X no responde") y se queda esperando.
//
// La CORRECCIÓN clave: en cada despertar re-lee la sustitución (escalacionVigente).
// Si alguien aceptó, la dueña confirmó/canceló, o ya avanzamos a otra → el escalado
// deja de ser vigente y se apaga solo. La aceptación atómica (confirmar_sustitucion)
// es la red de seguridad final contra el doble-booking.
import { inngest, EVENTS } from '@/lib/inngest/client';
import { modoColaSustituciones, type Manejador } from '@/lib/cola/cola';
import { COLA_SUSTITUCION, encolarYDespertar, retirado, porCola } from '@/lib/cola/producir';
import { almacenSupabase } from '@/lib/cola/supabase';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import {
  contactarCandidata,
  contactarDesde,
  recordatorioPorMensaje,
  alertarPropietaria,
  escalacionVigente,
} from '@/lib/sustituciones/contacto';
import { calcularVentanas } from '@/lib/sustituciones/ventanas';
import { refrescarCandidatosNetwork } from '@/lib/network/candidatos-sustitucion.ts';
import { tieneFeature, COLUMNAS_PLAN, planDeFila } from '@/lib/billing/entitlements';

// Modos que dejan al motor avanzar solo por el ranking.
const MODOS_AUTONOMOS = ['autonomo', 'vacaciones'];

export const escalarSustitucion = inngest.createFunction(
  {
    id: 'sustitucion-escalar',
    triggers: [{ event: EVENTS.SUSTITUCION_CONTACTADA }],
    concurrency: { limit: 5 },
    retries: 3,
  },
  async (ctx) => {
    const { event, step } = ctx;
    const { sustitucionId, studioId, instructorId } = event.data as {
      sustitucionId: string; studioId: string; instructorId: string; idx?: number;
    };
    // Protegido: sigue en la cola desde donde iba. Se mira dentro de cada paso aún sin hacer, para no repetir los hechos.
    const { recordada } = event.data as { recordada?: boolean };
    const traspasar = async (quien: string, yaRecordada: boolean) => {
      await encolarYDespertar(getSupabaseAdmin(), COLA_SUSTITUCION, [{
        clave: `${sustitucionId}:${quien}`,
        carga: { sustitucionId, studioId, instructorId: quien, ...(yaRecordada ? { recordada: true } : {}) },
      }]);
    };

    // ── Plan: vigencia + modo + ventanas (memoizado; las sleeps quedan estables) ──
    const plan = await step.run('plan', async () => {
      if (retirado(ctx, studioId)) {
        await traspasar(instructorId, false);
        return { correr: false as const, motivo: 'traspasada' as const };
      }
      const admin = getSupabaseAdmin();
      if (!admin) throw new Error('Service role no configurada');
      const v = await escalacionVigente(admin, sustitucionId, instructorId);
      if (!v.vigente) return { correr: false as const, motivo: 'no_vigente' as const };
      // Degradado por plan (igual que en crearBaja): autónomo/vacaciones son
      // del plan Estudio+; sin la feature, el escalado se comporta como asistido
      // (recuerda y alerta, pero no auto-avanza por el ranking).
      const { data: estudio } = await admin
        .from('studios').select(`modo_autonomia, ${COLUMNAS_PLAN}`).eq('id', studioId).maybeSingle();
      let modo = (estudio?.modo_autonomia as string) ?? 'asistido';
      if (MODOS_AUTONOMOS.includes(modo) &&
          !tieneFeature(planDeFila(estudio), 'sustitucionesAutonomas')) {
        modo = 'asistido';
      }
      const msHastaClase = v.sesionInicio ? new Date(v.sesionInicio).getTime() - Date.now() : -1;
      const ventanas = calcularVentanas(msHastaClase);
      return {
        correr: ventanas.correr,
        motivo: ventanas.motivo ?? null,
        recordatorioMs: ventanas.recordatorioMs,
        avanceMs: ventanas.avanceMs,
        modo,
      };
    });

    if (!plan.correr) return { fin: 'no_arranca', motivo: plan.motivo };

    // ── 1. Espera → recordatorio ────────────────────────────────────────────
    if (!recordada) await step.sleep('espera-recordatorio', plan.recordatorioMs);

    const recordatorio = recordada ? { hecho: true } : await step.run('recordatorio', async () => {
      if (retirado(ctx, studioId)) {
        await traspasar(instructorId, false);
        return { hecho: false, motivo: 'traspasada' };
      }
      const admin = getSupabaseAdmin();
      if (!admin) throw new Error('Service role no configurada');
      const v = await escalacionVigente(admin, sustitucionId, instructorId);
      if (!v.vigente) return { hecho: false, motivo: 'no_vigente' };
      // Reenvía email (tono recordatorio) + sube de canal a WhatsApp/SMS.
      const email = await contactarCandidata(admin, {
        sustitucionId, studioId, instructorId, idx: v.candidataIdx, sesion: v.sesion, esRecordatorio: true,
      });
      const msg = await recordatorioPorMensaje(admin, { studioId, instructorId, sustitucionId, sesion: v.sesion });
      return { hecho: true, emailEnviado: email.emailEnviado, mensajeEnviado: msg.enviado };
    });
    if (!recordatorio.hecho) return { fin: 'apagado_en_recordatorio' };

    // ── 2. Espera → decidir (avanzar / alertar) ─────────────────────────────
    await step.sleep('espera-avance', plan.avanceMs);

    const decision = await step.run('decidir', async () => {
      if (retirado(ctx, studioId)) {
        await traspasar(instructorId, true);
        return { accion: 'traspasada' as const };
      }
      const admin = getSupabaseAdmin();
      if (!admin) throw new Error('Service role no configurada');
      const v = await escalacionVigente(admin, sustitucionId, instructorId);
      if (!v.vigente) return { accion: 'apagado' as const };

      const autonomo = MODOS_AUTONOMOS.includes(plan.modo);
      if (!autonomo) {
        // Asistido: el humano decide. Le avisamos y seguimos en 'contactando'.
        const { data: cand } = await admin.from('instructores').select('nombre').eq('id', instructorId).maybeSingle();
        await alertarPropietaria(admin, { studioId, sesion: v.sesion, tipo: 'sin_respuesta', candidataNombre: cand?.nombre });
        return { accion: 'alertada_asistido' as const };
      }

      // Autónomo: avanza por el ranking hasta encontrar a alguien contactable.
      const avance = await contactarDesde(admin, {
        sustitucionId, studioId, sesion: v.sesion, ranking: v.ranking, desde: v.candidataIdx + 1,
      });
      if (avance.contactada) {
        return { accion: 'contactada' as const, instructorId: avance.instructorId, idx: avance.idx };
      }

      // Ranking agotado: marca 'agotada' (compare-and-set) y alerta a la dueña.
      const { data: agotada } = await admin.from('sustituciones')
        .update({ estado: 'agotada' })
        .eq('id', sustitucionId).eq('studio_id', studioId).eq('estado', 'contactando')
        .select('id').maybeSingle();
      // Los candidatos de Network se guardaron al crear la baja y pueden llevar
      // horas viejos: al quedarse sin nadie interno, se proponen los de AHORA.
      // Best-effort (nunca lanza) y dentro de este mismo step: lo único que sale
      // de aquí es un número para el email, nada que Inngest tenga que serializar.
      const nNetwork = agotada ? await refrescarCandidatosNetwork(admin, { sustitucionId, studioId }) : null;
      await alertarPropietaria(admin, { studioId, sesion: v.sesion, tipo: 'agotada', nNetwork: nNetwork ?? undefined });
      return { accion: 'agotada' as const };
    });

    // Avanzó a otra candidata → nueva instancia de escalado para ella.
    if (decision.accion === 'contactada') {
      if (retirado(ctx, studioId)) {
        await step.run('traspasar-siguiente', async () => { await traspasar(decision.instructorId!, false); return null; });
        return { fin: 'ok', decision: decision.accion };
      }
      await step.sendEvent('siguiente-candidata', {
        name: EVENTS.SUSTITUCION_CONTACTADA,
        data: { sustitucionId, studioId, instructorId: decision.instructorId, idx: decision.idx },
      });
    }

    return { fin: 'ok', decision: decision.accion };
  },
);

type Ejecutable = { fn: (c: { event: { data: unknown }; step: unknown; enCola?: boolean }) => Promise<unknown> };
type Candidata = { sustitucionId: string; studioId: string; instructorId: string; idx?: number };

export const manejadorSustituciones: Manejador = {
  concurrencia: 5, intentos: 4,
  ejecutar: (carga, paso) => (escalarSustitucion as unknown as Ejecutable).fn({
    event: { data: carga }, enCola: true,
    step: {
      ...paso,
      // La siguiente candidata no sale hacia Inngest: es otra tarea de la cola.
      sendEvent: (id: string, e: { data: Candidata }) => paso.run(id, async () => {
        await almacenSupabase(getSupabaseAdmin()).encolar(COLA_SUSTITUCION, `${e.data.sustitucionId}:${e.data.instructorId}`, e.data);
        return null;
      }),
    },
  }),
};

/** Avisa de que hay que perseguir a una candidata, por la cola o por Inngest según el estudio. Lanza si no se guarda. */
export async function emitirSustitucionContactada(data: Candidata): Promise<void> {
  if (!porCola(modoColaSustituciones(), data.studioId)) {
    await inngest.send({ name: EVENTS.SUSTITUCION_CONTACTADA, data });
    return;
  }
  await encolarYDespertar(getSupabaseAdmin(), COLA_SUSTITUCION, [{ clave: `${data.sustitucionId}:${data.instructorId}`, carga: data }]);
}
