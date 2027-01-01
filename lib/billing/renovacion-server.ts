import { sesionesDeTarifa } from '../reservas/clase-suelta.ts';
import type { SupabaseClient } from '@supabase/supabase-js';
import { proximoFinAlineadoDia1, proximoFinDesdeVencimiento, proximoFinNatural } from '../bono-logic.ts';
import { seguirCreditosAlRecibo } from './creditos-recibo-server.ts';
import { terminaEnFinDeMes, finAnteriorDeAlineacion, PREFIJO_RECIBO_ALINEACION } from './prorrateo.ts';
import { finDeEntregaAlineacion } from './alineacion-dia1.ts';
import { hoyEnEstudio } from '../utils.ts';
import * as Sentry from '@sentry/nextjs';

// Aplica la RENOVACIÓN de una suscripción cuando se cobra su recibo, en el
// SERVIDOR. Espejo de aplicarRenovacionSuscripcion del cliente
// (studio-context): esa versión solo corre cuando alguien pulsa "marcar
// cobrado" en el panel — los cobros del barrido de dunning y de los webhooks de
// Stripe marcaban el recibo COBRADO pero dejaban el bono a 0 sesiones y el
// mensual caducado: dinero cobrado sin renovar nada.
//
// Idempotente: la idempotencia del refill de bono es POR RECIBO y vive dentro
// de `renovar_bono_idempotente` (ver el comentario largo junto a la llamada); la
// extensión mensual solo aplica si alarga la fecha_fin actual — un webhook
// duplicado no extiende dos veces.
//
// ⚠️ Auditoría 2026-09-23 (PAY-10): aquí ponía «el refill de bono solo aplica
// con sesiones_restantes = 0», que dejó de ser cierto cuando la RPC pasó a SUMAR
// en vez de reemplazar para no quitarle a la socia el saldo que le quedaba. Un
// comentario que contradice al código es peor que no tenerlo.
//
// ── Y deja constancia de lo que entregó ──────────────────────────────────────
//
// Además de aplicar, escribe en el recibo QUÉ cambió. Sin eso, cuando se
// devuelve el dinero no hay forma de saber qué habría que deshacer:
// `suscripciones` no tiene `updated_at`, ni triggers, ni histórico de sesiones —
// el saldo es un contador destructivo.
//
// ⚠️ Se guarda el DESPUÉS tanto como el antes. El después es lo que permite
// detectar si alguien tocó la suscripción entre la entrega y la devolución (una
// congelación, otra renovación, un ajuste a mano): si lo de hoy no coincide con
// lo que dejó la entrega, la reversión ya no es exacta y no debe proponerse.

/** La suscripción en un instante, solo en lo que la renovación toca. */
export interface FotoSuscripcion {
  sesionesRestantes: number | null;
  fechaFin: string | null;
  estado: string | null;
}

export interface ResultadoRenovacion {
  /** `false` = se evaluó y no cambió nada. Aquí nunca hay "no lo sé": eso es
   *  ausencia de llamada, y se representa con NULL en la columna del recibo. */
  aplicada: boolean;
  tipo: 'BONO' | 'MENSUAL' | 'NINGUNA';
  antes: FotoSuscripcion | null;
  despues: FotoSuscripcion | null;
  /**
   * `true` = se intentó entregar y NO se pudo (la base de datos dijo que no, o algo
   * lanzó). Distinto de `aplicada: false` a secas, que también es «no aplicaba»: quien
   * cobra a mano tiene que poder decir «cobrado, pero renuévalo tú». Solo lo lee quien
   * lo enseña en pantalla; no se guarda en el recibo.
   */
  fallo?: boolean;
  /**
   * `true` = no se pudo DECIDIR (error de la base, o la cuota cambiando a la vez): no
   * hay snapshot y el recibo queda con `entrega_pendiente_desde`, que el conciliador
   * reintenta (`lib/billing/entregas-pendientes.ts`). Distinto de un `fallo` decidido.
   */
  pendiente?: boolean;
  /** La decisión de este recibo ya estaba tomada antes de esta llamada: no se entregó nada ahora. */
  yaDecidida?: boolean;
}

/**
 * Aviso a Sentry que NUNCA lanza. Esta función garantiza no lanzar (`confirmarCobro` sella la
 * factura y avisa a la socia DESPUÉS: un throw aquí dejaría un cobro real sin factura), y un
 * aviso que puede fallar dentro de un catch es cómo se rompe esa garantía. Además deja probar los
 * caminos de fallo con `node --test`, donde Sentry no está disponible.
 */
function capturar(error: Error, opciones: Parameters<typeof Sentry.captureException>[1]): void {
  try {
    Sentry.captureException(error, opciones);
  } catch { /* el aviso es best-effort; la garantía de no lanzar no lo es */ }
}

const SIN_ENTREGA: ResultadoRenovacion = { aplicada: false, tipo: 'NINGUNA', antes: null, despues: null };

/** Lo que la renovación hace fuera de este módulo, inyectable para probarlo sin BD. */
export interface EfectosRenovacion {
  seguirCreditos: (admin: SupabaseClient, p: { studioId: string; reciboId: string }) => Promise<unknown>;
}

const EFECTOS: EfectosRenovacion = { seguirCreditos: seguirCreditosAlRecibo };

// Cobrar un recibo entrega el ciclo (si es una renovación) y pone al día sus
// créditos de «Renovar plan». Todos los caminos de servidor que dejan un recibo
// COBRADO pasan por aquí justo después: `cobrarReciboOffSession` (dunning de las
// renovaciones, «cobrar online», Decision OS), `confirmarCobroExitoso` (SEPA y la
// red del webhook de tarjeta) y `confirmarCobroRecibo` (Checkout —«renovar en un
// toque»—, conciliador y datáfono/Bizum del mostrador).
//
// Los créditos se piden para CUALQUIER recibo, no solo los `es_renovacion`: la
// recompra del mismo plan también cuenta, y eso lo decide la base
// (`seguirCreditosAlRecibo`). Tampoco dependen de lo que haya hecho la entrega:
// una mensual pagada por adelantado sigue siendo una renovación cobrada. Y la
// llamada repetida (el webhook de tarjeta tras el cobro síncrono, la reentrega
// de SEPA) es el reintento si la primera falló; repetir no suma nada.
export async function aplicarRenovacionServidor(
  admin: SupabaseClient,
  params: { studioId: string; reciboId: string },
  efectos: EfectosRenovacion = EFECTOS,
): Promise<ResultadoRenovacion> {
  const resultado = await entregarRenovacion(admin, params);
  // `seguirCreditosAlRecibo` nunca lanza; el catch es por si se inyecta otra cosa.
  try {
    await efectos.seguirCreditos(admin, params);
  } catch (e) {
    // PAY-9: era SOLO `console.error`. `seguirCreditosAlRecibo` ya avisa por su
    // cuenta, así que llegar aquí significa que falló el propio avisador (o que
    // se inyectó otro efecto): la degradación más invisible posible.
    //
    // ⚠️ El aviso va dentro de su PROPIO try. Este catch existe para garantizar
    // que esta función NUNCA lanza —`confirmarCobroRecibo` sella la factura y
    // avisa a la socia DESPUÉS, y un throw aquí dejaría un cobro real sin
    // factura ni justificante—, y añadir una llamada que puede fallar dentro de
    // un catch es exactamente cómo se rompe esa garantía. Pasó en esta misma
    // auditoría: `Sentry.captureException` no existe en el entorno del runner de
    // tests, y el test que protege el «NO lanza» se puso rojo al instante.
    console.error('[aplicarRenovacionServidor] créditos sin sincronizar', params.reciboId, e);
    try {
      capturar(e instanceof Error ? e : new Error('créditos sin sincronizar'), {
        level: 'warning', tags: { area: 'renovacion', tipo: 'creditos' },
        extra: { reciboId: params.reciboId, studioId: params.studioId },
      });
    } catch { /* el aviso es best-effort; la garantía de no lanzar no lo es */ }
  }
  return resultado;
}

async function entregarRenovacion(
  admin: SupabaseClient,
  params: { studioId: string; reciboId: string },
): Promise<ResultadoRenovacion> {
  const { studioId, reciboId } = params;

  // El snapshot se guarda en su propio try: si falla, NO puede tirar una
  // renovación ya aplicada (el dinero está cobrado y el servicio entregado). Lo
  // que hace es dejar `entrega_aplicada` en NULL, que es honesto —"no lo sé"— y
  // hará que después no se ofrezca revertir.
  const guardar = async (r: ResultadoRenovacion): Promise<ResultadoRenovacion> => {
    try {
      const { error } = await admin.from('recibos').update({
        entrega_tipo: r.tipo,
        entrega_aplicada: r.aplicada,
        entrega_aplicada_en: new Date().toISOString(),
        entrega_sesiones_antes: r.antes?.sesionesRestantes ?? null,
        entrega_sesiones_despues: r.despues?.sesionesRestantes ?? null,
        entrega_fecha_fin_antes: r.antes?.fechaFin ?? null,
        entrega_fecha_fin_despues: r.despues?.fechaFin ?? null,
        entrega_estado_antes: r.antes?.estado ?? null,
      // Solo si nadie decidió antes: dos llamadas a la vez no se pisan el snapshot
      // (la mensual que aplicó lo escribe en su propia transacción).
      }).eq('id', reciboId).eq('studio_id', studioId).is('entrega_tipo', null);
      if (error) {
        capturar(new Error(`[renovacion] no se pudo guardar el snapshot de entrega: ${error.message}`), {
          level: 'warning', tags: { area: 'cobros', tipo: 'renovacion' }, extra: { reciboId, studioId },
        });
      }
    } catch (e) {
      capturar(e instanceof Error ? e : new Error('Fallo al guardar el snapshot de entrega'), {
        level: 'warning', tags: { area: 'cobros', tipo: 'renovacion' }, extra: { reciboId, studioId },
      });
    }
    return r;
  };

  // No se pudo decidir: sin snapshot, y con la marca que recoge el conciliador. Un
  // recibo ya COBRADO no tiene ningún reintento PROGRAMADO fuera de esa marca (la
  // reparación de `confirmarCobroExitoso` en «ya estaba» puede volver a pasar, y es
  // segura por el candado por recibo de las dos entregas).
  const dejarPendiente = async (
    motivo: string, tipo: ResultadoRenovacion['tipo'] = 'NINGUNA', antes: FotoSuscripcion | null = null,
  ): Promise<ResultadoRenovacion> => {
    capturar(new Error(`[renovacion] entrega pendiente: ${motivo}`), {
      level: 'error', tags: { area: 'renovacion', tipo: 'entrega-pendiente' }, extra: { reciboId, studioId },
    });
    try {
      const { error } = await admin.from('recibos')
        .update({ entrega_pendiente_desde: new Date().toISOString() })
        .eq('id', reciboId).eq('studio_id', studioId).is('entrega_pendiente_desde', null);
      if (error) {
        capturar(new Error(`[renovacion] no se pudo marcar la entrega pendiente: ${error.message}`), {
          level: 'error', tags: { area: 'renovacion', tipo: 'entrega-pendiente' }, extra: { reciboId, studioId },
        });
      }
    } catch (e) {
      capturar(e instanceof Error ? e : new Error('no se pudo marcar la entrega pendiente'), {
        level: 'error', tags: { area: 'renovacion', tipo: 'entrega-pendiente' }, extra: { reciboId, studioId },
      });
    }
    // Sin `fallo` a propósito: `fallo` hace que el panel pida renovar a mano, y una
    // renovación a mano además de la del conciliador entregaría dos veces.
    return { aplicada: false, tipo, antes, despues: antes, pendiente: true };
  };

  try {
    const { data: rec, error: errRec } = await admin
      .from('recibos')
      .select('suscripcion_id, entrega_tipo, entrega_aplicada, es_renovacion, tras_cancelar_cuota, fecha_vencimiento, importe')
      .eq('id', reciboId)
      .eq('studio_id', studioId)
      .maybeSingle();
    // Un error de la base no es «no hay recibo»: decidir sobre datos vacíos
    // guardaría NINGUNA para siempre en un cobro que sí debía entregar.
    if (errRec) return dejarPendiente(`leer el recibo: ${errRec.message}`);
    // B1/B1b (revisión de D-6): si este recibo YA tiene snapshot de entrega,
    // su renovación ya se decidió — aplicada o no-op — y no hay nada que
    // re-aplicar NI que reescribir. Sin este guard, la reparación muda del
    // webhook (que corre en cada cobro con tarjeta) entraba en el no-op
    // MENSUAL y su `guardar(aplicada: false, antes: <ya renovado>)` PISABA el
    // snapshot bueno — cualquier devolución futura se clasificaba
    // OMITIDA_SIN_ENTREGA y la reversión no se ofrecía nunca. Y una reentrega
    // tardía del webhook (Stripe reintenta días) re-extendía `fecha_fin` de
    // regalo: la idempotencia MENSUAL estaba anclada al RELOJ (`nuevaFin` se
    // calcula con `new Date()`); esto la ancla al RECIBO, espejo del candado
    // por recibo que BONO ya tiene dentro de `renovar_bono_idempotente`.
    // Un recibo solo se cobra una vez (guardia de estados), así que snapshot
    // presente ⇒ la decisión de ESTE recibo ya está tomada.
    if (rec?.entrega_tipo != null) {
      const tipoPrevio: ResultadoRenovacion['tipo'] =
        rec.entrega_tipo === 'BONO' || rec.entrega_tipo === 'MENSUAL' ? rec.entrega_tipo : 'NINGUNA';
      return { aplicada: rec.entrega_aplicada === true, tipo: tipoPrevio, antes: null, despues: null, yaDecidida: true };
    }
    // Sin suscripción no hay nada que entregar (p. ej. una penalización). Se
    // marca NINGUNA en vez de dejarlo en blanco: distingue "no aplicaba" de
    // "no se llegó a mirar".
    if (!rec?.suscripcion_id) return guardar(SIN_ENTREGA);

    // ⚠️ Tener `suscripcion_id` NO significa ser una renovación.
    //
    // Recepción asigna un «Bono 10» desde la ficha y `assignPlan` crea la
    // suscripción YA con sus 10 sesiones más este recibo PENDIENTE. Cobrarlo
    // online entraba aquí, `renovar_bono_idempotente` SUMA, y la socia acababa
    // con 20 sesiones habiendo pagado una vez (con PUNTUAL, dos clases por el
    // precio de una). La idempotencia de la RPC es por RECIBO, así que no lo
    // frenaba: para ese recibo era la primera entrega.
    //
    // La distinción no puede salir del saldo —una renovación anticipada con
    // sesiones aún vivas es legítima, y ese guard es justo el que I-6 quitó por
    // cobrar sin entregar— ni del texto del concepto, que es copy. Va marcada
    // en el recibo por quien lo crea. Ver `recibos.es_renovacion`.
    if (rec.es_renovacion !== true) return guardar(SIN_ENTREGA);

    // Deuda que quedó pendiente al CANCELAR la cuota (política de recibos al
    // cancelar, migr 20260915215311): cobrarla salda lo que debía, pero no
    // reactiva la cuota ni entrega otro ciclo. Sin esto, pagar la deuda de una
    // cuota cancelada deshacía la cancelación sin que nadie lo pidiera. Un recibo
    // de renovación creado DESPUÉS de cancelar no lleva la marca y sí renueva.
    if (rec.tras_cancelar_cuota != null) return guardar(SIN_ENTREGA);

    const { data: sus, error: errSus } = await admin
      .from('suscripciones')
      .select('id, plan_id, sesiones_restantes, fecha_fin, estado')
      .eq('id', rec.suscripcion_id)
      .eq('studio_id', studioId)
      .maybeSingle();
    if (errSus) return dejarPendiente(`leer la cuota: ${errSus.message}`);
    if (!sus) {
      // La cuota no existe: no hay nada que entregar, pero el cobro de una renovación sí entró.
      capturar(new Error('[renovacion] renovación cobrada de una cuota que no existe: revisar devolución'), {
        level: 'warning', tags: { area: 'renovacion' }, extra: { reciboId, studioId },
      });
      return guardar(SIN_ENTREGA);
    }

    const { data: plan, error: errPlan } = await admin
      .from('planes_tarifa')
      .select('tipo, sesiones, periodicidad_meses, precio')
      .eq('id', sus.plan_id)
      .eq('studio_id', studioId)
      .maybeSingle();
    if (errPlan) return dejarPendiente(`leer la tarifa: ${errPlan.message}`);
    if (!plan) {
      capturar(new Error('[renovacion] renovación cobrada de una cuota sin tarifa: revisar devolución'), {
        level: 'warning', tags: { area: 'renovacion' }, extra: { reciboId, studioId },
      });
      return guardar(SIN_ENTREGA);
    }

    const antes: FotoSuscripcion = {
      sesionesRestantes: (sus.sesiones_restantes ?? null) as number | null,
      fechaFin: (sus.fecha_fin ?? null) as string | null,
      estado: (sus.estado ?? null) as string | null,
    };

    if (plan.tipo === 'BONO' || plan.tipo === 'PUNTUAL') {
      // I-6. Antes esto era `if (sus.sesiones_restantes !== 0) return
      // { aplicada: false }`: un guard que hacía dos trabajos y solo uno bien.
      // Servía de idempotencia (un reintento sobre un bono ya recargado no lo
      // recarga otra vez) pero confundía "ya lo recargué" con "todavía no lo
      // había agotado", así que cobrar una renovación con saldo > 0 se llevaba
      // el dinero y no entregaba nada — registrado en `entrega_aplicada: false`,
      // que no mira ninguna alerta.
      //
      // La idempotencia correcta es por RECIBO, y vive en la RPC junto con la
      // recarga: leerla aquí y escribir después serían tres pasos, y dos
      // reintentos del webhook a la vez recargarían dos veces (una carrera que
      // el guard viejo no tenía). Ver migr 20260818003000.
      //
      // La RPC SUMA en vez de reemplazar: desde 0 el resultado es idéntico al de
      // antes, y con saldo > 0 la socia ya no pierde lo que le quedaba.
      const { data: saldoNuevo, error: errRenov } = await admin.rpc('renovar_bono_idempotente', {
        p_recibo_id: reciboId, p_studio_id: studioId, p_sesiones: sesionesDeTarifa(plan.tipo as string, plan.sesiones as number | null),
      });
      // La RPC es idempotente por recibo: reintentarla nunca recarga dos veces.
      if (errRenov) return dejarPendiente(`recargar el bono: ${errRenov.message}`, 'BONO', antes);
      // null es ambiguo en la RPC: «este recibo ya entregó» (reintento, o respuesta
      // perdida) o «no había nada que recargar» (cuota borrada, sin sesiones). Se
      // distingue leyendo el recibo, para no cerrar en silencio un cobro sin entrega.
      if (saldoNuevo == null) {
        const { data: tras, error: errTras } = await admin.from('recibos')
          .select('entrega_aplicada').eq('id', reciboId).eq('studio_id', studioId).maybeSingle();
        if (errTras) return dejarPendiente(`comprobar la recarga del bono: ${errTras.message}`, 'BONO', antes);
        // Ya entregó: no se reescribe el snapshot (no pisar el de la entrega buena).
        if (tras?.entrega_aplicada === true) return { aplicada: true, tipo: 'BONO', antes: null, despues: null };
        capturar(new Error('[renovacion] bono cobrado que la base no pudo recargar: revisar'), {
          level: 'error', tags: { area: 'renovacion' }, extra: { reciboId, studioId },
        });
        return guardar({ aplicada: false, tipo: 'BONO', antes, despues: antes, fallo: true });
      }
      return guardar({
        aplicada: true, tipo: 'BONO', antes,
        // Esta rama NO toca `fecha_fin`: se arrastra tal cual para que la
        // comprobación de interferencia no dé un falso positivo después.
        // Un bono en pausa sigue en pausa: la RPC suma las sesiones sin reactivarlo.
        despues: { sesionesRestantes: saldoNuevo as number, fechaFin: antes.fechaFin, estado: antes.estado === 'PAUSADA' ? 'PAUSADA' : 'ACTIVA' },
      });
    }

    if (plan.tipo === 'MENSUAL') {
      // ⚠️ Bug de auditoría (previo a PAY-11, confirmado en producción): la
      // extensión SIEMPRE tiene que anclar a `sus.fecha_fin` (el vencimiento),
      // nunca a "ahora" — anclar a "ahora" regalaba a la socia cada día que
      // tardara el dunning en cobrar, Y desplazaba su ciclo siguiente para
      // siempre. `proximoFinNatural` (ancla a "ahora") se queda solo como
      // fallback si de verdad no hubiera `fecha_fin` previo. Ver el
      // comentario largo junto a ambas funciones en lib/bono-logic.ts.
      //
      // PAY-11: con `studios.cobro_dia_1_activo`, la extensión se realinea al
      // día 1 en vez del aniversario de la socia — ver `proximoFinAlineadoDia1`.
      // Si la consulta falla (p. ej. la migración aún no está aplicada en
      // este entorno), cae al aniversario en vez de tumbar el cobro ya
      // hecho — pero se avisa, para que el fallo no sea invisible.
      // Alinear al día 1 a una alumna existente cobrando la parte proporcional
      // (`rec-aline-…`, lib/billing/alineacion-dia1.ts): lo entregado es lo que se
      // cobró, y eso lo dice el RECIBO (su vencimiento), no el ajuste de hoy ni el
      // reloj. Si ese mes ya pasó al cobrarse, se entrega como A (abajo, alineado).
      const esAlineacion = reciboId.startsWith(PREFIJO_RECIBO_ALINEACION);
      const precioPlanCentimos = plan.precio != null ? Math.round(Number(plan.precio) * 100) : null;
      const finAlineacion = esAlineacion
        ? finDeEntregaAlineacion(finAnteriorDeAlineacion(reciboId, (rec.fecha_vencimiento ?? null) as string | null), hoyEnEstudio(), {
          importeCentimos: rec.importe != null ? Math.round(Number(rec.importe) * 100) : null,
          cuotaCentimos: precioPlanCentimos,
        })
        : null;
      // El nuevo fin se calcula desde el vencimiento ACTUAL: si cambia mientras se
      // escribe (p. ej. una pausa que termina y suma sus días), se recalcula. Si la
      // configuración del estudio no se puede leer, NO se adivina: queda pendiente.
      const calcularFin = async (finActual: string | null): Promise<{ fin: string } | { error: string }> => {
        if (finAlineacion) return { fin: finAlineacion };
        if (!finActual) return { fin: proximoFinNatural({ periodicidadMeses: plan.periodicidad_meses }) };
        const { data: est, error: errEst } = await admin.from('studios').select('cobro_dia_1_activo').eq('id', studioId).maybeSingle();
        if (errEst) return { error: `leer el cobro el día 1: ${errEst.message}` };
        // «Cobrar la parte proporcional del primer mes»: sus cuotas nacen con el
        // ciclo hasta fin de mes y se renuevan el día 1. SOLO se realinea una cuota
        // que ya acaba en fin de mes (la prorrateada): las de aniversario no se tocan.
        let alinear = est?.cobro_dia_1_activo === true || esAlineacion;
        if (!alinear && terminaEnFinDeMes(finActual)) {
          const { data: estPro, error: errPro } = await admin.from('studios').select('cobro_proporcional_alta_activo').eq('id', studioId).maybeSingle();
          if (errPro) return { error: `leer el cobro proporcional: ${errPro.message}` };
          alinear = estPro?.cobro_proporcional_alta_activo === true;
        }
        return {
          fin: alinear
            ? proximoFinAlineadoDia1(finActual, { periodicidadMeses: plan.periodicidad_meses })
            : proximoFinDesdeVencimiento(finActual, { periodicidadMeses: plan.periodicidad_meses }),
        };
      };

      // ⚠️ La extensión y su snapshot van en UNA transacción con el recibo
      // bloqueado (`extender_cuota_por_recibo`, migr 20261221150000): si la
      // respuesta se pierde, el recibo ya dice MENSUAL y un reintento no suma otro
      // periodo. La escritura compara el estado y el vencimiento leídos; si
      // cambiaron (una pausa que empieza o termina a la vez), se relee y se
      // recalcula. Una cuota PAUSADA sigue PAUSADA: lo cobrado se entrega
      // (el periodo se extiende) y la pausa decide cuándo vuelve a estar activa.
      let estadoLeido = antes.estado;
      let finLeido = antes.fechaFin;
      for (let intento = 0; intento < 2; intento++) {
        const calculo = await calcularFin(finLeido);
        if ('error' in calculo) return dejarPendiente(calculo.error, 'MENSUAL', antes);
        const fechaFin = calculo.fin;
        const leido: FotoSuscripcion = { sesionesRestantes: antes.sesionesRestantes, fechaFin: finLeido, estado: estadoLeido };
        if (finLeido && finLeido >= fechaFin) {
          return guardar({ aplicada: false, tipo: 'MENSUAL', antes: leido, despues: leido });
        }
        const { data: res, error: errExtension } = await admin.rpc('extender_cuota_por_recibo', {
          p_recibo_id: reciboId, p_studio_id: studioId,
          p_estado_leido: estadoLeido, p_fin_leido: finLeido, p_fin_nuevo: fechaFin,
        });
        // Un error puede ser «no se escribió» o «se escribió y no llegó la
        // respuesta»: en los dos casos queda pendiente, y la transacción por
        // recibo hace que el reintento no duplique.
        if (errExtension) return dejarPendiente(`extender la cuota: ${errExtension.message}`, 'MENSUAL', antes);
        const resultado = (res as { resultado?: string; estado?: string; aplicada?: boolean } | null) ?? null;
        switch (resultado?.resultado) {
          case 'APLICADA':
            // El snapshot ya lo escribió la RPC, en la misma transacción.
            return {
              aplicada: true, tipo: 'MENSUAL', antes: leido,
              despues: { sesionesRestantes: antes.sesionesRestantes, fechaFin, estado: resultado.estado ?? null },
            };
          case 'YA_DECIDIDO':
            return { aplicada: resultado.aplicada === true, tipo: 'MENSUAL', antes: null, despues: null, yaDecidida: true };
          case 'CAMBIO':
            break;
          case 'NO_COBRADO':
            // El dinero ya no está (devuelto mientras tanto): no se extiende. Queda
            // pendiente y el conciliador, al ver el recibo no cobrado, la cierra.
            return dejarPendiente(`el recibo ya no está cobrado (${String((res as { estado_recibo?: string }).estado_recibo)})`, 'MENSUAL', antes);
          default:
            return dejarPendiente(`respuesta inesperada al extender: ${JSON.stringify(res)}`, 'MENSUAL', antes);
        }
        // La cuota cambió entre la lectura y la escritura: se relee. Un error al
        // releer NO es una cuota vacía: no se recalcula con datos nulos.
        const { data: releida, error: errRelectura } = await admin
          .from('suscripciones').select('estado, fecha_fin').eq('id', sus.id).eq('studio_id', studioId).maybeSingle();
        if (errRelectura) return dejarPendiente(`releer la cuota: ${errRelectura.message}`, 'MENSUAL', antes);
        if (!releida) {
          // La cuota se borró mientras se cobraba: no hay periodo que extender y
          // reintentarlo no cambia nada. Se decide, y se avisa para devolver el dinero.
          capturar(new Error('[renovarMensual] renovación cobrada de una cuota que ya no existe: revisar devolución'), {
            level: 'error', tags: { area: 'renovacion' }, extra: { reciboId, studioId },
          });
          return guardar({ aplicada: false, tipo: 'MENSUAL', antes, despues: antes, fallo: true });
        }
        estadoLeido = (releida.estado ?? null) as string | null;
        finLeido = (releida.fecha_fin ?? null) as string | null;
      }
      return dejarPendiente('la cuota cambió dos veces mientras se extendía', 'MENSUAL', antes);
    }

    return guardar({ aplicada: false, tipo: 'NINGUNA', antes, despues: antes });
  } catch (e) {
    // La renovación es post-cobro: un fallo aquí no debe deshacer ni bloquear
    // el cobro ya hecho, pero tampoco puede ser invisible (bono cobrado y no
    // recargado = clase sin poder reservar).
    capturar(e instanceof Error ? e : new Error('Fallo al aplicar renovación'), {
      level: 'error', tags: { area: 'cobros', tipo: 'renovacion' }, extra: { reciboId, studioId },
    });
    // Se sale SIN snapshot a propósito: el recibo se queda con
    // `entrega_aplicada` NULL ("no lo sé"), que es lo que evitará que se ofrezca
    // revertir algo que no se sabe si llegó a pasar. Y queda pendiente para que el
    // conciliador lo reintente: BONO y MENSUAL son idempotentes por recibo.
    return dejarPendiente(e instanceof Error ? e.message : 'excepción al aplicar la renovación');
  }
}
