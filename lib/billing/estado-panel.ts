import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as Sentry from '@sentry/nextjs';
// Rutas relativas: lo carga `node --test`.
import { priceIdDe } from './billing.ts';
import { accesoProducto, PLANES } from './entitlements.ts';
import { estadoTrial } from './trial.ts';
import { encendidaPara } from '../interruptor-por-estudio.ts';
import {
  ESTADO_GRATIS, ESTADO_GRATIS_CERRADO, LIMITE_RESERVAS_MES, esPlanGratis, margenDe, sedeAdmiteGratis, type EstadoGratisApi,
} from './plan-gratis.ts';
import { leerUsoGratis } from './uso-gratis-servidor.ts';
import { DIAS_PARA_AVISAR, permisoDeCierre, type EnviarAvisoCierre } from './aviso-cierre-vinculo.ts';
import {
  COLUMNAS_PARA_GRATIS, avisarUnaVezAlDia, cerrarPlanGratis, convertirAGratisSiToca, leerCadenaParaGratis, preguntarAStripe,
  type FilaParaGratis, type OpcionesConversion, type RespuestaDeStripe, type ResultadoConversion,
} from './convertir-a-gratis.ts';
import { hoyEnEstudio } from '../utils.ts';

// ─────────────────────────────────────────────────────────────────────────────
// Si un estudio tiene el panel abierto o cerrado por su plan. UN solo cálculo: de
// aquí salen la puerta del panel y la de Tentare Manager (`/api/billing/status`) y
// la del control de acceso con QR (`bloqueoPanelCerrado`). Con uno por sitio, la
// puerta del local podría abrirse desde un panel que ya está cerrado, o al revés.
//
// · Solo se cierra con el cobro forzoso encendido (BILLING_ENFORCED) y Stripe
//   listo: sin poder pagar no se encierra a nadie.
// · Cerrar pide SABERLO. Un fallo de paso (Stripe o la base sin contestar, u otra
//   petición que cambió la fila a la vez) deja abierto esta vez y avisa a Sentry;
//   la siguiente pregunta lo decide. Que Stripe no conozca al cliente NO es de
//   paso: repetirlo no lo cambia, y se cierra como a cualquiera que no paga.
// · Si la base dice que no paga y Stripe confirma que sí (un aviso suyo que no
//   llegó), manda Stripe: la puerta no se cierra a quien está pagando (decisión del
//   fundador, 25-dic-2026). Por eso se le pregunta ANTES de cerrar, sea cual sea el
//   motivo; con el primer pago sin cobrar todavía no paga (pago-pendiente.ts). Solo la puerta: el plan sigue siendo el de la base hasta
//   que el conciliador o el siguiente aviso la pongan al día, y el aviso va a Sentry.
// ─────────────────────────────────────────────────────────────────────────────

export const COLUMNAS_ESTADO_PANEL = `plan, trial_ends_at, owner_auth_user_id, ${COLUMNAS_PARA_GRATIS}`;

export type FilaEstadoPanel = FilaParaGratis & { plan: string | null; trial_ends_at: string | null; owner_auth_user_id: string | null };

/** Se quedó a medias por algo de paso: no se sabe aún si paga, o si le toca el plan gratis. */
const SIN_DECIDIR: readonly (ResultadoConversion | RespuestaDeStripe)[] = ['sin-respuesta-de-stripe', 'sin-leer-la-cadena', 'cambio-en-medio'];

export type EstadoDelPanel = {
  plan: string;
  subscriptionStatus: string | null;
  trial: ReturnType<typeof estadoTrial>;
  activo: boolean;
  configurado: boolean;
  bloqueado: boolean;
  /** Se cerraría, pero un fallo de paso no deja saberlo: abierto esta vez, y quien ya lo tenía cerrado no lo abre por esto. */
  sinDecidir: boolean;
  /** Founding Studio gratis: el uso, la fase y el margen. `null` si no lo es. */
  gratis: EstadoGratisApi | null;
  /** Las cifras del plan gratis son viejas: toca medirlas (después de contestar). */
  medir: boolean;
};

export async function estadoDelPanel(
  admin: SupabaseClient, studio: FilaEstadoPanel, ahora: Date = new Date(),
  opciones: OpcionesConversion & { enviarAvisoCierre?: EnviarAvisoCierre } = {},
): Promise<EstadoDelPanel> {
  let subscriptionStatus = studio.subscription_status ?? null;
  let plan = studio.plan ?? 'BASE';

  // Founding Studio gratis (decisión del fundador, 15-oct-2026; reglas en
  // lib/billing/plan-gratis.ts), tras el interruptor FOUNDING_GRATIS: quien NO
  // paga pasa aquí a 'gratis'. Toda la lógica (Stripe, compare-and-set, de una
  // cadena solo la sede principal) vive en convertir-a-gratis.ts, la misma que
  // usan los crons.
  const conversion = await convertirAGratisSiToca(admin, studio, opciones);
  if (conversion === 'convertido') {
    subscriptionStatus = ESTADO_GRATIS;
    plan = 'BASE';
  }
  let sinDecidir = SIN_DECIDIR.includes(conversion);

  // Lo que dice Stripe. La conversión solo le pregunta por quien podría pasar al plan gratis; antes de cerrar a
  // cualquier otro (margen acabado, impago, una sede, FOUNDING_GRATIS apagado) se le pregunta aquí, una vez.
  let segunStripe: ResultadoConversion | RespuestaDeStripe = conversion;
  const preguntar = async () => {
    if (segunStripe !== 'no-toca') return;
    try {
      segunStripe = (await preguntarAStripe(admin, studio, await leerCadenaParaGratis(admin, studio), opciones)).respuesta;
    } catch {
      segunStripe = 'sin-leer-la-cadena';
    }
    if (SIN_DECIDIR.includes(segunStripe)) sinDecidir = true;
  };

  // Un estudio gratis que está pagando Estudio y Stripe aún no lo confirma (3DS,
  // SEPA): el webhook escribe 'incomplete' encima de 'gratis'. Mientras dura, se
  // le trata como gratis (derivado, sin escribir nada): no se le cierra el panel
  // por estar pagando. En una cadena, solo la sede principal con la cadena sin
  // pagar (la que estaba en el gratis): las demás siguen cerradas, y un pago de
  // Cadena a medias no las abre. Sin poder leer la cadena, no se decide.
  let pagandoDesdeGratis = subscriptionStatus === 'incomplete'
    && encendidaPara((opciones.entorno ?? process.env).FOUNDING_GRATIS, studio.id);
  if (pagandoDesdeGratis && studio.cadena_id) {
    try {
      pagandoDesdeGratis = sedeAdmiteGratis({ cadenaId: studio.cadena_id, cadena: await leerCadenaParaGratis(admin, studio) });
    } catch {
      pagandoDesdeGratis = false;
      sinDecidir = true;
    }
  }

  // ⚠️ El vencimiento de la prueba se DERIVA aquí, en cada petición, y no se
  // confía a que el barrido de pg_cron haya pasado ya. Este cálculo es el gate
  // real (de él sale `bloqueado`, y con él el redirect a /suscripcion): si
  // dependiera del reloj del cron, un estudio con la prueba agotada seguiría
  // entrando hasta el siguiente tic. Mismo criterio que las reglas de reserva:
  // la regla de negocio vive en la derivación, el cron solo pone la BD al día.
  const trial = estadoTrial({
    trialEndsAt: studio.trial_ends_at ?? null,
    subscriptionStatus,
    subscriptionId: studio.subscription_id ?? null,
  }, ahora);

  // `&& !trial.agotada`: la columna puede seguir diciendo 'trialing' —que
  // `accesoProducto` da por bueno— durante los minutos que van desde que vence
  // la prueba hasta que el barrido la cierra.
  let activo = accesoProducto({ subscriptionStatus }) && !trial.agotada;


  const key = process.env.STRIPE_SECRET_KEY;
  const stripeListo = Boolean(key && !key.startsWith('sk_test_XXXX'));
  const configurado = stripeListo && PLANES.every((p) => priceIdDe(p));
  const enforcement = process.env.BILLING_ENFORCED === 'true';

  // El plan gratis: se cierra el panel SOLO al acabar el margen tras pasarse de
  // un límite (y con la misma red de siempre: enforcement y Stripe listos, que
  // sin poder pagar no se encierra a nadie). Sin cifras, nunca se cierra.
  let gratis: EstadoGratisApi | null = null;
  let medir = false;
  if (esPlanGratis(subscriptionStatus) || pagandoDesdeGratis) {
    const lectura = await leerUsoGratis(admin, studio.id, studio.owner_auth_user_id ?? null, ahora);
    medir = lectura.caducado;
    let estado = lectura.estado;
    // Ya cerrado en la base: cerrado, digan lo que digan las cifras.
    if (subscriptionStatus === ESTADO_GRATIS_CERRADO && estado.fase !== 'CERRADO') estado = { ...estado, fase: 'CERRADO', diasRestantes: 0 };
    // Una cuenta vinculada no se cierra (ni se escribe cerrada) sin aviso 48 h antes, ni con el vínculo sin revisar.
    let retener = false;
    let cerrarVinculada: (() => Promise<boolean>) | null = null;
    const porCerrar = estado.fase === 'CERRADO' || (estado.fase === 'MARGEN' && estado.diasRestantes <= DIAS_PARA_AVISAR);
    if (porCerrar && estado.cierraEl && subscriptionStatus !== ESTADO_GRATIS_CERRADO) {
      if (estado.fase === 'CERRADO') await preguntar();
      if (segunStripe !== 'paga-en-stripe' && !sinDecidir) {
        const puedeAvisar = enforcement && configurado;
        const permiso = await permisoDeCierre(admin, {
          studioId: studio.id, ownerId: studio.owner_auth_user_id ?? null, cierraEl: estado.cierraEl, ahora, puedeAvisar,
          enviar: opciones.enviarAvisoCierre,
        });
        retener = permiso.tipo === 'espera' || permiso.tipo === 'revision' || permiso.tipo === 'retenida';
        if (permiso.tipo === 'cumplido') cerrarVinculada = permiso.cerrar;
        if (puedeAvisar && (permiso.tipo === 'revision' || permiso.tipo === 'retenida')) {
          estado = { ...estado, fase: 'MARGEN', diasRestantes: 0, cierraEl: null, enRevision: true };
        } else if (puedeAvisar && permiso.tipo === 'espera'
          // Acabado el margen heredado, o con el cierre real más tarde que él: se enseña la fecha de verdad.
          && (estado.fase === 'CERRADO' || hoyEnEstudio(permiso.hasta) > estado.cierraEl!)) {
          const { hasta } = permiso;
          estado = {
            ...estado, fase: 'MARGEN', cierraEl: hoyEnEstudio(hasta), avisoDeCierre: true,
            diasRestantes: Math.max(1, Math.ceil((hasta.getTime() - ahora.getTime()) / 86_400_000)),
          };
        }
      }
    }
    // Acabado el margen: se escribe 'gratis_cerrado' para que TODO el servidor
    // (IA, Rendimiento, API pública…) lo vea, no solo esta pantalla. Si Stripe dice
    // que ya paga, o no contesta, no se escribe.
    if (estado.fase === 'CERRADO' && subscriptionStatus === ESTADO_GRATIS && !retener) {
      await preguntar();
      if (segunStripe !== 'paga-en-stripe' && !sinDecidir) {
        const cerrado = await (cerrarVinculada ? cerrarVinculada() : cerrarPlanGratis(admin, studio.id));
        if (cerrado) subscriptionStatus = ESTADO_GRATIS_CERRADO;
        // Vinculada que la base no ha cerrado (se apagó, cambió el ciclo o falló): tampoco se enseña cerrada.
        else if (cerrarVinculada) estado = { ...estado, fase: 'MARGEN', diasRestantes: 0, cierraEl: null, enRevision: true };
      }
    }
    // El margen de ESTE estudio (30 si se pasó antes de diciembre); sin haberse pasado, el que le tocaría hoy.
    gratis = { ...estado, limites: { reservasMes: LIMITE_RESERVAS_MES }, margenDias: margenDe(lectura.excedidoDesde ?? hoyEnEstudio(ahora)) };
    activo = estado.fase !== 'CERRADO';
  }

  // Solo se bloquea si: enforcement ON + Stripe configurado + sin suscripción (ni aquí ni en Stripe), y sabiéndolo.
  // Un pago a medias en plena prueba no quita los días que quedan (filas de antes de `anotarPagoPendiente`).
  const sinAcceso = enforcement && configurado && !activo && !(subscriptionStatus === 'incomplete' && trial.enPrueba);
  if (sinAcceso) await preguntar();
  const cerraria = sinAcceso && segunStripe !== 'paga-en-stripe';
  const bloqueado = cerraria && !sinDecidir;
  // Si se repite, un estudio que no paga sigue abierto: que se vea.
  if (cerraria && (sinDecidir || segunStripe === 'cliente-desconocido-en-stripe')) {
    avisarUnaVezAlDia(sinDecidir ? '[panel] no se cierra: no se ha podido saber si paga' : '[panel] cerrado: Stripe no conoce al cliente del estudio',
      { studioId: studio.id, estadoEnBd: studio.subscription_status, segunStripe });
  }
  // Mientras la base no se ponga al día, el resto del servidor lo sigue viendo sin plan: que se vea.
  if (sinAcceso && !cerraria && conversion === 'no-toca') {
    avisarUnaVezAlDia('[panel] abierto: Stripe confirma que paga y la base no lo sabe', { studioId: studio.id, estadoEnBd: studio.subscription_status });
  }
  return { plan, subscriptionStatus, trial, activo, configurado, bloqueado, sinDecidir: cerraria && sinDecidir, gratis, medir };
}

/** Lo más que se espera a Stripe, en total, con una persona delante de la puerta. */
const ESPERA_STRIPE_MS = 3_000;

/** ¿Está cerrado el panel de este estudio? Para las rutas de servidor. Si no se puede saber, no. */
export async function panelCerrado(admin: SupabaseClient, studioId: string): Promise<boolean> {
  // Con el cobro forzoso apagado no se cierra a nadie: ni se pregunta.
  if (process.env.BILLING_ENFORCED !== 'true') return false;
  try {
    const { data, error } = await admin.from('studios').select(COLUMNAS_ESTADO_PANEL).eq('id', studioId).single();
    if (error) throw new Error(`leer el estudio: ${error.message}`);
    // El límite va en la pregunta a Stripe y no en el cálculo entero: cortado a medias, dejaría escrita la mitad.
    return (await estadoDelPanel(admin, data as unknown as FilaEstadoPanel, new Date(), { esperaStripeMs: ESPERA_STRIPE_MS })).bloqueado;
  } catch (err) {
    Sentry.captureException(err, { tags: { area: 'billing' } });
    return false;
  }
}
