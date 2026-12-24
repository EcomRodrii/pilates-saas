import { NextRequest, NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import { secretoValido } from '@/lib/salud/secreto';
import { barrerTrialAvisos } from '@/lib/notificaciones/trial-avisos-cron';
import { avanzarCicloEstudiosVencidos } from '@/lib/retencion/avanzar-ciclo-estudios-vencidos';
import { errorInterno } from '@/lib/errores-servidor';
import { requireSupabaseAdmin } from '@/lib/db/supabase-admin';
import { barrerAlertasApertura } from '@/lib/opening/alertas-cron';
import { recuperarPlazasDeCuotas } from '@/lib/opening/cupo';
import { barrerEsperaDeCuotas } from '@/lib/cuotas/espera';
import { publishDetallado } from '@/lib/notifications/engine';
import { revisarAppsSinPlan } from '@/lib/app-nativa/apps-sin-plan-cron';
import { registrarSituacionDiaria } from '@/lib/retencion/situacion-diaria';
import { avisarEstudiosInactivos } from '@/lib/retencion/aviso-inactividad';
import { recuperarEstudios } from '@/lib/activacion/recuperacion-servidor';
import { enviarCorreoRecuperacion } from '@/lib/emails/recuperacion-server';
import { medirGratisEnSeco } from '@/lib/retencion/gratis-en-seco-servidor';
import { refrescarGratisCaducados } from '@/lib/billing/refresco-gratis';
import { avisarMargenGratis } from '@/lib/billing/aviso-margen-gratis';
import { avisarAntesDeLaPausa } from '@/lib/retencion/aviso-pausa';
import { barrerImpagos } from '@/lib/billing/impagos/servidor';
import Stripe from 'stripe';

export const dynamic = 'force-dynamic';
// El ciclo de estudios vencidos puede, en modo activo, borrar Storage y R2 de
// un estudio en la misma pasada: margen por encima del minuto de antes.
export const maxDuration = 120;

// Disparado por Postgres (pg_cron + pg_net, ver migración), cada hora.
// Autenticado con SUPABASE_CRON_SECRET (Vault) — mismo patrón que notif-bonos.
//
// Además de los avisos de prueba, avanza el ciclo de estudios que vencieron sin
// pagar (lib/retencion/avanzar-ciclo-estudios-vencidos.ts): mismo público y
// misma cadencia, sin crear un job de pg_cron ni un cron de Inngest nuevos.
// Y, por lo mismo, las alertas de Opening OS (lib/opening/alertas-cron.ts) y el margen de 30 días
// de la app de la App Store de quien deja de pagar Estudio/Cadena (lib/app-nativa/apps-sin-plan.ts).
// Y el informe diario de bajas en seco (lib/retencion/situacion-diaria.ts), solo con
// BAJAS_AUTOMATICAS=informe: escribe una fila por estudio y día, nada más. Y, sobre esas
// filas, el plan gratis medido en seco (lib/retencion/gratis-en-seco-servidor.ts): mide cada
// estudio gratis con la medición del gate y lo apunta en su fila, sin tocar `uso_plan_gratis`.
export async function POST(req: NextRequest) {
  const secret = process.env.SUPABASE_CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: 'SUPABASE_CRON_SECRET no configurado' }, { status: 503 });
  }
  if (!secretoValido(req.headers.get('authorization'), secret)) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  // Independiente del barrido de avisos: que uno falle no deja sin correr al otro.
  let cicloEstudiosVencidos: unknown;
  try {
    cicloEstudiosVencidos = await avanzarCicloEstudiosVencidos();
  } catch (err) {
    Sentry.captureException(err, { tags: { cron: 'notif-trial', area: 'retencion' } });
    cicloEstudiosVencidos = { error: 'Error avanzando el ciclo de estudios vencidos.' };
  }

  let alertasApertura: unknown;
  try {
    alertasApertura = await barrerAlertasApertura(requireSupabaseAdmin());
  } catch (err) {
    Sentry.captureException(err, { tags: { cron: 'notif-trial', area: 'opening' } });
    alertasApertura = { error: 'Error revisando las alertas de apertura.' };
  }

  // Plazas del «máximo de altas» de una cuota que se quedaron en un cobro abandonado.
  let plazasDeCuotas: unknown;
  try {
    plazasDeCuotas = { recuperadas: await recuperarPlazasDeCuotas(requireSupabaseAdmin()) };
  } catch (err) {
    Sentry.captureException(err, { tags: { cron: 'notif-trial', area: 'cupo-altas' } });
    plazasDeCuotas = { error: 'Error recuperando plazas de cuotas.' };
  }

  // Lista de espera de las mensualidades: caduca ofertas, ofrece las plazas libres y avisa (envío simulado de serie).
  let esperaDeCuotas: unknown;
  try {
    esperaDeCuotas = await barrerEsperaDeCuotas(requireSupabaseAdmin(), publishDetallado);
  } catch (err) {
    Sentry.captureException(err, { tags: { cron: 'notif-trial', area: 'cuota-espera' } });
    esperaDeCuotas = { error: 'Error en la lista de espera de cuotas.' };
  }

  let appsSinPlan: unknown;
  try {
    appsSinPlan = await revisarAppsSinPlan(requireSupabaseAdmin());
  } catch (err) {
    Sentry.captureException(err, { tags: { cron: 'notif-trial', area: 'apps-sin-plan' } });
    appsSinPlan = { error: 'Error revisando las apps de estudio sin plan.' };
  }

  // Recuperación de impagos del SaaS (lib/billing/impagos): avisos de los días 2/5/7 y sincronía con
  // Stripe. Stripe reintenta el cobro; esto solo avisa, escala y cierra. Mismo cron horario: ya
  // existe, y la pasada es idempotente (cada aviso se reclama antes de mandarse).
  let impagosSaas: unknown;
  try {
    const clave = process.env.STRIPE_SECRET_KEY;
    const stripe = clave && !clave.startsWith('sk_test_XXXX') ? new Stripe(clave, { apiVersion: '2026-06-24.dahlia' }) : null;
    impagosSaas = await barrerImpagos(requireSupabaseAdmin(), stripe);
  } catch (err) {
    Sentry.captureException(err, { tags: { cron: 'notif-trial', area: 'billing' } });
    impagosSaas = { error: 'Error en la recuperación de impagos.' };
  }

  // Los avisos a las propietarias, antes que el informe.
  let resumen: Awaited<ReturnType<typeof barrerTrialAvisos>> | null = null;
  let errorAvisos: unknown = null;
  try {
    resumen = await barrerTrialAvisos();
  } catch (err) {
    Sentry.captureException(err, { tags: { cron: 'notif-trial' } });
    errorAvisos = err;
  }

  // Las mediciones caducadas del plan gratis (solo con REFRESCO_USO_GRATIS), antes de avisar con ellas.
  let refrescoGratis: unknown;
  try {
    refrescoGratis = await refrescarGratisCaducados(requireSupabaseAdmin(), new Date());
  } catch (err) {
    Sentry.captureException(err, { tags: { cron: 'notif-trial', area: 'billing' } });
    refrescoGratis = { error: 'Error refrescando el uso del plan gratis.' };
  }

  // El margen del plan gratis, por correo (solo con AVISO_MARGEN_GRATIS): al empezar y cuando quedan 2 días.
  // Antes que el de inactividad: tiene fecha y comparten el cupo diario de Resend. Solo lee el plan.
  let avisoMargenGratis: unknown;
  try {
    avisoMargenGratis = await avisarMargenGratis(requireSupabaseAdmin());
  } catch (err) {
    Sentry.captureException(err, { tags: { cron: 'notif-trial', area: 'billing' } });
    avisoMargenGratis = { error: 'Error avisando del margen del plan gratis.' };
  }

  // Antes de dejar de aceptar reservas por abandono (lib/retencion/aviso-pausa.ts), a los 21 días.
  let avisoPausa: unknown;
  try {
    avisoPausa = await avisarAntesDeLaPausa(requireSupabaseAdmin());
  } catch (err) {
    Sentry.captureException(err, { tags: { cron: 'notif-trial', area: 'retencion' } });
    avisoPausa = { error: 'Error avisando antes de la pausa.' };
  }

  // «Llevas 30 días sin usar Tentare» (solo con AVISO_INACTIVIDAD=on): un aviso por estudio, como mucho 5 por
  // pasada. Solo avisa; no borra ni cambia el estado de ningún estudio.
  let avisoInactividad: unknown;
  try {
    avisoInactividad = await avisarEstudiosInactivos(requireSupabaseAdmin());
  } catch (err) {
    Sentry.captureException(err, { tags: { cron: 'notif-trial', area: 'retencion' } });
    avisoInactividad = { error: 'Error avisando a los estudios inactivos.' };
  }

  // Recuperación de estudios nuevos atascados (lib/activacion/recuperacion-servidor.ts): solo envía con el
  // interruptor de /interno ENCENDIDO y en producción; en cualquier otro entorno corre en modo seguro (no manda).
  let recuperacion: unknown;
  try {
    recuperacion = await recuperarEstudios(requireSupabaseAdmin(), {
      enviar: process.env.VERCEL_ENV === 'production' ? enviarCorreoRecuperacion : null,
    });
  } catch (err) {
    Sentry.captureException(err, { tags: { cron: 'notif-trial', area: 'activacion' } });
    recuperacion = { error: 'Error en la recuperación de estudios.' };
  }

  // El informe diario de bajas (solo con BAJAS_AUTOMATICAS=informe), el último.
  let situacionDiaria: unknown;
  try {
    situacionDiaria = await registrarSituacionDiaria(requireSupabaseAdmin());
  } catch (err) {
    Sentry.captureException(err, { tags: { cron: 'notif-trial', area: 'retencion' } });
    situacionDiaria = { error: 'Error escribiendo el informe diario de bajas.' };
  }

  // El plan gratis medido en seco, sobre las filas de ESE día (sin informe, nada).
  let gratisEnSeco: unknown;
  try {
    const dia = situacionDiaria && typeof situacionDiaria === 'object' && 'dia' in situacionDiaria ? String(situacionDiaria.dia) : null;
    gratisEnSeco = dia ? await medirGratisEnSeco(requireSupabaseAdmin(), { hoy: dia }) : { skipped: 'sin informe del día' };
  } catch (err) {
    Sentry.captureException(err, { tags: { cron: 'notif-trial', area: 'retencion' } });
    gratisEnSeco = { error: 'Error midiendo el plan gratis en seco.' };
  }

  if (errorAvisos || !resumen) {
    return errorInterno('cron/notif-trial:POST', errorAvisos, 'Error avisando de prueba gratuita a punto de acabar.');
  }
  return NextResponse.json({ ejecutadoEn: new Date().toISOString(), ...resumen, cicloEstudiosVencidos, alertasApertura, plazasDeCuotas, appsSinPlan, impagosSaas, esperaDeCuotas, refrescoGratis, avisoMargenGratis, avisoPausa, avisoInactividad, recuperacion, situacionDiaria, gratisEnSeco });
}
