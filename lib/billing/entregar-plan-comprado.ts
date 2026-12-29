// ─────────────────────────────────────────────────────────────────────────────
// Entregar lo que se acaba de cobrar.
//
// El botón "Contratar" del enlace público mandaba a Stripe con
// `metadata.planId`… y el webhook NUNCA leía ese campo. Stripe cobraba, el
// dinero entraba en la cuenta del estudio y no se creaba ni suscripción, ni
// bono, ni recibo, ni factura: cobrar sin entregar.
//
// Este módulo hace la entrega, y vive aparte del webhook para poder probarlo
// sin firmar eventos de Stripe.
//
// Idempotencia: Stripe REINTENTA los webhooks. Todos los ids se derivan de la
// sesión de checkout, así que un reintento choca por clave primaria (23505) y
// se ignora en vez de duplicar el bono o la factura.
// ─────────────────────────────────────────────────────────────────────────────

import { sesionesDeTarifa } from '../reservas/clase-suelta.ts';
import type { SupabaseClient } from '@supabase/supabase-js';
// Relativo y con `.ts` explícita: el alias `@/` no lo resuelve el runner de
// `node --test`, y este módulo sí tiene test unitario propio. Por el mismo
// motivo NO se importa `@sentry/nextjs` aquí (el SDK no se inicializa fuera
// del runtime de Next, ver el comentario de
// `lib/billing/procesar-reembolso.test.ts`): los fallos best-effort de este
// fichero avisan con `console.error` y, los que dejan dinero sin anotar, también
// por `sentrySeguro` (el mismo Sentry de `confirmar-cobro.ts`, que no lanza fuera de Next).
import { hoyEnEstudio } from '../utils.ts';
import { escaparLike } from '../escapar-like.ts';
import { cicloInicialDe, mesesDeCiclo } from '../bono-logic.ts';
import { fechaFinDeEntregaOnline } from './prorrateo.ts';
import { derechosDeLaEntrega, textoServicio } from './inicio-servicio.ts';
import type { PlanTarifa } from '../types.ts';
import { aplicarEfectosCobro, sentrySeguro, type DependenciasEfectos, type FuenteConfirmacion } from './confirmar-cobro.ts';
import { facturaIdCheckout } from './cobro-confirmado-reglas.ts';
import { seguirCreditosAlRecibo } from './creditos-recibo-server.ts';
import { confirmarPlazaPorRef } from '../opening/cupo.ts';
import { idsDe } from './ids-compra.ts';
import { registrarCompraEnEmbudo } from '../reservar/compra-en-embudo.ts';
import { normalizarOrigen } from '../reservar/origen-llegada.ts';
import { COLUMNAS_POLITICA, esMenorParaAlta, politicaDeFila } from '../politica-datos.ts';
import { decidirAltaDeMenor } from '../menores/autorizacion-tutor.ts';

export interface CompraPlan {
  /**
   * Id de origen del cobro: base de los ids, garantiza idempotencia.
   *
   * Casi siempre el id de una sesión de Checkout (`cs_…`, Modo A). Desde la
   * Fase 3 del checkout embebido (Modo B, sin Checkout Session) también puede
   * ser el id de un PaymentIntent directo (`pi_…`) — ver `idsDe()` abajo. El
   * nombre del campo se deja tal cual a propósito (no `idOrigen`): cambiar la
   * firma pública tocaría los dos callers (webhook y conciliador) sin ganar
   * nada, el comentario ya deja claro que ya no es SOLO una sesión.
   */
  sessionId: string;
  studioId: string;
  planId: string;
  /**
   * Qué condiciones aceptó al pagar. Las sella el checkout en servidor y viajan
   * por la metadata del pago; `null` en cobros que no pasan por ahí (renovación
   * automática, mostrador) y en compras anteriores a esto.
   */
  terminosHash?: string | null;
  terminosAceptadosEn?: string | null;
  /** Socia ya existente, o null si compró antes de registrarse. */
  socioId: string | null;
  /** Email verificado por Stripe. Solo se usa en modo CREAR_FICHA. */
  email: string | null;
  /** Nombre que puso en Stripe, si lo puso. */
  nombre: string | null;
  /**
   * Teléfono del paso de datos del widget (metadata.socioTelefono, ya saneado
   * en checkout-embebido). Opcional a propósito: el Modo A (Checkout Session)
   * y el conciliador no lo tienen. Solo se escribe al crear ficha NUEVA —
   * una ficha existente no se pisa con el dato de una compra posterior,
   * mismo criterio que `origenLead`.
   */
  telefono?: string | null;
  /**
   * Lo que Stripe cobró DE VERDAD, en céntimos (`session.amount_total`).
   *
   * El recibo se registraba con `plan.precio`, releído en el momento del
   * webhook: si el estudio cambia el precio mientras la sesión de checkout está
   * abierta, la socia paga 20 € y queda registrado un recibo COBRADO de 65 €
   * —y sobre ese importe se calculan la factura y los ingresos—. El camino de
   * recibo sí valida el importe contra la BD; este no validaba nada.
   *
   * `null` = no se sabe (no debería ocurrir en un pago completado); ahí se cae a
   * `plan.precio`, que es el comportamiento anterior.
   */
  importeCobradoCentimos: number | null;
  /**
   * Con qué método se pagó DE VERDAD (`payment_method_details.type` del cargo).
   *
   * Ausente = TARJETA, que es lo que esto escribía siempre a pelo. Desde que
   * Bizum entra también por la compra de plan (#1864 «pagar y reservar sin
   * login», #1865 «Comprar» en la app de la alumna), el desglose por método del
   * arqueo daba TARJETA a cobros que no lo eran. El conciliador no lo sabe —
   * reconstruye desde Stripe sin el cargo— y por eso sigue cayendo al defecto.
   */
  metodoCobro?: 'TARJETA' | 'BIZUM';
  /**
   * `session.payment_intent`: el cargo real en Stripe.
   *
   * Sin esto, un recibo nacido de una compra web no tenía ninguna forma de
   * volver a su cobro, y devolverlo desde el panel era imposible: había que
   * buscarlo a mano en Stripe. La metadata del PI tampoco servía de atajo —
   * el recibo se CREA aquí, después de pagar, así que su id no existía cuando
   * se creó el PaymentIntent y no puede estar en su metadata.
   *
   * Null = no se sabe (una sesión sin cargo asociado). No es motivo para no
   * entregar: el dinero ya está cobrado.
   */
  paymentIntentId: string | null;
  /**
   * P1 auditoría Momence: lead-id crudo del widget público (`?ref=`), leído
   * de `metadata.origenLead`. Solo se escribe al crear una ficha NUEVA — si
   * ya existía alguien con ese email, no se pisa su origen con el de una
   * compra posterior.
   */
  origenLead: string | null;
  /**
   * I-8: ¿es compra de invitada (sin login)?
   *
   * Si es verdad, SIEMPRE crear ficha nueva incluso si el email ya existe en BD.
   * Motivo: una invitada que paga con email ajeno (p.ej. copia-pega de typo)
   * no debe consumir el bono de la titular. Crear ficha nueva garantiza que
   * cada compra de invitada es autónoma — sin riesgo de suplantar bonos ajenos.
   */
  esInvitada: boolean;
  /**
   * "Información adicional" del formulario de pago sin login (diseño "Tentare
   * Portal Reservas"): género, cómo nos ha conocido y código postal van a
   * `campos_extra` (JSONB ya existente en `socios`, sin migración); cumpleaños
   * va directo a `fecha_nacimiento` (columna ya existente). Mismo criterio que
   * `telefono`/`origenLead`: solo se escribe al crear ficha NUEVA — una ficha
   * ya existente no se pisa con datos de una compra posterior.
   */
  datosAdicionales?: {
    genero?: string | null;
    comoConociste?: string | null;
    codigoPostal?: string | null;
    /** ISO `yyyy-mm-dd`. */
    fechaNacimiento?: string | null;
  } | null;
  /**
   * P-6 (auditoría 21ª pasada): quién confirma esta entrega — igual que
   * `FuenteConfirmacion` en `confirmar-cobro.ts`, para `recibos.conciliado_por`.
   * La compra web nacía fuera del ciclo que F-12/F-13 unificó para el resto
   * de caminos de cobro (nunca sellaba factura ni marcaba `conciliado_en`).
   */
  fuente: FuenteConfirmacion;
  /**
   * P-1 (auditoría 26ª pasada): cuánto de `importeCobradoCentimos` era la
   * matrícula — decidido ANTES de cobrar (`primeraVezConPlan`, en el
   * endpoint de checkout), nunca recalculado aquí. `null`/`0` = no aplicaba
   * (no era su primer plan, o el plan no tiene matrícula).
   *
   * Recibo APARTE del de la cuota, nunca sumada a `plan.precio`: el cron de
   * renovaciones emite el recibo del ciclo siguiente con ese precio tal
   * cual — metida dentro se cobraría cada ciclo. Mismo criterio ya resuelto
   * en el alta/asignación de plan por mostrador (lib/studio-context.tsx).
   */
  matriculaCobradaCentimos?: number | null;
  /**
   * Cobro proporcional online: hasta cuándo vale el ciclo que se prometió al abrir
   * el cobro (`metadata.cicloFin`, YYYY-MM-DD) y su porqué en palabras. El servidor
   * los fijó al ABRIR el cobro; aquí nunca se recalculan con la fecha de hoy
   * (ver `fechaFinDeEntregaOnline`). Ausentes = compra de siempre.
   */
  cicloFinISO?: string | null;
  cuotaTexto?: string | null;
  /** Venta anticipada (`metadata.inicioServicio`): primer día de servicio vendido. Ausente = compra de siempre. */
  inicioServicioISO?: string | null;
  /**
   * La sesión del widget público desde el que se pagó (`metadata.widgetSesion`)
   * y la clase, si la había. Con ella se anota la compra en el embudo del
   * widget (lib/reservar/compra-en-embudo.ts). Ausente = no vino del widget.
   */
  widgetSesion?: string | null;
  sesionClaseId?: string | null;
}

export type ResultadoEntrega =
  | {
      ok: true; socioId: string; suscripcionId: string; reciboId: string; fichaCreada: boolean;
      /**
       * 32ª pasada de auditoría: el recibo de la matrícula (si se cobró en
       * este mismo cargo) es una fila de `recibos` DISTINTA del plan — sin
       * exponer su id aquí, el webhook solo podía sellar en la metadata del
       * PaymentIntent el recibo del plan, y un reembolso posterior no tenía
       * forma de saber que ahí dentro había una segunda venta que también
       * había que devolver. `null`/`undefined` = no hubo matrícula en este
       * cobro (comportamiento idéntico al de antes de este campo).
       */
      reciboMatriculaId?: string | null;
      /**
       * «Clase de prueba» entregada a quien YA tenía otra (dos intentos de pago
       * abiertos a la vez, o uno pagado tarde). Se entrega igual —el dinero ya
       * está cobrado— y quien llama lo avisa: decide el estudio si reembolsa.
       */
      pruebaRepetida?: boolean;
    }
  | { ok: false; motivo: 'plan-no-encontrado' | 'sin-socia' | 'error'; detalle?: string }
  /** Cobrado, pero la política del estudio no admite ese alta: recibo sin ficha «para revisar», sin reintentos. */
  | { ok: false; motivo: 'menor-sin-autorizacion'; reciboId: string; detalle?: string }
  /**
   * Cobrada, pero la clienta ya tenía otra cuota mensual (p. ej. invitada cuyo email era de una ficha con
   * cuota): la base no da dos. El dinero queda registrado como recibo COBRADO «para revisar» (reembolso o
   * aplicarlo) y no se reintenta: reintentar no lo arregla.
   */
  | { ok: false; motivo: 'cuota-duplicada'; socioId: string; reciboId: string; detalle?: string };

/** 23505 = unique_violation: ya existía (reintento de Stripe). No es un fallo. */
const YA_EXISTIA = '23505';

// Exportada para que el conciliador (lib/inngest/conciliar-cobros.ts) sepa qué
// recibo BUSCAR sin volver a inventarse la regla: si el id se calculara en dos
// sitios, el día que cambie aquí el conciliador dejaría de ver lo ya entregado
// y lo entregaría otra vez.
//
// Acepta `cs_` (Checkout Session, Modo A — el conciliador SOLO genera este
// prefijo, lista sesiones de Stripe) y `pi_` (PaymentIntent, checkout
// embebido Modo B — Fase 3). El sufijo se recorta DESPUÉS de quitar el
// prefijo `cs_`/`pi_`, así que dos ids reales de Stripe con el mismo resto
// aleatorio (24 caracteres tras el prefijo, espacio de colisión astronómico
// — riesgo #2 de docs/checkout-embebido-diseno.md §9, verificado en vivo con
// execute_sql+ROLLBACK usando ids sintéticos de cada prefijo: producen
// `rec-web-…` distintos sin chocar por PK) chocarían igual que ya podían
// chocar dos sesiones `cs_` entre sí — no es un riesgo nuevo que introduzca
// `pi_`, es el mismo que ya asumía el diseño original.
// Vive en ./ids-compra.ts (lo necesita también el cupo de Opening OS, que esta
// función ya importa: importarlo desde aquí sería circular).
export { idsDe };

export type DependenciasEntrega = Partial<DependenciasEfectos> & {
  /** El aviso al estudio de un cobro sin entregar. Por defecto, `emitirPagoSinEntregar`. */
  avisarSinEntregar?: (admin: SupabaseClient, p: { studioId: string; pago: string; importe: number | null; concepto: string; reciboId?: string | null }) => Promise<void>;
};

/**
 * Crea (si hace falta) la ficha, la suscripción y el recibo ya cobrado de una
 * compra hecha desde el enlace público.
 *
 * `modo` decide qué pasa cuando no hay socia: EXIGIR_REGISTRO no debería llegar
 * aquí (el checkout lo frena antes de cobrar), pero si llega —porque el estudio
 * cambió el ajuste con un pago a medias— se crea la ficha igualmente: el dinero
 * YA está cobrado y dejarlo sin entregar sería peor.
 */
export async function entregarPlanComprado(
  admin: SupabaseClient,
  compra: CompraPlan,
  /** Solo para tests: sustituir efectos que salen a la red (aviso, email). */
  deps: DependenciasEntrega = {},
): Promise<ResultadoEntrega> {
  // Una excepción es el mismo fallo que un `error`: el webhook reintenta (500) y el conciliador puede avisar.
  const r = await entregar(admin, compra, deps).catch((e): ResultadoEntrega =>
    ({ ok: false, motivo: 'error', detalle: e instanceof Error ? e.message : String(e) }));
  // Cobrado y sin entregar de forma DEFINITIVA: el estudio se entera. Un fallo de escritura (`error`) se reintenta
  // (500 a Stripe) y, si el conciliador tampoco puede, avisa él.
  if (!r.ok && r.motivo !== 'error') await avisarCobroSinEntregar(admin, compra, r, deps);
  return r;
}

// El conciliador repite la entrega cada hora (ventana de 12 h): un fallo pasajero se arregla solo, y avisar antes
// pediría al estudio devolver un dinero que se va a entregar.
const HORAS_ANTES_DE_AVISAR_UN_FALLO = 6;
export const falloDeEntregaPersistente = (cobradoEnS: number | null | undefined, ahoraMs: number = Date.now()) =>
  !!cobradoEnS && ahoraMs / 1000 - cobradoEnS >= HORAS_ANTES_DE_AVISAR_UN_FALLO * 3600;

/** Aviso interno de un cobro confirmado sin entrega. Nunca lanza: la entrega ya ha contestado lo que hay. */
export async function avisarCobroSinEntregar(
  admin: SupabaseClient, compra: Pick<CompraPlan, 'studioId' | 'planId' | 'sessionId' | 'importeCobradoCentimos'>,
  r: Extract<ResultadoEntrega, { ok: false }>, deps: DependenciasEntrega = {},
): Promise<void> {
  try {
    const avisar = deps.avisarSinEntregar ?? (await import('../notifications/emit.ts')).emitirPagoSinEntregar;
    const { data: plan } = await admin.from('planes_tarifa').select('nombre').eq('id', compra.planId).eq('studio_id', compra.studioId).maybeSingle();
    await avisar(admin, {
      studioId: compra.studioId, pago: compra.sessionId,
      importe: compra.importeCobradoCentimos != null ? compra.importeCobradoCentimos / 100 : null,
      concepto: `${(plan?.nombre as string | undefined) ?? 'una compra online'}${r.motivo === 'menor-sin-autorizacion' ? ' (revisa el alta antes de entregarlo)' : ''}`,
      reciboId: 'reciboId' in r ? r.reciboId : null,
    });
  } catch (e) {
    console.error('[entregarPlanComprado] sin aviso de cobro no entregado:', e instanceof Error ? e.message : e);
  }
}

/**
 * Un cargo retenido «para revisar» también tiene que apuntar a su recibo, o una devolución o disputa hecha en Stripe
 * no lo encuentra. Para el conciliador, que no vuelve a pasar por un cobro con recibo. Nunca lanza.
 */
export async function sellarCargoRetenido(
  stripe: { paymentIntents: { update: (id: string, p: { metadata: Record<string, string> }, o: { stripeAccount: string }) => Promise<unknown> } },
  cuenta: string,
  c: { paymentIntentId: string | null | undefined; metadata?: Record<string, string> | null; studioId: string; reciboId: string },
): Promise<boolean> {
  if (!c.paymentIntentId) return false;
  try {
    // Modo B conserva su metadata; el de una sesión de Checkout nace sin ella.
    const metadata: Record<string, string> = c.metadata?.studioId ? { ...c.metadata, reciboId: c.reciboId } : { reciboId: c.reciboId, origen: 'plan_web', studioId: c.studioId };
    await stripe.paymentIntents.update(c.paymentIntentId, { metadata }, { stripeAccount: cuenta });
    return true;
  } catch (e) {
    console.error('[entregarPlanComprado] cargo retenido sin reciboId en Stripe', c.reciboId, e instanceof Error ? e.message : e);
    return false;
  }
}

/**
 * Cobrado y sin alta: queda un recibo sin ficha «para revisar», como el de la cuota duplicada. Lo conserva a la vista
 * en Cobros, impide que el conciliador lo entregue después y deja que una devolución lo encuentre. Nunca reembolsa.
 */
async function retenerParaRevisar(
  admin: SupabaseClient, compra: CompraPlan, plan: { nombre: unknown; precio: unknown }, reciboId: string, hoy: string,
): Promise<ResultadoEntrega> {
  const { error: errSoltar } = await admin.rpc('tarifa_altas_soltar_entrega_rechazada', { p_ref: compra.sessionId, p_suscripcion_id: idsDe(compra.sessionId).suscripcionId });
  if (errSoltar) console.error('[entregarPlanComprado] soltar plaza', errSoltar.message);
  const { error } = await admin.from('recibos').insert({
    id: reciboId, studio_id: compra.studioId, socio_id: null, suscripcion_id: null,
    concepto: `Alta web — ${plan.nombre} · REVISAR: alta sin autorizar (reembolsar en Stripe, o dar el alta y asignar el plan)`,
    // TODO lo cobrado, matrícula incluida.
    importe: compra.importeCobradoCentimos != null ? compra.importeCobradoCentimos / 100 : Number(plan.precio), estado: 'COBRADO', fecha_vencimiento: hoy, fecha_cobro: hoy, fecha_devolucion: null,
    intentos_reintento: 0, metodo_cobro: compra.metodoCobro ?? 'TARJETA',
    terminos_hash: compra.terminosHash ?? null, terminos_aceptados_en: compra.terminosAceptadosEn ?? null,
    stripe_payment_intent_id: compra.paymentIntentId,
  });
  // Sin registro no se da por resuelto: se reintenta.
  if (error && error.code !== YA_EXISTIA) return { ok: false, motivo: 'error', detalle: error.message };
  return { ok: false, motivo: 'menor-sin-autorizacion', reciboId };
}

async function entregar(
  admin: SupabaseClient,
  compra: CompraPlan,
  deps: Partial<DependenciasEfectos>,
): Promise<ResultadoEntrega> {
  const { data: plan, error: errPlan } = await admin
    .from('planes_tarifa')
    .select('*')
    .eq('id', compra.planId)
    .eq('studio_id', compra.studioId)
    .maybeSingle();
  if (errPlan) return { ok: false, motivo: 'error', detalle: errPlan.message };
  if (!plan) return { ok: false, motivo: 'plan-no-encontrado' };
  plan.sesiones = sesionesDeTarifa(plan.tipo as string, plan.sesiones as number | null);

  const ids = idsDe(compra.sessionId);
  const ahora = new Date().toISOString();
  // P-1: lo cobrado por el PLAN, sin la matrícula (que se registra aparte,
  // más abajo). `matriculaCentimos` ya viene acotado a lo que de verdad se
  // sumó al cargo — restarlo aquí nunca deja el recibo del plan en negativo.
  const matriculaCentimos = compra.matriculaCobradaCentimos ?? 0;
  const importeReal = compra.importeCobradoCentimos != null
    ? (compra.importeCobradoCentimos - matriculaCentimos) / 100
    : Number(plan.precio);
  // El día del ESTUDIO, no el de UTC: un pago de la 01:33 de la madrugada en
  // España son las 23:33 UTC del día anterior, y el recibo salía fechado un día
  // antes de cuando lo vivió la clienta. Ver `hoyEnEstudio`.
  const hoy = hoyEnEstudio(new Date(ahora));

  // ── 1. La socia ────────────────────────────────────────────────────────────
  let socioId = compra.socioId;
  let fichaCreada = false;

  if (!socioId) {
    // Sin email no hay a quién entregarle nada, y crear una ficha anónima sería
    // peor que no crearla: quedaría un bono que nadie puede reclamar.
    if (!compra.email) return { ok: false, motivo: 'sin-socia' };

    // I-8: si es invitada, se INTENTA crear ficha nueva — no reutilizar aunque
    // el email ya exista. Motivo: quien paga sin login (invitada) puede meter
    // un email por error / copia-pega, y si reutilizamos sin más, su bono va a
    // la ficha de otra persona.
    //
    // «Se intenta», no «siempre»: el índice único `uq_socios_studio_email`
    // manda por encima de esta preferencia. Cuando el email ya existe, la
    // alternativa a reutilizar esa ficha NO es "crear otra" —Postgres no deja—,
    // es no entregar nada sobre un cobro ya hecho. Entre las dos, se entrega:
    // ver la rama del 23505 más abajo, y el comentario de
    // `app/api/stripe/webhook/route.ts` sobre por qué eso no compromete nada
    // (`identidadDemostradaEnCompra` sigue impidiendo tocar credenciales de
    // pago ajenas, que era el daño grave).
    const debeCrearFichaNueva = compra.esInvitada;

    if (!debeCrearFichaNueva) {
      // ¿Ya existe alguien con ese email en el estudio? (compró dos veces
      // autenticada, o se registró entre medias). Se reutiliza en vez de duplicar.
      // `escaparLike` también aquí, no solo en la rama nueva de abajo: es el
      // mismo `ilike` sobre el mismo email y llevaba desde siempre sin escapar.
      const { data: existente } = await admin
        .from('socios')
        .select('id')
        .eq('studio_id', compra.studioId)
        .ilike('email', escaparLike(compra.email))
        .maybeSingle();

      if (existente) {
        socioId = existente.id as string;
      }
    }

    // Menores: el cobro puede ser anterior al ajuste del estudio (o llegar por el conciliador). No se crea una ficha
    // que su política VIGENTE no admite; el dinero ni se descarta ni se devuelve solo: queda para revisión a mano.
    const nacimiento = compra.datosAdicionales?.fechaNacimiento ?? null;
    if (!socioId && esMenorParaAlta(nacimiento, hoy)) {
      // Ya retenido en una pasada anterior: no se entrega solo aunque después cambie el ajuste o aparezca la ficha.
      const { data: previo, error: errPrevio } = await admin
        .from('recibos').select('id, socio_id').eq('id', ids.reciboId).eq('studio_id', compra.studioId).maybeSingle();
      if (errPrevio) return { ok: false, motivo: 'error', detalle: errPrevio.message };
      if (previo && !previo.socio_id) return { ok: false, motivo: 'menor-sin-autorizacion', reciboId: ids.reciboId };

      const { data: fila, error: errPolitica } = await admin
        .from('studios').select(COLUMNAS_POLITICA).eq('id', compra.studioId).maybeSingle();
      // Sin poder leerla no se decide: se reintenta.
      if (errPolitica) return { ok: false, motivo: 'error', detalle: errPolitica.message };
      const politica = politicaDeFila(fila as Record<string, unknown> | null);
      if (politica.bloquearMenores || !decidirAltaDeMenor(politica, nacimiento, null, hoy).ok) {
        // Con ficha ya existente no hay alta que frenar: es suya, se entrega ahí. Por el id de esta compra (una
        // entrega a medias anterior) o por su correo.
        const { data: deEstaCompra, error: errId } = await admin
          .from('socios').select('id').eq('id', ids.socioId).eq('studio_id', compra.studioId).maybeSingle();
        if (errId) return { ok: false, motivo: 'error', detalle: errId.message };
        const { data: porCorreo, error: errFicha } = deEstaCompra ? { data: null, error: null } : await admin
          .from('socios').select('id')
          .eq('studio_id', compra.studioId)
          .ilike('email', escaparLike(compra.email))
          .is('borrado_en', null)
          .limit(1)
          .maybeSingle();
        if (errFicha) return { ok: false, motivo: 'error', detalle: errFicha.message };
        const suya = deEstaCompra ?? porCorreo;
        if (suya) socioId = suya.id as string;
        else return retenerParaRevisar(admin, compra, plan, ids.reciboId, hoy);
      }
    }

    if (!socioId) {
      // No existe, o es invitada (debe crear nueva): INSERT nueva ficha
      const partes = (compra.nombre ?? '').trim().split(/\s+/);
      const datos = compra.datosAdicionales;
      const camposExtra: Record<string, string> = {};
      if (datos?.genero) camposExtra.genero = datos.genero;
      if (datos?.comoConociste) camposExtra.comoConociste = datos.comoConociste;
      if (datos?.codigoPostal) camposExtra.codigoPostal = datos.codigoPostal;
      const { error } = await admin.from('socios').insert({
        id: ids.socioId,
        studio_id: compra.studioId,
        nombre: partes[0] || 'Cliente',
        apellidos: partes.slice(1).join(' ') || '',
        email: compra.email,
        telefono: compra.telefono ?? null,
        activo: true,
        fecha_alta: ahora,
        campos_extra: camposExtra,
        fecha_nacimiento: datos?.fechaNacimiento ?? null,
        origen_lead: normalizarOrigen(compra.origenLead),
        // Sin contrato aceptado a propósito: no lo ha firmado. El portal se lo
        // pedirá la primera vez que entre (reservar/[slug] mira !aceptacionContrato).
      });
      if (error && error.code !== YA_EXISTIA) {
        return { ok: false, motivo: 'error', detalle: error.message };
      }
      if (error) {
        // 23505 aquí NO es siempre "el reintento de Stripe". Hay DOS índices
        // únicos sobre `socios` y este código daba por hecho que solo había uno:
        //
        //   socios_pkey             (id)                      → reintento real
        //   uq_socios_studio_email  (studio_id, lower(email))  → email ya usado
        //
        // Desde I-8 (`debeCrearFichaNueva = compra.esInvitada`) el segundo es el
        // caso NORMAL, no el raro: la compra pública sin login manda email y no
        // manda `socioId`, así que toda socia ya dada de alta que compre sin
        // loguearse —y toda invitada que compre por segunda vez— choca aquí.
        // Al tratarlo como reintento, `socioId` quedaba apuntando a una ficha
        // que no existe y el insert de `suscripciones` moría después con 23503
        // (FK): cobrado, y ni bono, ni recibo, ni la plaza que acababa de pagar.
        // Sin rescate posible, además: el 200 ya se envió y el conciliador
        // reintenta cada hora contra el mismo choque.
        const { data: porId } = await admin
          .from('socios').select('id').eq('id', ids.socioId).maybeSingle();

        if (porId) {
          socioId = ids.socioId; // reintento idempotente: la ficha ya es nuestra
        } else {
          // `borrado_en is null` para casar con el índice parcial: la fila que
          // provocó el choque es por fuerza una no borrada.
          // `escaparLike` y `limit(1)`, no `ilike` crudo + `maybeSingle()`:
          // `_` es un comodín de LIKE y a la vez un carácter corriente en un
          // email, así que `maria_lopez@…` casaría también con `maria.lopez@…`.
          // Con dos filas casadas, `maybeSingle()` devuelve error y aquí se
          // volvería a caer en "cobrado y sin entregar", que es justo lo que
          // esta rama existe para impedir. Y `checkout/route.ts` no valida el
          // `socioEmail` que recibe, así que el comodín puede venir de fuera.
          const { data: porEmail } = await admin
            .from('socios')
            .select('id')
            .eq('studio_id', compra.studioId)
            .ilike('email', escaparLike(compra.email))
            .is('borrado_en', null)
            .limit(1);
          const idExistente = porEmail?.[0]?.id as string | undefined;
          if (!idExistente) return { ok: false, motivo: 'error', detalle: error.message };
          // Entregar a la ficha que YA tiene ese email no suplanta a nadie: le da
          // su bono a quien es dueña de ese correo. Lo que I-8 vino a impedir era
          // otra cosa —guardar el método de pago sobre ficha ajena— y eso lo
          // cierra `identidadDemostradaEnCompra` en el webhook, no esta rama.
          socioId = idExistente;
        }
      } else {
        socioId = ids.socioId;
        fichaCreada = true;
      }
    }
  }

  // ── 2. La suscripción (el bono en sí) ──────────────────────────────────────
  // P-9 (auditoría 21ª pasada, residual): este cálculo duplicaba a mano lo que
  // ya hacía `calcularFechaFinBono` (con el mismo bug de UTC-en-vez-de-Madrid
  // que esa función ya corrige) en vez de reutilizarla.
  //
  // Y desde el 2026-09-06 no es `calcularFechaFinBono` sino `cicloInicialDe`:
  // un MENSUAL comprado desde la web nacía con `fecha_fin` a NULL —porque su
  // `validezDias` es null por definición— y eso aguas abajo es «no caduca
  // nunca». Había una suscripción así en producción, comprada por web.
  //
  // `periodicidadMeses` viaja también: una cuota trimestral comprada por web
  // nacería con un mes de vigencia —y se le volvería a cobrar a los 30 días—
  // si aquí se leyera solo el tipo. El cron de renovación ya lee su columna.
  // Venta anticipada: el ciclo cuenta desde el primer día de servicio, no desde el del pago.
  const { base, derechosDesde } = derechosDeLaEntrega(compra.inicioServicioISO, plan.inicio_servicio, hoy);
  const { fechaFin: fechaFinDeSiempre } = cicloInicialDe(
    {
      tipo: plan.tipo as PlanTarifa['tipo'],
      sesiones: plan.sesiones as number | null,
      validezDias: plan.validez_dias as number | null,
      periodicidadMeses: plan.periodicidad_meses as number | null,
    },
    base,
  );
  // Cobro proporcional online: el ciclo prometido al abrir el cobro, solo en una
  // cuota mensual de un mes (cualquier otra cosa con esa metadata se ignora).
  let fechaFin = fechaFinDeSiempre;
  const esCuotaDeUnMes = plan.tipo === 'MENSUAL' && mesesDeCiclo({ periodicidadMeses: plan.periodicidad_meses as number | null }) === 1;
  if (compra.cicloFinISO && esCuotaDeUnMes) {
    const r = fechaFinDeEntregaOnline({ cicloFinISO: compra.cicloFinISO, hoyISO: base, porDefecto: fechaFinDeSiempre,
      cuotaCentimos: Math.round(Number(plan.precio) * 100), importeCuotaCentimos: compra.importeCobradoCentimos != null ? Math.round(importeReal * 100) : null });
    fechaFin = r.fechaFin;
    if (r.origen !== 'metadata') {
      // El pago llegó con el ciclo ya vencido (cobro abierto antes de medianoche) o con una fecha que no vale.
      sentrySeguro.captureMessage('[entregarPlanComprado] ciclo prometido no aplicable', {
        level: r.origen === 'tarde' ? 'error' : 'warning', tags: { area: 'cobros', tipo: 'prorrateo-online' },
        extra: { studioId: compra.studioId, sessionId: compra.sessionId, origen: r.origen, cicloFin: compra.cicloFinISO },
      });
    }
  }

  // Cupo exacto (Opening OS): si este cobro reservó plaza en una etapa, pasa a
  // VENDIDA ligada a esta suscripción ANTES de insertarla, para que el trigger
  // de suscripciones no tome otra. Idempotente ante reintentos del webhook y
  // nunca bloquea la entrega: el dinero ya entró.
  await confirmarPlazaPorRef(admin, compra.sessionId, ids.suscripcionId);

  const { error: errSus } = await admin.from('suscripciones').insert({
    id: ids.suscripcionId,
    studio_id: compra.studioId,
    socio_id: socioId,
    plan_id: plan.id,
    estado: 'ACTIVA',
    fecha_inicio: base,
    ...(derechosDesde ? { derechos_desde: derechosDesde } : {}),
    fecha_fin: fechaFin,
    sesiones_restantes: plan.sesiones ?? null,
    stripe_subscription_id: null,
  });
  if (errSus && errSus.code !== YA_EXISTIA && /CUOTA_YA_ACTIVA|CUOTA_SIN_EMPEZAR/.test(errSus.message)) {
    // Una sola cuota mensual (migr. 20261220203152): lo cobrado no se pierde ni se reintenta en bucle.
    const { error: errSoltar } = await admin.rpc('tarifa_altas_soltar_entrega_rechazada', { p_ref: compra.sessionId, p_suscripcion_id: ids.suscripcionId });
    if (errSoltar) console.error('[entregarPlanComprado] soltar plaza', errSoltar.message);
    const { error: errRev } = await admin.from('recibos').insert({
      id: ids.reciboId, studio_id: compra.studioId, socio_id: socioId, suscripcion_id: null,
      concepto: `Alta web — ${plan.nombre} · REVISAR: ya tenía una cuota mensual (reembolsar o aplicar)`,
      // TODO lo cobrado, matrícula incluida (no se entrega nada: un solo recibo para revisar y reembolsar).
      importe: compra.importeCobradoCentimos != null ? compra.importeCobradoCentimos / 100 : Number(plan.precio), estado: 'COBRADO', fecha_vencimiento: hoy, fecha_cobro: hoy, fecha_devolucion: null,
      intentos_reintento: 0, metodo_cobro: compra.metodoCobro ?? 'TARJETA',
      terminos_hash: compra.terminosHash ?? null, terminos_aceptados_en: compra.terminosAceptadosEn ?? null,
      stripe_payment_intent_id: compra.paymentIntentId,
    });
    if (errRev && errRev.code !== YA_EXISTIA) return { ok: false, motivo: 'error', detalle: errRev.message };
    return { ok: false, motivo: 'cuota-duplicada', socioId: socioId!, reciboId: ids.reciboId, detalle: errSus.message };
  }
  if (errSus && errSus.code !== YA_EXISTIA) {
    return { ok: false, motivo: 'error', detalle: errSus.message };
  }

  // «Clase de prueba»: la puerta está en los dos checkouts, pero se evalúa al
  // ABRIR el cobro. Dos intentos abiertos a la vez (clases distintas = claves
  // de idempotencia distintas) o uno pagado tarde entregarían una segunda.
  // Nunca se deja de entregar lo cobrado: se marca para que se avise.
  let pruebaRepetida = false;
  if ((plan as { es_prueba?: boolean | null }).es_prueba === true) {
    const { data: otras } = await admin
      .from('suscripciones').select('id, planes_tarifa!inner(es_prueba)')
      .eq('studio_id', compra.studioId).eq('socio_id', socioId)
      .eq('planes_tarifa.es_prueba', true).neq('id', ids.suscripcionId).limit(1);
    pruebaRepetida = (otras ?? []).length > 0;
    if (pruebaRepetida) console.error('[entregarPlanComprado] clase de prueba entregada a quien ya tenía otra', { studioId: compra.studioId, suscripcionId: ids.suscripcionId });
  }

  // ── 3. El recibo, ya cobrado ───────────────────────────────────────────────
  // Se marca COBRADO porque Stripe ya ha cobrado: es el registro contable de un
  // dinero que está en la cuenta del estudio.
  const { error: errRec } = await admin.from('recibos').insert({
    id: ids.reciboId,
    studio_id: compra.studioId,
    socio_id: socioId,
    suscripcion_id: ids.suscripcionId,
    concepto: compra.inicioServicioISO && derechosDesde && fechaFin ? `Alta web — ${plan.nombre} · ${textoServicio(derechosDesde, fechaFin)}`
      : compra.cuotaTexto && esCuotaDeUnMes ? `Alta web — ${plan.nombre} · ${compra.cuotaTexto}` : `Alta web — ${plan.nombre}`,
    // Lo cobrado manda sobre el precio de catálogo: entre que se abre el
    // checkout y llega el webhook, el estudio puede haber cambiado el precio.
    importe: importeReal,
    estado: 'COBRADO',
    fecha_vencimiento: hoy,
    // P-9 (auditoría 21ª pasada): iba con `ahora` (ISO en UTC) pese a que el
    // comentario de `hoy` ya explicaba el mismo bug dos líneas arriba —
    // `fecha_cobro` es `date`, igual que `fecha_vencimiento`.
    fecha_cobro: hoy,
    fecha_devolucion: null,
    intentos_reintento: 0,
    metodo_cobro: compra.metodoCobro ?? 'TARJETA',
    // Qué condiciones estaban vigentes cuando decidió pagar. NULL cuando el
    // cobro no vino del checkout de la app (renovación, mostrador): es un dato
    // ausente, no un cero — y la columna lo admite por eso.
    terminos_hash: compra.terminosHash ?? null,
    terminos_aceptados_en: compra.terminosAceptadosEn ?? null,
    stripe_payment_intent_id: compra.paymentIntentId,
  });
  if (errRec && errRec.code !== YA_EXISTIA) {
    return { ok: false, motivo: 'error', detalle: errRec.message };
  }

  // Snapshot de la entrega, en un UPDATE aparte y best-effort A PROPÓSITO.
  //
  // Aquí es el caso limpio: la suscripción NO existía antes de esta compra, así
  // que "antes" es la nada y revertir es exacto (`sesiones_restantes: 0`,
  // `estado: CANCELADA`).
  //
  // ⚠️ Va FUERA del insert de arriba, y no dentro, para que el orden de
  // despliegue no pueda romper una entrega: si el código sale antes que la
  // migración que crea estas columnas, un insert que las incluyera fallaría
  // ENTERO → el webhook devolvería 500, Stripe reintentaría, y el bono no se
  // entregaría nunca con el dinero ya cobrado. Así, lo peor que pasa es quedarse
  // sin snapshot (que se lee como "no lo sé" y simplemente no ofrece revertir).
  const { error: errEntrega } = await admin.from('recibos').update({
    entrega_tipo: 'ALTA_WEB',
    entrega_aplicada: true,
    entrega_aplicada_en: ahora,
    entrega_sesiones_antes: null,
    entrega_sesiones_despues: plan.sesiones ?? null,
    entrega_fecha_fin_antes: null,
    entrega_fecha_fin_despues: fechaFin,
    entrega_estado_antes: null,
  }).eq('id', ids.reciboId).eq('studio_id', compra.studioId);
  if (errEntrega) {
    console.error('[entregarPlanComprado] sin snapshot de entrega:', errEntrega.message);
  }

  // P-6 (auditoría 21ª pasada): la compra web nacía fuera del ciclo de
  // conciliación del resto de caminos de cobro — nunca sellaba factura ni
  // marcaba `conciliado_en`.
  const { error: errConciliado } = await admin.from('recibos').update({
    conciliado_en: ahora, conciliado_por: compra.fuente,
  }).eq('id', ids.reciboId).eq('studio_id', compra.studioId);
  if (errConciliado) {
    console.error('[entregarPlanComprado] sin marca de conciliación:', errConciliado.message);
  }

  // Los efectos del cobro los aplica el dueño único (`aplicarEfectosCobro`,
  // lib/billing/confirmar-cobro.ts), no una copia local: factura (con
  // `factura_pendiente_sellar` si falla, para el conciliador horario), aviso
  // y email, en ese orden. La entrega ya está hecha arriba (`renovar: false`)
  // y una compra de alta nunca es una renovación.
  //
  // El compare-and-set de ESTA vía es el INSERT del recibo: sin error, esta
  // llamada lo creó; 23505, es un reintento (webhook reentregado, o el
  // conciliador llegando detrás). Solo quien lo creó manda el email, que no
  // es idempotente: antes el webhook lo reenviaba en cada reentrega. El resto
  // de efectos sí se repite, porque lo son y reparan un intento a medias.
  await aplicarEfectosCobro(admin, {
    studioId: compra.studioId, reciboId: ids.reciboId, metodo: compra.metodoCobro ?? 'TARJETA',
    origen: compra.fuente, facturaId: facturaIdCheckout(ids.reciboId),
    avisarSocia: !errRec, renovar: false, repasarEspera: !compra.sesionClaseId,
    recibo: { socioId, esRenovacion: false },
  }, deps);

  // Créditos de «Renovar plan»: comprar en la tienda web un plan que ya tenía
  // (y que terminó hace 60 días o menos) cuenta como renovarlo. Lo decide la
  // base; si no toca, no pasa nada. Nunca lanza.
  await seguirCreditosAlRecibo(admin, { studioId: compra.studioId, reciboId: ids.reciboId });

  // La compra, en el embudo del widget desde el que se pagó. Aquí y no en el
  // navegador: tras Stripe Checkout la vuelta no conserva ni la sesión ni la
  // etiqueta. Idempotente por pago y nunca lanza.
  await registrarCompraEnEmbudo(admin, {
    studioId: compra.studioId, idPago: compra.sessionId, widgetSesion: compra.widgetSesion,
    origen: compra.origenLead, sesionClaseId: compra.sesionClaseId ?? null, socioId,
  });

  // ── 4. La matrícula, si se cobró en este mismo cargo ───────────────────────
  // P-1 (auditoría 26ª pasada). Recibo y factura APARTE de los del plan —
  // mismo criterio ya resuelto en el alta/asignación de plan por mostrador
  // (lib/studio-context.tsx): "son dos ventas distintas y Hacienda las
  // quiere así". Sin `suscripcion_id`: la matrícula no es de ningún ciclo,
  // cancelar el plan no debe arrastrar un alta ya cobrada.
  if (matriculaCentimos > 0) {
    const { error: errMat } = await admin.from('recibos').insert({
      id: ids.reciboMatriculaId,
      studio_id: compra.studioId,
      socio_id: socioId,
      suscripcion_id: null,
      concepto: `Matrícula — ${plan.nombre}`,
      importe: matriculaCentimos / 100,
      estado: 'COBRADO',
      fecha_vencimiento: hoy,
      fecha_cobro: hoy,
      fecha_devolucion: null,
      intentos_reintento: 0,
      metodo_cobro: compra.metodoCobro ?? 'TARJETA',
      stripe_payment_intent_id: compra.paymentIntentId,
    });
    if (errMat && errMat.code !== YA_EXISTIA) {
      // Best-effort a propósito, igual que el sellado de arriba: el plan y su
      // cobro YA están entregados, así que un fallo aquí no puede tumbar la
      // entrega — pero la propietaria tiene que enterarse de que falta anotar
      // un dinero que ya cobró.
      console.error('[entregarPlanComprado] matrícula cobrada pero no anotada:', errMat.message);
      // `console.error` no llega a Sentry (no hay captureConsole): sin esto nadie
      // se enteraba de un dinero cobrado y sin anotar.
      sentrySeguro.captureMessage('[entregarPlanComprado] matrícula cobrada pero no anotada', {
        level: 'error', tags: { area: 'cobros', tipo: 'matricula' },
        extra: { studioId: compra.studioId, reciboMatriculaId: ids.reciboMatriculaId, error: errMat.message },
      });
    } else {
      const { error: errConciliadoMat } = await admin.from('recibos').update({
        conciliado_en: ahora, conciliado_por: compra.fuente,
      }).eq('id', ids.reciboMatriculaId).eq('studio_id', compra.studioId);
      if (errConciliadoMat) {
        console.error('[entregarPlanComprado] matrícula sin marca de conciliación:', errConciliadoMat.message);
      }
      // Solo su factura: la matrícula no renueva nada ni da créditos, y el
      // aviso y el justificante ya salen con el recibo del plan.
      await aplicarEfectosCobro(admin, {
        studioId: compra.studioId, reciboId: ids.reciboMatriculaId, metodo: compra.metodoCobro ?? 'TARJETA',
        origen: compra.fuente, facturaId: facturaIdCheckout(ids.reciboMatriculaId),
        avisarSocia: false, renovar: false, notificar: false, repasarEspera: !compra.sesionClaseId,
        recibo: { socioId, esRenovacion: false },
      }, deps);
    }
  }

  return {
    ok: true, socioId, suscripcionId: ids.suscripcionId, reciboId: ids.reciboId, fichaCreada,
    reciboMatriculaId: matriculaCentimos > 0 ? ids.reciboMatriculaId : null,
    ...(pruebaRepetida ? { pruebaRepetida: true } : {}),
  };
}
