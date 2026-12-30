// ─────────────────────────────────────────────────────────────────────────────
// Red de seguridad: entrega lo que Stripe ya cobró y el webhook no entregó.
//
// Por qué existe. En dos días se perdieron dos cobros reales por dos causas
// distintas, y lo que tenían en común no era la causa: era que entregar lo
// comprado dependía de UN SOLO canal, el webhook. Si ese canal falla —por una
// firma que no cuadra, por un destino mal repartido, o porque sencillamente no
// hay ningún destino configurado, que es lo que pasaba— la venta se pierde en
// silencio y nos enteramos porque la clienta se queja.
//
// Esto le pregunta a Stripe directamente, con `STRIPE_SECRET_KEY`, sin depender
// de que ningún webhook esté bien enrutado ni de ningún secreto de firma.
//
// No sustituye al webhook: cuando el webhook funcione, entregará él en
// segundos y este barrido no encontrará nada que hacer. Los dos caminos usan
// `entregarPlanComprado`, que es idempotente por ids deterministas, así que
// convivir no duplica nada.
//
// Cadencia cada hora (optimizado 2026-08-25): el peor caso que ve una socia es
// esperar hasta 1 hora a que aparezca su bono. Query global sin fan-out por
// estudio (misma lección que reservas-pendientes/lista-espera): una invocación
// por tic, no una por estudio, que es lo que se comió la cuota de Inngest en su día.
//
// ⚠️ Cambio 2026-08-25: Inngest consumía 632% del límite Free (31.6k/mes).
// Reducir de */5min → /hora baja a 48% del límite (2.4k/mes). Red de seguridad
// con retraso de 1h es aceptable; el webhook debería ser el camino principal.
// Si C-1(1) sigue sin cerrarse, revisar si el webhook es realmente viable
// antes de volver a espaciar.
// ─────────────────────────────────────────────────────────────────────────────
import { reintentarVueltasPendientes } from '../billing/volver-plan-anterior.ts';
import Stripe from 'stripe';
import * as Sentry from '@sentry/nextjs';
import { inngest } from './client.ts';
import { getSupabaseAdmin } from '../db/supabase-admin.ts';
import { fetchAllRows } from '../supabase-data.ts';
import { avisarCobroEscapado, avisarRegalosEscapados } from '../billing/cobros-escapados.ts';
import { avisarCobroSinEntregar, entregarPlanComprado, falloDeEntregaPersistente, idsDe, type CompraPlan, sellarCargoRetenido } from '../billing/entregar-plan-comprado.ts';
import { confirmarCobroRecibo, confirmarCobroExitoso, reintentarFacturasPendientesDeSellar, consumirCodigoDescuentoSiAplica } from '../billing/confirmar-cobro.ts';
import { repararEntregasPendientes } from '../billing/entregas-pendientes.ts';
import {
  decidirMarcaHuerfana, marcarAdeudoEnCurso, MINUTOS_HUERFANA, soltarMarcaCobroOffSession, ventanaDelIntento,
} from '../billing/cobro-off-session-marca.ts';
import { marcarPendienteConfirmar } from '@/lib/billing/confirmacion-pago';
import { avisarPagoPorConfirmar } from '@/lib/billing/dunning-server';
import { metodoRealDeSesion } from '../billing/metodo-real-sesion.ts';
import { barrerPacksSinAcreditar } from '../asistente/packs-conciliar.ts';
import { reservarClasePagada } from '../billing/reservar-clase-pagada.ts';
import { barrerPagosDeClase, borrarIntencionesViejas } from '../billing/barrido-pagos-clase.ts';
import { abrirPagoDeClaseDeSesion, avisarClaseSinReservarPorDisputa, cerrarPagoDeClaseSinReserva, estadoDelCobro, recuperarCobroDevuelto } from '../billing/pago-de-clase-sesion.ts';
import { selloDelCobro } from '../billing/sello-del-cobro.ts';
import { guardarMetodoDeCompra } from '../billing/guardar-metodo-de-compra.ts';
import { pendientesDeEntregar, pendientesDeEntregarPI, queEntregarPI, type SesionCobrada, type CobroPI, type Pendiente } from '../billing/conciliar-sesiones.ts';
import { liberarCupoMatriculaUnaVez } from '../billing/matricula-online.ts';
import {
  decidirSesionCaducada, estadoDeSesionGuardada, resolverSesionCaducada, sesionesCaducadasDeRecibos, soltarSesionCaducada,
  TOPE_SESIONES_DESDE_LA_BASE,
} from '../billing/sesion-caducada.ts';
import { tipoDePlanDelReciboEstricto } from '../billing/tipo-plan-de-recibo.ts';
import { cobroPosDeSesionCaducada } from '../pos/cerrar-bizum-fallido.ts';
import { liberarCobroPosFallido } from '../pos/liberar-cobro-fallido.ts';
import { barrerCobrosSumup } from '../pos/cobro-sumup.ts';
import { resolverCobrosDatafonoColgados } from '../pos/barrido-datafono.ts';
import { pisAbandonadosConPlaza, plazaDePICancelado, plazaDeSesionCaducada, type PlazaADevolver } from '../billing/cupo-matricula-abandonado.ts';
import { detectarCadenaRotaVerifactu, type FilaCadenaVerifactu } from '../verifactu-cadena.ts';
import { averiasRecientes, cobradoConFacturaSiempre, HORAS_REINTENTO_FACTURA, recibosCobradosSinFactura, recibosConFacturaAutomaticaAusente, separarPorAjuste, type HistorialFacturaAutomatica, type ReciboCobrado } from '../facturas-sin-sellar.ts';
import { nifEmisorValido } from '../nif.ts';
import type { SupabaseClient } from '@supabase/supabase-js';

// Cuánto atrás se mira. Generoso a propósito: con el barrido cada 5 minutos
// sobra, pero si Vercel se queda sin desplegar unas horas —ya ha pasado— o
// Inngest se atasca, al volver hay que recuperar lo de ese hueco, no solo lo
// último. No más: pasado un día, un cobro sin entregar ya no es un retraso
// recuperable sin mirarlo a mano.
const VENTANA_HORAS = 12;

// Techo defensivo del autopaginado. 2.000 sesiones en 12 h cubre con holgura al
// estudio más activo que quepa imaginar; no es el límite de trabajo —para eso
// está el `for await`—, es el freno para que un filtro roto no deje el barrido
// girando sobre miles de páginas. Si se alcanza, la suposición se ha roto y hay
// que enterarse: se avisa y se sigue, nunca se corta en silencio.
const TECHO_SESIONES = 2000;

// Todas las sesiones de la ventana, no solo las primeras 100.
//
// ⚠️ Antes esto era un `.list({ limit: 100 })` a secas del que se leía `.data`.
// Stripe devuelve de MÁS RECIENTE A MÁS ANTIGUA, así que al pasar de 100 lo que
// se caía eran las más viejas — exactamente las que llevan más tiempo sin
// entregar— y, como la ventana es deslizante, una sesión atascada que se salía
// del top-100 no volvía nunca: dinero cobrado y no entregado, sin error y sin
// rastro. El `for await` autopagina (Stripe pide de 100 en 100 por debajo);
// mismo patrón que ya se usaba bien en `app/api/interno/facturacion`.
async function listarSesionesVentana(
  stripe: Stripe,
  cuenta: string,
  desde: number,
): Promise<Stripe.Checkout.Session[]> {
  const todas: Stripe.Checkout.Session[] = [];
  for await (const s of stripe.checkout.sessions.list(
    { created: { gte: desde }, limit: 100 },
    { stripeAccount: cuenta },
  )) {
    todas.push(s);
    if (todas.length >= TECHO_SESIONES) {
      Sentry.captureMessage('[conciliador] techo de paginado alcanzado: puede quedar dinero sin conciliar', {
        level: 'error',
        tags: { area: 'cobros', tipo: 'techo-paginado' },
        extra: { cuenta, techo: TECHO_SESIONES, ventanaHoras: VENTANA_HORAS },
      });
      break;
    }
  }
  return todas;
}

// El checkout embebido del widget (Modo B) cobra con un PaymentIntent DIRECTO,
// sin Checkout Session: el listado de arriba no lo ve, así que se listan
// aparte. Este listado es más ruidoso que el de sesiones — entran TODOS los PI
// de la cuenta: los abandonados del propio widget (cada POST al endpoint crea
// uno en `requires_payment_method` aunque la socia cierre la pestaña), los
// nacidos de Checkout Session, POS y SEPA. El filtro real (status + origen de
// metadata) es client-side, en el módulo puro. Mismo techo defensivo que las
// sesiones, con tag PROPIO: si salta, hay que saber cuál de los dos listados
// se rompió.
const TECHO_PIS = 2000;

async function listarPIsVentana(
  stripe: Stripe,
  cuenta: string,
  desde: number,
): Promise<Stripe.PaymentIntent[]> {
  const todos: Stripe.PaymentIntent[] = [];
  for await (const pi of stripe.paymentIntents.list(
    { created: { gte: desde }, limit: 100 },
    { stripeAccount: cuenta },
  )) {
    todos.push(pi);
    if (todos.length >= TECHO_PIS) {
      Sentry.captureMessage('[conciliador] techo de paginado de PaymentIntents alcanzado: puede quedar dinero sin conciliar', {
        level: 'error',
        tags: { area: 'cobros', tipo: 'techo-paginado-pi' },
        extra: { cuenta, techo: TECHO_PIS },
      });
      break;
    }
  }
  return todos;
}

// Detecta qué está cobrado y sin entregar en una ventana dada. NO entrega nada.
//
// Separar "detectar" de "entregar" es lo que permite que el barrido que RECUPERA
// (12 h) y la vigilancia que solo AVISA (72 h) usen exactamente el mismo criterio
// sin poder divergir nunca. Si fueran dos consultas parecidas escritas aparte,
// bastaría con tocar una para que la vigilancia dejara de ver justo lo que el
// otro se deja.
async function detectarPendientes(
  admin: SupabaseClient,
  stripe: Stripe,
  studio: { id: string; stripe_account_id: string },
  ventanaHoras: number,
): Promise<{
  pendientes: Pendiente[];
  sesionPorId: Map<string, Stripe.Checkout.Session>;
  piPorId: Map<string, Stripe.PaymentIntent>;
}> {
  const desde = Math.floor(Date.now() / 1000) - ventanaHoras * 3600;

  const todas = await listarSesionesVentana(stripe, studio.stripe_account_id, desde);
  const pis = await listarPIsVentana(stripe, studio.stripe_account_id, desde);

  const sesiones: SesionCobrada[] = todas.map(s => ({
    id: s.id,
    status: s.status,
    paymentStatus: s.payment_status,
    metadata: s.metadata,
  }));
  const cobrosPI: CobroPI[] = pis.map(pi => ({
    id: pi.id,
    status: pi.status,
    metadata: pi.metadata,
  }));

  // Qué está ya hecho, en DOS consultas y no una por sesión: los recibos que ya
  // constan cobrados, y los `rec-web-…` que ya existen (una compra de plan
  // entregada deja ese recibo, con id derivado de la sesión o del PI).
  const idsRecibo = sesiones.map(s => s.metadata?.reciboId).filter((x): x is string => !!x);
  const idsWeb = sesiones.map(s => idsDe(s.id).reciboId);
  // ⚠️ Los `rec-web-…` esperados de los PI van a ESTA consulta (existencia,
  // sin filtro de estado), nunca a la de COBRADO: un recibo DEVUELTO debe
  // seguir dedupeando — reentregarlo re-ejecutaría la renovación de una
  // compra ya devuelta.
  //
  // Y SOLO de los PI que clasifican como candidatos Modo B (el mismo
  // clasificador puro que decide qué entregar, una sola fuente de la regla):
  // meter un id por CADA PI de la ventana —abandonos, POS, SEPA, los nacidos
  // de sesiones, que son la mayoría— inflaría el `.in()` hasta poder tumbar
  // la consulta, y como su error se descarta (patrón heredado de la vía de
  // sesiones), el dedupe colapsaría a vacío y se reintentaría la entrega
  // entera cada 5 min: el dinero lo salva el 23505, pero el email de recibo
  // se reenviaría a cada socia en cada pasada.
  const candidatosPI = cobrosPI.filter(pi => queEntregarPI(pi, studio.id) !== null);
  const idsWebPI = candidatosPI.map(pi => idsDe(pi.id).reciboId);

  const recibosCobrados = new Set<string>();
  if (idsRecibo.length) {
    const { data } = await admin
      .from('recibos').select('id').eq('studio_id', studio.id)
      .in('id', idsRecibo).eq('estado', 'COBRADO');
    for (const r of data ?? []) recibosCobrados.add((r as { id: string }).id);
  }

  const sesionesEntregadas = new Set<string>();
  const pisEntregados = new Set<string>();
  if (idsWeb.length || idsWebPI.length) {
    const { data } = await admin
      .from('recibos').select('id').eq('studio_id', studio.id).in('id', [...idsWeb, ...idsWebPI]);
    const existentes = new Set((data ?? []).map(r => (r as { id: string }).id));
    for (const s of sesiones) {
      if (existentes.has(idsDe(s.id).reciboId)) sesionesEntregadas.add(s.id);
    }
    for (const pi of candidatosPI) {
      if (existentes.has(idsDe(pi.id).reciboId)) pisEntregados.add(pi.id);
    }
  }

  const pendientes = [
    ...pendientesDeEntregar(sesiones, studio.id, { recibosCobrados, sesionesEntregadas }),
    ...pendientesDeEntregarPI(cobrosPI, studio.id, pisEntregados),
  ];
  return {
    pendientes,
    sesionPorId: new Map(todas.map(s => [s.id, s])),
    piPorId: new Map(pis.map(pi => [pi.id, pi])),
  };
}

// Las sesiones de TARJETA REGALO pagadas de la ventana: `activarRegaloDesdeSesion` es idempotente por sesión
// (si la tarjeta ya existe y su correo salió, no hace nada), así que repetirla es seguro. Import dinámico: ese módulo
// usa el alias `@/` y este fichero se carga también desde `node --test`.
async function rescatarRegalos(
  admin: SupabaseClient, stripe: Stripe, studio: { id: string; stripe_account_id: string }, sesiones: Stripe.Checkout.Session[],
): Promise<void> {
  const regalos = sesiones.filter(s => s.metadata?.origen === 'regalo' && s.status === 'complete' && s.payment_status === 'paid');
  if (regalos.length === 0) return;
  const { activarRegaloDesdeSesion } = await import('../regalo/stripe');
  for (const s of regalos) {
    const r = await activarRegaloDesdeSesion(admin, s, studio.id, stripe, studio.stripe_account_id);
    if (!r.ok) {
      Sentry.captureMessage('[conciliador] no se pudo crear la tarjeta regalo de una sesión pagada', {
        level: 'error', tags: { area: 'cobros', tipo: 'regalo-rescate' },
        extra: { sessionId: s.id, studioId: studio.id, motivo: r.motivo, detalle: r.detalle },
      });
    }
  }
}

/** Exportada para la prueba del webhook perdido. */
export async function conciliarEstudio(
  admin: SupabaseClient,
  stripe: Stripe,
  studio: { id: string; stripe_account_id: string },
): Promise<number> {
  const { pendientes, sesionPorId, piPorId } = await detectarPendientes(admin, stripe, studio, VENTANA_HORAS);
  // Calculado DESPUÉS del listado, así que es igual o posterior a su inicio real:
  // lo que empieza a partir de aquí seguro que está listado.
  const inicioListado = Math.floor(Date.now() / 1000) - VENTANA_HORAS * 3600;
  for (const p of pendientes) {
    await entregar(admin, stripe, studio.stripe_account_id, p, sesionPorId.get(p.sesionId), piPorId.get(p.sesionId));
  }
  // Tarjetas regalo cobradas y sin acuñar (el webhook ya respondió 200 y no reintenta). Su fallo no corta nada.
  await rescatarRegalos(admin, stripe, studio, [...sesionPorId.values()]).catch((e) => {
    Sentry.captureException(e instanceof Error ? e : new Error('rescate de tarjetas regalo'), {
      level: 'warning', tags: { area: 'cobros', tipo: 'regalo-rescate' }, extra: { studioId: studio.id },
    });
  });
  await devolverPlazasDeMatricula(admin, stripe, studio, [...sesionPorId.values()], [...piPorId.values()]);
  await soltarCobrosPosCaducados(admin, studio, [...sesionPorId.values()]);
  await soltarSesionesCaducadasDeRecibos(admin, studio, [...sesionPorId.values()]);
  // Datáfono de Stripe: lo que nadie terminó de mirar (cobrado sin cerrar,
  // rechazado o abandonado). Su fallo no corta lo que viene detrás.
  await resolverCobrosDatafonoColgados(admin, stripe, studio, [...piPorId.values()]).catch((e) => {
    console.error('[conciliador] cobros del datáfono colgados', studio.id, e instanceof Error ? e.message : e);
    Sentry.captureException(e instanceof Error ? e : new Error('cobros del datáfono colgados'), {
      level: 'warning', tags: { area: 'cobros', tipo: 'datafono-colgado' }, extra: { studioId: studio.id },
    });
  });
  await resolverCobrosConMetodoGuardadoColgados(admin, stripe, studio, [...piPorId.values()], inicioListado);
  // Los pagos de clase sin desenlace (P06): reservar o compensar los pagados, cancelar
  // los abandonados. Su fallo no corta nada.
  await barrerPagosDeClase(admin, stripe, studio, piPorId).catch((e) => {
    Sentry.captureException(e instanceof Error ? e : new Error('barrido de pagos de clase'), {
      level: 'warning', tags: { area: 'cobros', tipo: 'barrido-pagos-clase' }, extra: { studioId: studio.id },
    });
  });
  return pendientes.length;
}

// Cobros con tarjeta o domiciliación guardada que se quedaron «en marcha»
// (`recibos.cobro_off_session_clave`): el proceso que cobraba murió, o Stripe no
// contestó y nadie volvió a entrar. Mientras la marca siga puesta ninguna puerta a
// mano cobra el recibo, así que alguien tiene que resolverla, y nunca a ciegas:
// se mira qué hizo Stripe con ese intento (lib/billing/cobro-off-session-marca.ts).
// Solo las que pasan de `MINUTOS_HUERFANA`: antes, quien llamó (o su reintento)
// aún puede estar resolviéndola. Usa el listado de PaymentIntents que este barrido
// ya hace; solo pregunta aparte por un intento que quede fuera de esa ventana.
async function resolverCobrosConMetodoGuardadoColgados(
  admin: SupabaseClient,
  stripe: Stripe,
  studio: { id: string; stripe_account_id: string },
  pisListados: Stripe.PaymentIntent[],
  inicioListado: number,
): Promise<void> {
  const limite = new Date(Date.now() - MINUTOS_HUERFANA * 60_000).toISOString();
  const { data: colgados, error } = await admin.from('recibos')
    .select('id, estado, cobro_off_session_clave, cobro_off_session_desde')
    .eq('studio_id', studio.id).not('cobro_off_session_clave', 'is', null)
    .lt('cobro_off_session_desde', limite)
    .limit(100);
  if (error) {
    Sentry.captureMessage('[conciliador] no se pudieron leer los cobros con tarjeta guardada colgados', {
      level: 'error', tags: { area: 'cobros', tipo: 'cobro-en-marcha' }, extra: { studioId: studio.id, error: error.message },
    });
    return;
  }
  // Con el techo alcanzado el listado puede no tener los más viejos: se pregunta aparte.
  const listadoCompleto = pisListados.length < TECHO_PIS;
  const ahora = new Date();
  for (const r of (colgados ?? []) as { id: string; estado: string; cobro_off_session_clave: string; cobro_off_session_desde: string }[]) {
    const marca = { clave: r.cobro_off_session_clave, desde: r.cobro_off_session_desde };
    const viejaDeUnDia = ahora.getTime() - new Date(marca.desde).getTime() > 24 * 3600_000;
    try {
      const ventana = ventanaDelIntento(marca.desde);
      let pis: Stripe.PaymentIntent[] = pisListados;
      if (!listadoCompleto || ventana.gte < inicioListado) {
        pis = [];
        for await (const pi of stripe.paymentIntents.list(
          { created: { gte: ventana.gte, lte: ventana.lte }, limit: 100 },
          { stripeAccount: studio.stripe_account_id },
        )) {
          pis.push(pi);
          if (pis.length >= TECHO_PIS) throw new Error('techo de paginado en la ventana de un intento');
        }
      }
      const decision = decidirMarcaHuerfana({ id: r.id, estado: r.estado, desde: marca.desde }, pis, ahora);
      switch (decision.tipo) {
        case 'ESPERAR':
          break;
        case 'SOLTAR':
          await soltarMarcaCobroOffSession(admin, { studioId: studio.id, reciboId: r.id, marca });
          break;
        case 'COBRADO': {
          // El cargo entró y nadie cerró el recibo: se cierra (y se quita la marca)
          // por el dueño único, como haría el webhook que no llegó.
          const res = await confirmarCobroExitoso({
            admin, reciboId: r.id, studioId: studio.id, metodo: decision.metodo,
            paymentIntentId: decision.paymentIntentId, fuente: 'conciliador',
          });
          if (!res.ok) throw new Error(`no se pudo cerrar el recibo de un cargo cobrado: ${res.error}`);
          break;
        }
        case 'POR_CONFIRMAR': {
          // Si no se puede escribir, la marca se queda y lo intenta el siguiente barrido.
          const r2 = await marcarPendienteConfirmar(admin, {
            studioId: studio.id, reciboId: r.id, clave: marca.clave, paymentIntentId: decision.paymentIntentId, ahoraISO: ahora.toISOString(),
          });
          if (r2.ok && r2.nuevo) await avisarPagoPorConfirmar(admin, { studioId: studio.id, reciboId: r.id });
          break;
        }
        case 'ADEUDO_EN_CURSO': {
          const res = await marcarAdeudoEnCurso(admin, { studioId: studio.id, reciboId: r.id, paymentIntentId: decision.paymentIntentId });
          if (res.error) throw new Error(`no se pudo marcar en curso un adeudo en vuelo: ${res.error}`);
          break;
        }
        case 'MANTENER':
          // Dos cargos del mismo intento no deberían existir: hay que mirarlo ya.
          if (decision.motivo === 'VARIOS_CARGOS' || viejaDeUnDia) {
            Sentry.captureMessage('[conciliador] cobro con tarjeta guardada colgado que no se puede resolver solo', {
              level: decision.motivo === 'VARIOS_CARGOS' ? 'error' : 'warning', tags: { area: 'cobros', tipo: 'cobro-en-marcha' },
              extra: { studioId: studio.id, reciboId: r.id, motivo: decision.motivo, desde: marca.desde },
            });
          }
          break;
      }
    } catch (e) {
      // Sin respuesta de Stripe (o sin poder escribir) la marca se queda: el
      // siguiente barrido lo vuelve a intentar. Se avisa si ya lleva un día.
      if (viejaDeUnDia) {
        Sentry.captureException(e instanceof Error ? e : new Error('cobro con tarjeta guardada colgado'), {
          level: 'warning', tags: { area: 'cobros', tipo: 'cobro-en-marcha' },
          extra: { studioId: studio.id, reciboId: r.id, desde: marca.desde },
        });
      } else {
        console.error('[conciliador] cobro con tarjeta guardada colgado sin resolver', r.id, e);
      }
    }
  }
}

// Pagos online de RECIBOS que caducaron sin pagarse (`recibos.checkout_session_id`
// apuntando a una sesión `expired`): con la columna puesta, el recibo no lo cobra el
// cobro diario, ni lo adopta el cron de renovaciones, ni entra en la remesa. Una
// deuda (cuota, reintento armado) vuelve a su cobro; la renovación de un bono que
// ella pidió, no. Ver lib/billing/sesion-caducada.ts. Corre en el barrido horario
// (sesiones de 12 h, como las que se expiran a mano) y en la vigilancia diaria (72 h:
// las del enlace de pago caducan a las 24 h, fuera de la ventana de 12 h).
// Idempotente: compare-and-set sobre esa sesión.
async function soltarSesionesCaducadasDeRecibos(
  admin: SupabaseClient,
  studio: { id: string; stripe_account_id: string },
  sesiones: Stripe.Checkout.Session[],
): Promise<void> {
  for (const { sesionId, reciboId } of sesionesCaducadasDeRecibos(sesiones, studio.id)) {
    try {
      const r = await resolverSesionCaducada(
        admin, { studioId: studio.id, reciboId, sesionId },
        recibo => tipoDePlanDelReciboEstricto(admin, recibo),
      );
      if (r === 'error') throw new Error('no se pudo leer o soltar el recibo');
    } catch (e) {
      // Se reintenta sola: en el listado de las próximas pasadas y, pasada su
      // ventana, en el barrido desde la base de la vigilancia diaria.
      Sentry.captureException(e instanceof Error ? e : new Error('sesión caducada de un recibo'), {
        level: 'warning', tags: { area: 'cobros', tipo: 'sesion-caducada' },
        extra: { studioId: studio.id, reciboId, sesionId },
      });
    }
  }
}

// Lo mismo, pero partiendo de la BASE DE DATOS (solo la vigilancia diaria): los
// recibos que siguen apuntando a una sesión que el listado ya no ve (más vieja que
// su ventana, o con las pasadas falladas). Primero se decide con la base —una
// renovación que se mantiene no gasta ninguna llamada a Stripe—, y solo lo que se
// soltaría se le pregunta a Stripe, con un tope por pasada
// (`TOPE_SESIONES_DESDE_LA_BASE`). Lo que no entra hoy, entra mañana. Sin cron nuevo.
async function soltarSesionesCaducadasDesdeLaBase(
  admin: SupabaseClient,
  stripe: Stripe,
  studio: { id: string; stripe_account_id: string },
  yaListadas: Set<string>,
): Promise<void> {
  const { data: filas, error } = await admin.from('recibos')
    .select('id, checkout_session_id')
    .eq('studio_id', studio.id)
    .in('estado', ['PENDIENTE', 'FALLIDO'])
    .not('checkout_session_id', 'is', null)
    .order('id')
    .limit(500);
  if (error) {
    Sentry.captureMessage('[conciliador] no se pudieron leer los recibos con sesión de pago guardada', {
      level: 'warning', tags: { area: 'cobros', tipo: 'sesion-caducada' }, extra: { studioId: studio.id, error: error.message },
    });
    return;
  }
  let preguntas = 0;
  for (const fila of (filas ?? []) as { id: string; checkout_session_id: string }[]) {
    const p = { studioId: studio.id, reciboId: fila.id, sesionId: fila.checkout_session_id };
    // La del listado ya la resolvió `soltarSesionesCaducadasDeRecibos`.
    if (yaListadas.has(p.sesionId)) continue;
    try {
      const destino = await decidirSesionCaducada(admin, p, recibo => tipoDePlanDelReciboEstricto(admin, recibo));
      if (destino === 'error') throw new Error('no se pudo leer el recibo o su plan');
      if (destino !== 'soltar') continue;
      if (preguntas >= TOPE_SESIONES_DESDE_LA_BASE) break;
      preguntas++;
      let sesion: Stripe.Checkout.Session | null = null;
      let errSesion: unknown = null;
      try {
        sesion = await stripe.checkout.sessions.retrieve(p.sesionId, undefined, { stripeAccount: studio.stripe_account_id });
      } catch (e) {
        errSesion = e;
      }
      // Solo se suelta una sesión que ya no se puede pagar (caducada, o que no
      // existe en esa cuenta). Abierta o pagada, se deja: la cierra su cobro.
      if (estadoDeSesionGuardada(sesion, errSesion) !== 'caducada') continue;
      const r = await soltarSesionCaducada(admin, p);
      if (r === 'error') throw new Error('no se pudo soltar la sesión del recibo');
    } catch (e) {
      Sentry.captureException(e instanceof Error ? e : new Error('sesión caducada de un recibo (base)'), {
        level: 'warning', tags: { area: 'cobros', tipo: 'sesion-caducada' }, extra: { ...p },
      });
    }
  }
}

// QR de Bizum del mostrador caducados sin pagar: se anula la venta (devuelve
// stock y plaza de matrícula) o se suelta el recibo. Ver
// `cobroPosDeSesionCaducada`. Los QR duran 30 min, así que la ventana de 12 h
// los ve de sobra. Idempotente: `fallar_pago_venta_pos` solo toca ventas en
// PENDIENTE_PAGO, y el recibo va acotado a su sesión o su PI.
async function soltarCobrosPosCaducados(
  admin: SupabaseClient,
  studio: { id: string; stripe_account_id: string },
  sesiones: Stripe.Checkout.Session[],
): Promise<void> {
  for (const s of sesiones) {
    const cobro = cobroPosDeSesionCaducada(s);
    if (!cobro) continue;
    // La metadata solo CONFIRMA el estudio; la autoridad es la cuenta listada.
    if (s.metadata?.studioId && s.metadata.studioId !== studio.id) continue;
    await liberarCobroPosFallido(admin, {
      studioId: studio.id, ...cobro, motivo: 'El enlace de pago caducó sin completarse',
    });
  }
}

// Plazas de «matrícula gratis para las N primeras» de compras que ya no pueden
// cobrarse. Vive aquí y no solo en el webhook porque en producción el endpoint
// no está suscrito a `checkout.session.expired` ni a `payment_intent.canceled`
// (21-sep-2026): sin esto, la plaza de un checkout abandonado no volvía nunca.
// La regla —y por qué un RECHAZO no cuenta— está en
// lib/billing/cupo-matricula-abandonado.ts.
//
// Corre en el barrido horario (12 h: ve los PI abandonados del Modo B, que se
// cancelan a las 2 h) y en la vigilancia diaria (72 h: ve las Checkout Sessions
// del Modo A, que caducan a las 24 h, fuera de la ventana de 12 h). Repetirse
// es gratis: la devolución es idempotente por clave, también frente al webhook.
async function devolverPlazasDeMatricula(
  admin: SupabaseClient,
  stripe: Stripe,
  studio: { id: string; stripe_account_id: string },
  sesiones: Stripe.Checkout.Session[],
  pis: Stripe.PaymentIntent[],
): Promise<void> {
  // La metadata solo CONFIRMA el estudio; la autoridad es la cuenta de la que
  // se ha listado (mismo criterio que `queEntregar`).
  const deEsteEstudio = (md: Stripe.Metadata | null | undefined) => !md?.studioId || md.studioId === studio.id;
  const aDevolver: PlazaADevolver[] = [];

  for (const s of sesiones) {
    const plaza = plazaDeSesionCaducada(s);
    if (plaza && deEsteEstudio(s.metadata)) aDevolver.push(plaza);
  }
  for (const pi of pis) {
    const plaza = plazaDePICancelado(pi);
    if (plaza && deEsteEstudio(pi.metadata)) aDevolver.push(plaza);
  }

  // Los abandonados se cancelan primero. La plaza vuelve SOLO si Stripe
  // responde `canceled`: si la socia está pagando justo ahora, Stripe se niega
  // a cancelar un PI cobrado o en curso, y la plaza se queda gastada — bien
  // gastada.
  for (const pi of pisAbandonadosConPlaza(pis, Math.floor(Date.now() / 1000))) {
    if (!deEsteEstudio(pi.metadata)) continue;
    try {
      const cancelado = await stripe.paymentIntents.cancel(
        pi.id,
        { cancellation_reason: 'abandoned' },
        { stripeAccount: studio.stripe_account_id, idempotencyKey: `cupo-matricula-abandono-${pi.id}` },
      );
      const plaza = plazaDePICancelado(cancelado);
      if (plaza) aDevolver.push(plaza);
    } catch (e) {
      // Lo normal es que lo haya pagado entre el listado y aquí. Nada que
      // devolver; se deja rastro solo si no es eso.
      if ((e as { code?: string }).code !== 'payment_intent_unexpected_state') {
        Sentry.captureException(e instanceof Error ? e : new Error('cancelar PI abandonado'), {
          level: 'warning', tags: { area: 'cobros', tipo: 'cupo-matricula' },
          extra: { studioId: studio.id, paymentIntentId: pi.id },
        });
      }
    }
  }

  for (const plaza of aDevolver) {
    // Un fallo no deja nada anotado (la RPC es atómica): la próxima pasada lo
    // vuelve a intentar. No corta las demás devoluciones de este estudio.
    try {
      await liberarCupoMatriculaUnaVez(admin, plaza.clave, plaza.planId, studio.id);
    } catch (e) {
      Sentry.captureException(e instanceof Error ? e : new Error('liberar cupo matrícula'), {
        level: 'warning', tags: { area: 'cobros', tipo: 'cupo-matricula' },
        extra: { studioId: studio.id, clave: plaza.clave, planId: plaza.planId },
      });
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// I-3 · Vigilancia: lo que se le ESCAPÓ al barrido de recuperación.
//
// `VENTANA_HORAS` (12) es un límite duro y hasta ahora era mudo: un cobro sin
// entregar que se pasaba de esa ventana salía del alcance del conciliador y
// desaparecía del sistema — sin error, sin aviso y sin ninguna tarea pendiente
// que lo recordara. El comentario de la ventana ya decía que pasado un día "ya
// no es un retraso recuperable sin mirarlo a mano"; el problema era que **nada
// ni nadie avisaba de que había algo que mirar**.
//
// Esto NO entrega. A propósito: si un cobro lleva más de 12 h sin entregarse, la
// causa no es un retraso —eso ya lo cubre el barrido de 5 min— sino algo
// estructural (el webhook rechazando por cuenta/metadata que no cuadran, una
// cuenta Connect mal configurada). Entregarlo en silencio taparía justo la señal
// que hace falta para arreglar la causa. Entregar es barato de añadir el día que
// se decida; recuperar una señal que nunca se emitió, no.
// ─────────────────────────────────────────────────────────────────────────────
const VENTANA_VIGILANCIA_HORAS = 72;

async function vigilarEstudio(
  admin: SupabaseClient,
  stripe: Stripe,
  studio: { id: string; stripe_account_id: string },
): Promise<number> {
  const { pendientes, sesionPorId, piPorId } = await detectarPendientes(admin, stripe, studio, VENTANA_VIGILANCIA_HORAS);
  await devolverPlazasDeMatricula(admin, stripe, studio, [...sesionPorId.values()], [...piPorId.values()]);
  await soltarSesionesCaducadasDeRecibos(admin, studio, [...sesionPorId.values()]);
  await soltarSesionesCaducadasDesdeLaBase(admin, stripe, studio, new Set(sesionPorId.keys()));

  // Solo lo que ya está FUERA del alcance del barrido de recuperación. Lo más
  // reciente que 12 h no es un problema todavía: el otro cron lo cogerá en su
  // próximo tic, y avisar de ello sería ruido diario garantizado.
  const limite = Math.floor(Date.now() / 1000) - VENTANA_HORAS * 3600;
  const creadoDe = (p: Pendiente): number | undefined =>
    sesionPorId.get(p.sesionId)?.created ?? piPorId.get(p.sesionId)?.created;
  const escapados = pendientes.filter(p => {
    const creado = creadoDe(p);
    return creado !== undefined && creado < limite;
  });

  for (const p of escapados) {
    const creado = creadoDe(p);
    Sentry.captureMessage('[conciliador] cobro sin entregar FUERA de la ventana de recuperación', {
      level: 'error',
      tags: { area: 'cobros', tipo: 'fuera-de-ventana' },
      extra: {
        studioId: studio.id,
        sesionId: p.sesionId,
        tipo: p.tipo,
        creadoEn: creado ? new Date(creado * 1000).toISOString() : null,
        horasSinEntregar: creado ? Math.round((Date.now() / 1000 - creado) / 3600) : null,
        queHacer: 'El conciliador ya NO lo va a recuperar solo. Revisar por qué el webhook no lo entregó y entregarlo a mano.',
      },
    });
    // Sentry lo ve quien mantiene Tentare; el estudio, que es quien tiene el dinero, por aquí.
    const sesion = sesionPorId.get(p.sesionId);
    await avisarCobroEscapado(admin, p, sesion?.amount_total ?? piPorId.get(p.sesionId)?.amount_received ?? null, {},
      typeof sesion?.payment_intent === 'string' ? sesion.payment_intent : null);
  }
  await avisarRegalosEscapados(admin, studio.id, [...sesionPorId.values()], limite);
  return escapados.length;
}

// Roturas HISTÓRICAS ya diagnosticadas y documentadas: la condición es
// permanente (una factura emitida NO se reescribe, ver `queHacer` de abajo), así
// que avisar de ellas cada día solo entierra la alerta que sí importaría.
//
// `studio-1` / seq 4 (`A-2026-0028`): la migración
// `supabase/migrations/20260729152338_facturas_numeracion_atomica.sql` reparó un
// duplicado real de numeración renumerando `fac-auto-1783688865320-feepl` de la
// seq 3 a la 4, pero NO reenlazó su `verifactu_prev_hash` — que sigue apuntando
// a la "anterior" que tenía antes del renumerado. Por eso hoy en producción las
// facturas seq 3 y seq 4 de `studio-1` comparten `prev_hash`. Son facturas de
// SIEMBRA, jamás transmitidas a la AEAT, y el renumerado fue deliberado.
//
// Esta lista es una EXENCIÓN NOMINAL, no un silenciador: cualquier otra rotura
// —de otro estudio, u otra seq de este mismo— sigue disparando el aviso.
const ROTURAS_VERIFACTU_CONOCIDAS: ReadonlySet<string> = new Set([
  'studio-1:4', // A-2026-0028, renumerado de la migración 20260729152338
]);

// Auditoría 22ª pasada (3-sep-2026), P-3. `reservar_numero_factura` reserva
// numero_completo/verifactu_seq/verifactu_prev_hash bajo un advisory lock POR
// ESTUDIO (lib/billing/sellar-factura-server.ts), así que la secuencia y su
// cadena de huellas son por studio_id, no globales — de ahí agrupar así, no
// con un solo LAG() sobre toda la tabla (mezclaría estudios distintos).
//
// Bifurcación real encontrada en producción durante la auditoría: dos sellados
// CONCURRENTES de la misma acción del panel escribieron dos facturas con el
// mismo verifactu_prev_hash (la misma "anterior"), y una de las dos rompe la
// cadena para siempre — una factura emitida no se reescribe. El bug de
// concurrencia parece cerrado (nada roto desde el 10-jul; D-2 cerró además el
// caso adyacente de las facturas legacy sin seq), pero hasta ahora NADA
// comprobaba si volvía a pasar: se encontró con una consulta SQL manual, no
// con ninguna alerta.
//
// 30-sep-2026: la cadena se lee de `verifactu_registros`, no de `facturas`. Un
// registro de subsanación o de anulación ocupa su propia posición (`seq`) y la
// factura siguiente se encadena detrás de él; leyendo solo `facturas`, cada
// subsanación parecería una bifurcación. Las RESERVADAS (huella aún sin
// calcular) no cuentan: son un sellado en curso, no una rotura.
export async function vigilarCadenaVerifactu(admin: SupabaseClient): Promise<number> {
  const { data: registros } = await fetchAllRows<{ studio_id: string; seq: number; num_serie: string; huella: string; huella_anterior: string }>(
    '(global)', 'verifactu_registros',
    (from, to) => admin
      .from('verifactu_registros')
      .select('studio_id, seq, num_serie, huella, huella_anterior')
      .neq('estado', 'RESERVADO')
      .order('studio_id', { ascending: true })
      .order('seq', { ascending: true })
      .range(from, to),
  );
  const filas: FilaCadenaVerifactu[] = (registros ?? []).map(r => ({
    studio_id: r.studio_id, verifactu_seq: Number(r.seq), numero_completo: r.num_serie,
    verifactu_hash: r.huella, verifactu_prev_hash: r.huella_anterior,
  }));
  // El filtro se aplica AQUÍ y no dentro de `detectarCadenaRotaVerifactu`: esa
  // función es pura, está testeada (lib/verifactu-cadena.test.ts) y debe seguir
  // diciendo la verdad sobre el estado real de la cadena. Lo que se exime es el
  // AVISO, no el hecho.
  const roturas = detectarCadenaRotaVerifactu(filas)
    .filter(r => !ROTURAS_VERIFACTU_CONOCIDAS.has(`${r.studioId}:${r.seqRota}`));
  for (const r of roturas) {
    Sentry.captureMessage('[verifactu] cadena de facturación bifurcada', {
      level: 'error',
      tags: { area: 'facturacion', tipo: 'cadena-rota' },
      extra: {
        ...r,
        queHacer: 'Una factura emitida no se reescribe: documentar la incidencia para el asesor fiscal antes de VERIFACTU_ENTORNO=produccion.',
      },
    });
  }
  return roturas.length;
}

// Auditoría 26ª pasada, P-3. Mismo patrón que vigilarCadenaVerifactu: una
// query global (fetchAllRows, sin fan-out por estudio), sin escribir en BD,
// solo Sentry. NO sella nada ni amplía la ventana de
// `reintentarFacturasPendientesDeSellar` (72h, a propósito — ver su cabecera
// en lib/billing/confirmar-cobro.ts: sellar hoy una factura de hace semanas
// tiene implicación de trimestre fiscal, decisión de una persona). Esto solo
// cierra el agujero de que esos cobros históricos nunca tuvieron ninguna
// señal: 32 de 60 recibos COBRADO sin factura, medido en producción, todos
// de antes de que `entregarPlanComprado` empezara a sellar al entregar.
//
// `facturas.recibo_id` es la relación (no hay columna en `recibos` que
// apunte a la factura), así que la detección es un diff de dos consultas —
// mismo criterio que `detectarPendientes` en este mismo fichero, que ya
// compara sets en TS en vez de forzar un JOIN por PostgREST.
export async function vigilarRecibosCobradosSinFactura(admin: SupabaseClient): Promise<number> {
  const { data: cobrados } = await fetchAllRows<{ id: string; studio_id: string; fecha_cobro: string | null; metodo_cobro: string | null; factura_pendiente_sellar: boolean | null; cobrado_en: string | null }>(
    '(global)', 'recibos',
    (from, to) => admin
      .from('recibos').select('id, studio_id, fecha_cobro, metodo_cobro, factura_pendiente_sellar, cobrado_en').eq('estado', 'COBRADO').order('id').range(from, to),
  );
  const { data: facturadas } = await fetchAllRows<{ recibo_id: string | null }>(
    '(global)', 'facturas',
    (from, to) => admin
      .from('facturas').select('recibo_id').not('recibo_id', 'is', null).order('id').range(from, to),
  );
  const idsConFactura = new Set(facturadas.map(f => f.recibo_id as string));
  // Solo los estudios que emiten facturas (factura siempre, 2-oct-2026: todos
  // salvo el estado de sistema 'sin_facturas') y que tienen NIF: sin NIF no sale
  // ninguna, y eso no es avería, se lo dice a la propietaria su bandeja
  // («Falta el NIF del estudio»). Y solo cobros desde FACTURA_SIEMPRE_DESDE: antes
  // los diez estudios estaban en 'sin_facturas' y un cobro sin factura era lo normal.
  const { data: conFacturas } = await fetchAllRows<{ id: string; nif: string | null }>(
    '(global)', 'studios',
    (from, to) => admin.from('studios').select('id, nif').in('modo_facturacion', ['facturas', 'verifactu']).order('id').range(from, to),
  );
  const emiten = new Set(conFacturas.filter(s => nifEmisorValido(s.nif?.trim() ?? '')).map(s => s.id));

  const filas = cobrados
    .filter(r => emiten.has(r.studio_id))
    .map(r => ({ id: r.id, studioId: r.studio_id, fechaCobro: r.fecha_cobro, metodoCobro: r.metodo_cobro, facturaPendienteSellar: r.factura_pendiente_sellar, cobradoEn: r.cobrado_en }))
    .filter(cobradoConFacturaSiempre);
  // Dos preguntas distintas, dos cifras (C-3, 60ª pasada). Antes esta
  // vigilancia filtraba por `emiteFacturaAutomatica` y por eso NUNCA podía
  // avisar de un cobro en efectivo sin factura: 3 en producción, invisibles
  // dos pasadas seguidas.
  const sinFactura: ReciboCobrado[] = recibosCobradosSinFactura(filas, idsConFactura);
  // Lo que cuenta es el ajuste «Facturar automáticamente» AL COBRAR, no el de hoy.
  // Consultas tolerantes: sin las columnas (código desplegado antes que la
  // migración) no hay historial y todo sale como «no verificable».
  const { data: apagadosRows } = await fetchAllRows<{ id: string }>(
    '(global)', 'studios',
    (from, to) => admin.from('studios').select('id').eq('facturar_automatico', false).order('id').range(from, to),
  );
  const apagadosHoy = new Set(apagadosRows.map(s => s.id));
  const { data: historialRows } = await fetchAllRows<{ id: string; facturar_automatico_historial_desde: string | null; facturar_automatico_historial: HistorialFacturaAutomatica['cambios'] | null }>(
    '(global)', 'studios',
    (from, to) => admin.from('studios').select('id, facturar_automatico_historial_desde, facturar_automatico_historial').order('id').range(from, to),
  );
  const historiales = new Map(historialRows.map(s => [s.id, {
    desde: s.facturar_automatico_historial_desde,
    cambios: s.facturar_automatico_historial ?? [],
    activoHoy: !apagadosHoy.has(s.id),
  }]));
  const { averia, noVerificable, ajusteApagado } = separarPorAjuste(
    recibosConFacturaAutomaticaAusente(filas, idsConFactura), historiales,
  );
  if (sinFactura.length > 0) {
    const porEstudio: Record<string, number> = {};
    for (const r of sinFactura) porEstudio[r.studioId] = (porEstudio[r.studioId] ?? 0) + 1;
    Sentry.captureMessage('[conciliador] recibos COBRADO sin ninguna factura', {
      level: 'warning',
      tags: { area: 'facturacion', tipo: 'cobrado-sin-factura' },
      extra: {
        total: sinFactura.length,
        // Los que debían facturarse SOLOS y no lo hicieron: esto es avería de
        // software. El resto es efectivo, ajuste apagado al cobrar o anterior al
        // historial (no verificable): siguen siendo cobros sin factura.
        averiaFacturaAutomatica: averia.length,
        noVerificable: noVerificable.length,
        conAjusteApagadoAlCobrar: ajusteApagado.length,
        sinFacturaAutomaticaPorDecision: sinFactura.length - averia.length - noVerificable.length,
        porEstudio,
        queHacer: 'Sellar factura retroactiva es decisión humana (implicación de trimestre fiscal) — revisar caso a caso con el asesor fiscal, nunca desde un cron. `averiaFacturaAutomatica` > 0 sí es un fallo del producto.',
      },
    });
  }
  // Aviso aparte, de nivel error: una avería nueva no se diluye en el atasco
  // viejo que el aviso de arriba repite cada día (ver `averiasRecientes`).
  // Lo no verificable de un estudio que hoy lo tiene encendido, o que lo ha cambiado, sigue avisando:
  // no se calla una posible avería por no poder demostrarla.
  const posiblesAverias = [...averia, ...noVerificable.filter(r => !apagadosHoy.has(r.studioId) || (historiales.get(r.studioId)?.cambios.length ?? 0) > 0)];
  const sinVerificar = new Set(noVerificable.map(r => r.id));
  const recientes = averiasRecientes(posiblesAverias, new Date());
  if (recientes.length > 0) {
    Sentry.captureMessage('[conciliador] cobro reciente sin su factura automática', {
      level: 'error',
      tags: { area: 'facturacion', tipo: 'factura-automatica-averia' },
      extra: {
        total: recientes.length,
        recibos: recientes.map(r => ({ id: r.id, studioId: r.studioId, fechaCobro: r.fechaCobro, metodoCobro: r.metodoCobro ?? null, verificable: !sinVerificar.has(r.id) })),
        queHacer: `La factura debía emitirse sola y el reintento de ${HORAS_REINTENTO_FACTURA} h ya se rindió: con verificable=true es un fallo del producto; con verificable=false no consta cómo estaba el ajuste al cobrar. Mirar por qué no se selló (Veri*Factu, datos fiscales del estudio) antes de que salga del trimestre.`,
      },
    });
  }
  return sinFactura.length;
}

export const conciliarCobrosVigilancia = inngest.createFunction(
  // Una vez al día: no es un barrido de recuperación, es una red por debajo de
  // la red. Un tic diario no mueve la aguja del consumo (O-1) y cierra el
  // agujero de que un cobro perdido no deje rastro en ninguna parte.
  { id: 'conciliar-cobros-vigilancia', triggers: [{ cron: '20 7 * * *' }] },
  async ({ step }) => {
    // El primero y aparte: es un plazo de conservación, así que no puede depender de Stripe ni de que los demás pasos acaben.
    // Si falla, avisa y sigue.
    const intencionesViejas = await step.run('borrar-intenciones-de-pago-viejas', async () => {
      const admin = getSupabaseAdmin();
      if (!admin) return { skipped: 'sin service-role' };
      await borrarIntencionesViejas(admin);
      return { hecho: true };
    });

    const cobros = await step.run('vigilar', async () => {
      const key = process.env.STRIPE_SECRET_KEY;
      if (!key || key.startsWith('sk_test_XXXX')) return { skipped: 'stripe no configurado' };
      const admin = getSupabaseAdmin();
      if (!admin) return { skipped: 'sin service-role' };

      const { data: studios } = await fetchAllRows<{ id: string; stripe_account_id: string }>(
        '(global)', 'studios',
        (from, to) => admin
          .from('studios')
          .select('id, stripe_account_id')
          .not('stripe_account_id', 'is', null)
          .is('suspendido_en', null)
          .order('id').range(from, to),
      );
      if (!studios.length) return { escapados: 0 };

      const stripe = new Stripe(key, { apiVersion: '2026-06-24.dahlia' });
      let escapados = 0;
      for (const s of studios) {
        try {
          escapados += await vigilarEstudio(admin, stripe, s as { id: string; stripe_account_id: string });
        } catch (e) {
          Sentry.captureException(e instanceof Error ? e : new Error('vigilancia conciliador'), {
            level: 'error', tags: { area: 'cobros' }, extra: { studioId: (s as { id: string }).id },
          });
        }
      }
      return { estudios: studios.length, escapados };
    });

    // Auditoría 22ª pasada (3-sep-2026), P-3. La cadena Veri*Factu de un
    // estudio se descubrió bifurcada por una consulta SQL manual durante la
    // auditoría — nada la comprobaba antes. Paso aparte (no dentro de
    // `vigilar`): no depende de Stripe, así que no debe caer si falta la
    // clave, y un fallo aquí no debe tumbar la vigilancia de cobros de arriba
    // ni al revés. Mismo cron diario en vez de uno nuevo (Inngest cerca del
    // límite del plan free, ver cabecera del fichero).
    const facturacion = await step.run('vigilar-cadena-verifactu', async () => {
      const admin = getSupabaseAdmin();
      if (!admin) return { skipped: 'sin service-role' };
      return { rotas: await vigilarCadenaVerifactu(admin) };
    });

    // Auditoría 26ª pasada, P-3. Paso aparte por el mismo motivo que el de
    // arriba: no depende de Stripe, y un fallo aquí no debe tumbar los otros
    // dos pasos del mismo cron ni al revés.
    const facturasSinSellar = await step.run('vigilar-facturas-sin-sellar', async () => {
      const admin = getSupabaseAdmin();
      if (!admin) return { skipped: 'sin service-role' };
      return { sinFactura: await vigilarRecibosCobradosSinFactura(admin) };
    });

    // I-126: diferencias de cambio de plan que esperaban a otro cobro. Paso aparte: recorre todos los estudios, también
    // los que no tienen Stripe o están suspendidos.
    const vueltasDePlan = await step.run('vueltas-de-plan-pendientes', async () => {
      const admin = getSupabaseAdmin();
      if (!admin) return { skipped: 'sin service-role' };
      return reintentarVueltasPendientes(admin);
    });

    return { cobros, facturacion, facturasSinSellar, vueltasDePlan, intencionesViejas };
  },
);

// `sesion` y `pi` son excluyentes: un pendiente nace del listado de sesiones
// (Modo A) o del de PaymentIntents (Modo B, checkout embebido), nunca de los
// dos. Esto es una RED DE ENTREGA de lo comprado, no una réplica del webhook:
// igual que ya pasaba en Modo A, no se replica el guardado de tarjeta ni el
// consumo del código de descuento — una compra recuperada por aquí entrega el
// bono (y la plaza, en Modo B) pero no descuenta el uso del código.
async function entregar(
  admin: SupabaseClient,
  stripe: Stripe,
  cuenta: string,
  p: Pendiente,
  sesion: Stripe.Checkout.Session | undefined,
  pi: Stripe.PaymentIntent | undefined,
) {
  // Que este barrido tenga trabajo significa que el webhook NO hizo el suyo.
  // Entregar en silencio arreglaría a la socia y escondería la avería, que es
  // exactamente cómo se llegó a perder el primer cobro.
  Sentry.captureMessage('[conciliador] cobro sin entregar recuperado', {
    level: 'warning',
    tags: { area: 'cobros', tipo: 'conciliado' },
    extra: { sesionId: p.sesionId, studioId: p.studioId, tipo: p.tipo },
  });

  if (p.tipo === 'recibo') {
    // F-12/F-13 (rediseño de fondo): mismo punto único que usa el webhook —
    // marcar cobrado + renovar + sellar factura + notificar + email en un
    // solo sitio, ver lib/billing/confirmar-cobro.ts. Antes esto era una
    // copia casi literal del webhook que se quedaba atrás cada vez que el
    // webhook ganaba una pieza nueva (guardar el PaymentIntent, sellar
    // factura — las dos llegaron aquí tarde, F-13).
    const piId = typeof sesion?.payment_intent === 'string'
      ? sesion.payment_intent
      : sesion?.payment_intent?.id ?? null;
    // Auditoría 2026-09-16 (PAY-1): el webhook RECHAZA con 409 una sesión
    // pagada por MENOS de lo que vale el recibo — y aquí no se miraba. Como el
    // webhook responde 200 antes de procesar, ese 409 no encola reintento de
    // Stripe: una hora después este barrido daba por bueno lo que el webhook
    // había rechazado, marcaba COBRADO, renovaba y sellaba factura por el
    // importe del recibo. Gemelos divergentes otra vez (F-12/F-13), en la
    // única comprobación que el comentario de confirmar-cobro.ts da por
    // "propia del objeto vivo de Stripe" — que el conciliador también tiene.
    if (sesion) {
      const { data: reciboRow } = await admin
        .from('recibos').select('importe').eq('id', p.reciboId).eq('studio_id', p.studioId).maybeSingle();
      if (reciboRow) {
        const esperadoCentimos = Math.round(Number(reciboRow.importe) * 100);
        if (typeof sesion.amount_total !== 'number' || sesion.amount_total < esperadoCentimos) {
          Sentry.captureMessage('[conciliador] importe de checkout inferior al recibo: NO se entrega', {
            level: 'error', tags: { area: 'cobros', tipo: 'importe-insuficiente' },
            extra: { reciboId: p.reciboId, studioId: p.studioId, sesionId: p.sesionId, amountTotal: sesion.amount_total, esperadoCentimos },
          });
          return;
        }
      }
    }
    // Con qué se pagó DE VERDAD, igual que el webhook: una sesión que ofrece
    // Bizum la puede acabar pagando la socia con tarjeta, y al revés. Esto era
    // un 'TARJETA' a pelo — y el conciliador es el camino real en 4 de cada 6
    // cobros, así que el desglose por método del arqueo mentía justo en la
    // mayoría.
    const res = await confirmarCobroRecibo(admin, {
      studioId: p.studioId, reciboId: p.reciboId,
      metodoCobro: sesion ? await metodoRealDeSesion(stripe, sesion, cuenta) : 'TARJETA',
      paymentIntentId: piId, fuente: 'conciliador',
    });
    if (!res.ok) {
      // Un fallo de escritura se relanza, como siempre. Un recibo que no admite
      // este cobro (cobrado con otro cargo, reembolso en curso) ya lo reportó
      // `confirmarCobro`, y relanzar aquí cortaría cada hora el rescate de los
      // demás cobros de este estudio: el bucle de `conciliarEstudio` no aísla
      // un pendiente de otro.
      if (res.codigo === 'PERSISTENCIA') throw new Error(`conciliador/recibo ${p.reciboId}: ${res.error}`);
      if (res.codigo === 'NO_ENCONTRADO') {
        Sentry.captureMessage('[conciliador] cobro de un recibo que no existe en este estudio', {
          level: 'error', tags: { area: 'cobros', tipo: 'conciliado-fallido' },
          extra: { sesionId: p.sesionId, studioId: p.studioId, reciboId: p.reciboId },
        });
      }
      return;
    }

    // Auditoría 26ª pasada, P-2: mismo guardado de método que las dos ramas del
    // webhook (guardar-metodo-de-compra.ts) — el conciliador es el camino REAL
    // en 4 de cada 6 cobros (cabecera del fichero), y no guardarlo aquí deja a
    // la socia sin tarjeta guardada: la siguiente renovación automática nunca
    // vuelve a cobrar sola (lib/inngest/renovaciones.ts exige un método no
    // nulo para entrar al dunning).
    // ⚠️ PAY-3 (auditoría 2026-09-16), CORRECCIÓN de la nota anterior:
    // `sesion.metadata.socioId` NO viene "ya de confianza" para una sesión de
    // recibo — sale de `recibo.socio_id` sin JWT (pagar por enlace nunca exige
    // sesión), y guardarlo sin más deja la tarjeta de CUALQUIERA que conozca
    // el reciboId como método de la titular. Mismo guard que ahora usa Modo A
    // en el webhook: solo demostrada con la marca explícita del checkout.
    const pagadorVerificado = sesion?.metadata?.pagadorVerificado === '1';
    if (sesion?.metadata?.socioId && typeof sesion.customer === 'string') {
      const resMetodo = await guardarMetodoDeCompra(admin, stripe, {
        studioId: p.studioId, socioId: sesion.metadata.socioId, customerId: sesion.customer,
        stripeAccount: cuenta, paymentIntentId: piId, exigirIdentidadDemostrada: true,
        socioIdVerificado: pagadorVerificado ? sesion.metadata.socioId : null,
      });
      if (!resMetodo.ok) {
        Sentry.captureMessage('[conciliador] cobrado pero no se pudo guardar el método de pago', {
          level: 'error', tags: { area: 'cobros', tipo: 'conciliado-sin-metodo' },
          extra: { sesionId: p.sesionId, studioId: p.studioId, reciboId: p.reciboId, detalle: resMetodo.motivo },
        });
      }
    }
    return;
  }

  // Los mismos datos que usa la rama correspondiente del webhook. En la vía PI
  // (Modo B) el email/nombre viajan en la metadata desde la creación del PI;
  // en Modo A los pone Stripe en la propia sesión.
  const datos = pi ? {
    email: pi.metadata?.socioEmail ?? null,
    nombre: pi.metadata?.socioNombre ?? null,
    // Gemelo divergente con el webhook (app/api/stripe/webhook/route.ts, rama
    // del checkout embebido): allí la ficha nueva se crea CON teléfono y con
    // la "información adicional" del formulario de pago sin login. Aquí no se
    // pasaban, así que la socia rescatada por el cron acababa con una ficha
    // más pobre que la de la socia rescatada por el webhook — el rescate no
    // puede entregar peor que el camino normal. Misma metadata, misma forma.
    telefono: pi.metadata?.socioTelefono ?? null,
    datosAdicionales: {
      genero: pi.metadata?.genero ?? null,
      comoConociste: pi.metadata?.comoConociste ?? null,
      codigoPostal: pi.metadata?.codigoPostal ?? null,
      fechaNacimiento: pi.metadata?.fechaNacimiento ?? null,
    },
    importeCobradoCentimos: pi.amount_received ?? pi.amount ?? null,
    paymentIntentId: pi.id,
  } : {
    email: sesion?.customer_details?.email ?? sesion?.customer_email ?? null,
    nombre: sesion?.customer_details?.name ?? null,
    // Lo mismo que lee el webhook: sin la fecha, el rescate daría de alta sin poder mirar la política de menores.
    telefono: sesion?.metadata?.socioTelefono ?? null,
    datosAdicionales: {
      genero: sesion?.metadata?.genero ?? null,
      comoConociste: sesion?.metadata?.comoConociste ?? null,
      codigoPostal: sesion?.metadata?.codigoPostal ?? null,
      fechaNacimiento: sesion?.metadata?.fechaNacimiento ?? null,
    },
    // Lo cobrado de VERDAD, no el precio de catálogo de ahora: entre la compra
    // y este barrido el estudio puede haber cambiado el precio del plan.
    importeCobradoCentimos: typeof sesion?.amount_total === 'number' ? sesion.amount_total : null,
    paymentIntentId: typeof sesion?.payment_intent === 'string' ? sesion.payment_intent : null,
  };

  const compra: CompraPlan = {
    sessionId: p.sesionId,
    studioId: p.studioId,
    planId: p.planId,
    socioId: p.socioId,
    ...datos,
    origenLead: p.origenLead,
    // La compra, en el embudo del widget (el webhook no llegó a anotarla).
    widgetSesion: (sesion?.metadata?.widgetSesion ?? pi?.metadata?.widgetSesion) ?? null,
    sesionClaseId: (sesion?.metadata?.sesionId ?? pi?.metadata?.sesionId) ?? null,
    // Igual que el webhook: la huella se selló en el checkout y el momento es
    // el `created` del objeto de Stripe que la trae. El conciliador recoge
    // cobros que el webhook no llegó a procesar, así que sin esto esas compras
    // se quedarían sin constancia de qué se aceptó.
    ...(sesion?.metadata?.terminosHash
      ? selloDelCobro(sesion.metadata, sesion.created)
      : selloDelCobro(pi?.metadata, pi?.created)),
    // Mismo criterio que el webhook (app/api/stripe/webhook/route.ts): sin
    // socioId conocido, es una compra de invitada.
    esInvitada: !p.socioId,
    fuente: 'conciliador',
    // Mismo motivo que en la rama de recibo: en Modo B (`pi`, checkout
    // embebido) no hay Bizum —el PaymentIntent se crea con `allow_redirects:
    // 'never'`—, así que sin sesión el defecto TARJETA es correcto.
    metodoCobro: sesion ? await metodoRealDeSesion(stripe, sesion, cuenta) : 'TARJETA',
    // P-1 (auditoría 26ª pasada): ya decidido al crear el checkout, aquí solo
    // se lee para registrarla — mismo criterio que codigoDescuentoId abajo.
    matriculaCobradaCentimos: Number(sesion?.metadata?.matriculaCentimos ?? pi?.metadata?.matriculaCentimos ?? 0) || 0,
    // Cobro proporcional: se reconstruye lo prometido al abrir el cobro, sin recalcular.
    cicloFinISO: sesion?.metadata?.cicloFin ?? pi?.metadata?.cicloFin ?? null,
    inicioServicioISO: sesion?.metadata?.inicioServicio ?? pi?.metadata?.inicioServicio ?? null,
    cuotaTexto: sesion?.metadata?.cuotaTexto ?? pi?.metadata?.cuotaTexto ?? null,
  };
  // La fila del desenlace, ANTES de entregar: si el proceso muere entre entregar y reservar, el barrido de pagos
  // de clase lo retoma. El embebido ya la trae de cuando se abrió el cobro.
  const registro = !pi && sesion ? await abrirPagoDeClaseDeSesion(admin, p.studioId, sesion) : null;
  // Sin anotar no se entrega: sin recibo, la sesión vuelve a salir pendiente en la siguiente pasada.
  if (registro && !registro.ok) return false;
  const pagoClaseId = registro ? registro.id : pi?.metadata?.pagoClaseId ?? null;
  const entrega = await entregarPlanComprado(admin, compra);

  if (!entrega.ok) {
    Sentry.captureMessage('[conciliador] cobrado y NO se pudo entregar', {
      level: 'error',
      tags: { area: 'cobros', tipo: 'conciliado-fallido' },
      extra: { sesionId: p.sesionId, studioId: p.studioId, motivo: entrega.motivo, detalle: entrega.detalle },
    });
    // Un no definitivo tampoco se reserva después: la fila se cierra (el aviso ya sale por la entrega).
    if (sesion && pagoClaseId && entrega.motivo !== 'error') await cerrarPagoDeClaseSinReserva(admin, p.studioId, pagoClaseId, 'sin-entrega');
    // Los definitivos ya avisan dentro de la entrega; aquí, el que sigue sin entregarse horas después.
    if (entrega.motivo === 'error' && falloDeEntregaPersistente(sesion?.created ?? pi?.created)) {
      await avisarCobroSinEntregar(admin, compra, entrega);
    }
    // Retenido «para revisar»: este barrido no vuelve a verlo, así que el cargo se enlaza a su recibo aquí.
    if ('reciboId' in entrega) {
      const enlazado = await sellarCargoRetenido(stripe, cuenta, {
        paymentIntentId: datos.paymentIntentId, metadata: pi?.metadata, studioId: p.studioId, reciboId: entrega.reciboId,
      });
      if (!enlazado) Sentry.captureMessage('[conciliador] cargo retenido sin enlazar a su recibo', { level: 'error', extra: { reciboId: entrega.reciboId, studioId: p.studioId } });
    }
    return;
  }

  // Auditoría 23ª pasada, P-3: mismo helper que las dos ramas del webhook
  // (app/api/stripe/webhook/route.ts) — este era el gemelo que faltaba. El
  // conciliador es la red de recuperación (F-12: el camino REAL en 4 de cada
  // 6 cobros, según la cabecera de este fichero), así que un código de
  // descuento de un solo uso quedaba reutilizable indefinidamente cada vez
  // que era este barrido quien entregaba, no el webhook.
  await consumirCodigoDescuentoSiAplica(admin, {
    codigoDescuentoId: sesion?.metadata?.codigoDescuentoId ?? pi?.metadata?.codigoDescuentoId,
    reciboId: entrega.reciboId, studioId: p.studioId, socioId: entrega.socioId, fuente: 'conciliador',
  });

  // Auditoría 26ª pasada, P-2: mismo gemelo que faltaba, esta vez del guardado
  // de tarjeta. Modo B (`pi`) exige el guard de identidad — la misma invitada
  // por email que ya protege el webhook del checkout embebido; Modo A
  // (`sesion`) no, porque su socioId ya viene verificado desde la creación.
  const customerId = pi ? pi.customer : sesion?.customer;
  if (typeof customerId === 'string') {
    const resMetodo = pi
      ? await guardarMetodoDeCompra(admin, stripe, {
          studioId: p.studioId, socioId: entrega.socioId, customerId, stripeAccount: cuenta,
          paymentIntent: pi, exigirIdentidadDemostrada: true,
          socioIdVerificado: pi.metadata?.socioId, fichaCreada: entrega.fichaCreada,
        })
      : await guardarMetodoDeCompra(admin, stripe, {
          studioId: p.studioId, socioId: entrega.socioId, customerId, stripeAccount: cuenta,
          paymentIntentId: datos.paymentIntentId, exigirIdentidadDemostrada: false,
        });
    if (!resMetodo.ok) {
      Sentry.captureMessage('[conciliador] entregado pero no se pudo guardar el método de pago', {
        level: 'error', tags: { area: 'cobros', tipo: 'conciliado-sin-metodo' },
        extra: { sesionId: p.sesionId, studioId: p.studioId, socioId: entrega.socioId, detalle: resMetodo.motivo },
      });
    }
  }

  if (pi) {
    // Mismo remate que el webhook del checkout embebido: sin `reciboId` en la
    // metadata, la compra es invisible a reembolsos y disputas. Merge
    // conservando lo que ya hay — el PI de Modo B NACE con metadata (origen
    // incluido), a diferencia del de Modo A, que nace vacío y se puede pisar.
    try {
      await stripe.paymentIntents.update(
        pi.id,
        { metadata: { ...pi.metadata, reciboId: entrega.reciboId, ...(entrega.reciboMatriculaId ? { reciboMatriculaId: entrega.reciboMatriculaId } : {}) } },
        { stripeAccount: cuenta },
      );
    } catch { /* el bono ya está entregado; esto es el remate, no el cobro */ }
  } else if (typeof sesion?.payment_intent === 'string') {
    // Sin esto, la compra es invisible a reembolsos y disputas: sus manejadores
    // leen `pi.metadata.reciboId`, y el PaymentIntent de una compra de plan
    // Modo A nace sin metadata porque el recibo aún no existía. Mismo remate
    // que el webhook.
    try {
      await stripe.paymentIntents.update(
        sesion.payment_intent,
        { metadata: {
          reciboId: entrega.reciboId, origen: 'plan_web', studioId: p.studioId,
          ...(entrega.reciboMatriculaId ? { reciboMatriculaId: entrega.reciboMatriculaId } : {}),
        } },
        { stripeAccount: cuenta },
      );
    } catch { /* el bono ya está entregado; esto es el remate, no el cobro */ }
  }

  // "Pagar y reservar" (docs/reserva-sin-login-diseno.md §4.2): la plaza también es parte de lo pagado, en los dos
  // caminos (embebido y sesión de Checkout: Bizum y enlace de WhatsApp). Lo ÚLTIMO y sin poder tumbar nada: el
  // recibo, el código y el cobro ya quedan sellados, y lo que falle aquí lo retoma el barrido con la fila.
  // Idempotente por `res-web-<pi>`, el mismo id que usa el webhook: si llega tarde no duplica.
  const sesionClaseId = pi?.metadata?.sesionId ?? sesion?.metadata?.sesionId;
  const pagoId = pi?.id ?? datos.paymentIntentId;
  if (sesionClaseId) {
    try {
      // El conciliador llega tarde: pudo devolverse o disputarse entre medias.
      const cobro = pagoId ? await estadoDelCobro(stripe, cuenta, pagoId) : { tipo: 'vivo' as const };
      if (cobro.tipo === 'disputado' && pagoId) {
        await avisarClaseSinReservarPorDisputa(admin, { studioId: p.studioId, sesionId: sesionClaseId, socioId: entrega.socioId, paymentIntentId: pagoId });
      }
      if (cobro.tipo === 'devuelto' || cobro.tipo === 'perdida') {
        // Primero la fila: la reversión solo actúa sobre COMPENSADA. Si algo falla, el barrido lo retoma.
        if (!pagoClaseId || await cerrarPagoDeClaseSinReserva(admin, p.studioId, pagoClaseId, 'devuelto', entrega.suscripcionId)) {
          await recuperarCobroDevuelto(admin, stripe, cuenta, p.studioId, entrega.reciboId, cobro);
        }
      }
      // Sin poder saberlo y con fila, se deja al barrido; sin fila no habría otra ocasión.
      // Con disputa abierta la fila queda viva: ganada, se reserva; perdida, se revierte.
      if (cobro.tipo === 'vivo' || (cobro.tipo === 'no-se-sabe' && !pagoClaseId)) {
        await reservarClasePagada(admin, {
          studioId: p.studioId, sesionId: sesionClaseId, socioId: entrega.socioId, paymentIntentId: pagoId,
          // Si pagó por una CAMILLA/plaza concreta, el rescate le da ESA.
          spotId: (pi?.metadata ?? sesion?.metadata)?.spotId ?? null,
          via: 'conciliador',
          referencia: (pi ? { paymentIntentId: pi.id } : { sessionId: p.sesionId }) as Record<string, string>,
          suscripcionEntregadaId: entrega.suscripcionId,
          // Sin `pagadoEn`: no se sabe cuándo cobró Stripe; la fila toma «ahora» (nunca da prioridad de más).
          pagoClaseId,
          ...(pi ? {} : { whatsappPagoId: sesion?.metadata?.whatsappPagoId ?? null }),
        });
      }
    } catch (e) {
      Sentry.captureException(e instanceof Error ? e : new Error('reservar la clase pagada'), {
        level: 'error', tags: { area: 'cobros', tipo: 'conciliado-sin-plaza' }, extra: { studioId: p.studioId, sesionId: p.sesionId },
      });
    }
  }

  // El aviso y el email de justificante los pide `entregarPlanComprado` (vía
  // `aplicarEfectosCobro`) solo si esta llamada creó el recibo: si el webhook
  // ya lo había entregado, el rescate no le reenvía el email a la socia.
}

export const conciliarCobrosDispatcher = inngest.createFunction(
  { id: 'conciliar-cobros', triggers: [{ cron: '0 * * * *' }] },
  async ({ step }) => {
    return step.run('conciliar', async () => {
      const key = process.env.STRIPE_SECRET_KEY;
      if (!key || key.startsWith('sk_test_XXXX')) return { skipped: 'stripe no configurado' };
      const admin = getSupabaseAdmin();
      if (!admin) return { skipped: 'sin service-role' };

      // Los cobros del datáfono de SumUp que su aviso no cerró (llega sin firma y
      // puede no llegar). No dependen de Stripe; van primero para que un estudio
      // sin cuenta Connect también quede cubierto.
      let sumup: Awaited<ReturnType<typeof barrerCobrosSumup>> | null = null;
      try {
        sumup = await barrerCobrosSumup(admin);
      } catch (e) {
        Sentry.captureException(e instanceof Error ? e : new Error('barrerCobrosSumup'), {
          level: 'error', tags: { area: 'cobros', proveedor: 'sumup' },
        });
      }

      // Renovaciones cobradas cuya entrega no pudo decidirse: nada más las recoge.
      // No dependen de la cuenta Connect del estudio (también las cobradas a mano o en el datáfono).
      let entregasPendientes: Awaited<ReturnType<typeof repararEntregasPendientes>> | null = null;
      try {
        entregasPendientes = await repararEntregasPendientes(admin);
        if (entregasPendientes.errorLectura || entregasPendientes.atascadas.length || entregasPendientes.fallidas.length) {
          Sentry.captureMessage('[conciliador] entregas de renovación pendientes sin resolver', {
            level: 'error', tags: { area: 'cobros', tipo: 'entrega-pendiente' },
            extra: { ...entregasPendientes, queHacer: 'Recibo cobrado sin periodo o sesiones entregados: mira el error de la base o el estado de la cuota.' },
          });
        }
      } catch (e) {
        Sentry.captureException(e instanceof Error ? e : new Error('repararEntregasPendientes'), {
          level: 'error', tags: { area: 'cobros', tipo: 'entrega-pendiente' },
        });
      }

      // Solo estudios que pueden cobrar. Hoy son un puñado; si algún día son
      // cientos, esto pasa a fan-out — pero no antes, que es cuando duele la
      // cuota de Inngest sin motivo.
      const { data: studios } = await fetchAllRows<{ id: string; stripe_account_id: string }>(
        '(global)', 'studios',
        (from, to) => admin
          .from('studios')
          .select('id, stripe_account_id')
          .not('stripe_account_id', 'is', null)
          .is('suspendido_en', null)
          .order('id').range(from, to),
      );
      const stripe = new Stripe(key, { apiVersion: '2026-06-24.dahlia' });

      // Los packs de consultas del asistente (cuenta de PLATAFORMA, no Connect):
      // si el webhook de facturación no los entregó, se acreditan aquí. Va antes
      // de mirar los estudios con cuenta Connect: no depende de ellos.
      let packs: { acreditados: number; sinTocar: number } | null = null;
      try {
        const b = await barrerPacksSinAcreditar(admin, stripe);
        packs = { acreditados: b.acreditados.length, sinTocar: b.sinTocar.length };
        if (b.acreditados.length || b.sinTocar.length || b.techo) {
          Sentry.captureMessage('[conciliador] packs de consultas que el webhook no entregó', {
            level: b.sinTocar.length || b.techo ? 'error' : 'warning', tags: { area: 'cobros', tipo: 'ia-pack-conciliado' },
            extra: {
              acreditados: b.acreditados, sinTocar: b.sinTocar, techo: b.techo,
              queHacer: 'Si hay acreditados, mira el destino del webhook de facturación (secreto y eventos). Los «sinTocar» tienen el cargo devuelto o disputado: decide a mano.',
            },
          });
        }
      } catch (e) {
        Sentry.captureException(e instanceof Error ? e : new Error('barrerPacksSinAcreditar'), { level: 'error', tags: { area: 'cobros', tipo: 'ia-pack-conciliado' } });
      }

      if (!studios.length) return { entregados: 0, sumup, packs, entregasPendientes };

      let entregados = 0;
      for (const s of studios) {
        try {
          entregados += await conciliarEstudio(admin, stripe, s as { id: string; stripe_account_id: string });
        } catch (e) {
          // Un estudio que falle no puede dejar sin conciliar a los demás.
          Sentry.captureException(e instanceof Error ? e : new Error('conciliador'), {
            level: 'error', tags: { area: 'cobros' }, extra: { studioId: (s as { id: string }).id },
          });
        }
      }

      // F-12/F-13: remate del eslabón "factura" del ciclo cobro → factura →
      // devolución → conciliación. Acotado a las últimas 72h (ver cabecera de
      // confirmar-cobro.ts) — nunca sellado retroactivo sin límite.
      let facturasSelladas = 0;
      try {
        facturasSelladas = await reintentarFacturasPendientesDeSellar(admin, HORAS_REINTENTO_FACTURA);
      } catch (e) {
        Sentry.captureException(e instanceof Error ? e : new Error('reintentarFacturasPendientesDeSellar'), {
          level: 'error', tags: { area: 'cobros', tipo: 'facturacion' },
        });
      }

      return { estudios: studios.length, entregados, facturasSelladas, sumup, packs, entregasPendientes };
    });
  },
);
