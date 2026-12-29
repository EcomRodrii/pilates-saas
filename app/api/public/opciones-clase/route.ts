import { inicioFuturo } from '@/lib/billing/inicio-servicio';
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { enforceRateLimit, rateLimit } from '@/lib/rate-limit';
import { retryAfterSeconds, tooManyRequestsResponse } from '@/lib/rate-limit-core';
import { usuarioSupabaseConPaso } from '@/lib/auth-server';
import { CODIGO_SEGUNDO_PASO } from '@/lib/auth/doble-factor-reglas';
import { comprobarPlazaAntesDeCobrar, comprobarVentanaReserva, socioAutenticado } from '@/lib/db/supabase-data-admin';
import { paginaCerradaParaPeticion } from '@/lib/publico/pagina-cerrada-peticion';
import { bloqueoCobroAClienta } from '@/lib/billing/billing-guard';
import { comprobarModoStripe, comprobarParDeClaves } from '@/lib/billing/modo-stripe';
import { bloqueoPorPreguntasAlta } from '@/lib/db/preguntas-alta-admin';
import { opcionDePrueba, opcionesDeClase } from '@/lib/reservar/opciones-de-clase';
import { pruebaCubreTipo, pruebaParaSocia } from '@/lib/billing/clase-prueba';
import { hidratarTiposDePlanes, mapPlanTarifa } from '@/lib/supabase-data';
import type { RowPlanesTarifa } from '@/lib/db-types';
import { errorInterno } from '@/lib/errores-servidor';
import { primeraVezConPlan } from '@/lib/billing/matricula-online';
import { tieneCuotaSinPagar } from '@/lib/billing/cobro-cuota-online';
import { hoyEnEstudio } from '@/lib/utils';
import { avisosDeEsperaActivos, cuotaSinPlaza } from '@/lib/cuotas/espera';
import { caducaAntesDeLaClase } from '@/lib/bono-logic';
import { conVentaCerrada } from '@/lib/planes/venta-cerrada';

// ─────────────────────────────────────────────────────────────────────────────
// Las opciones para venir a UNA clase, dichas por el SERVIDOR (P06 · Fase A,
// 6-oct-2026). SOLO LECTURA: no crea nada, no reserva nada, no cobra nada.
//
// Antes de enseñar «Pagar y reservar», la hoja de la app pregunta aquí:
//   · si el estudio puede cobrar online (Stripe conectado, modo correcto,
//     suscripción a Tentare al día);
//   · si le faltan las preguntas del estudio (se le abren antes de nada de pago);
//   · si ya tiene un pago de esta clase en marcha (entonces no se le ofrece pagar:
//     se confirma ese);
//   · si hay plaza PARA ELLA, con la misma regla que el cobro
//     (`comprobarPlazaAntesDeCobrar`): llena, ya cubierta, impago, topes…;
//   · y las 2-3 formas de venir con su precio (`opcionesDeClase`, la MISMA regla
//     con que cobra `checkout-embebido`).
// La decisión de cobrar sigue en el cobro: esto solo evita ofrecer un pago que el
// servidor va a rechazar.
// ─────────────────────────────────────────────────────────────────────────────

const NO_STORE = { 'Cache-Control': 'no-store' } as const;
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });

export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'opciones-clase', { max: 60, windowSeconds: 60 });
  if (limited) return limited;

  const body = await req.json().catch(() => null) as { studioId?: string; sesionId?: string; spotId?: string | null } | null;
  if (!body?.studioId || !body.sesionId) return json({ error: 'Falta la clase' }, 400);
  const studioId = body.studioId;
  const sesionId = body.sesionId;

  const r = await usuarioSupabaseConPaso(req);
  if (!r) return json({ error: 'Tu sesión ha caducado. Vuelve a entrar: en este intento no se te ha cobrado nada.' }, 401);
  if (r.paso === 'doble_factor') return json({ error: 'Falta el segundo paso de la verificación', codigo: CODIGO_SEGUNDO_PASO }, 401);
  const socioId = await socioAutenticado(r.usuario.userId, studioId);
  if (!socioId) return json({ error: 'No autorizado' }, 403);
  const porSocia = { max: 20, windowSeconds: 60 };
  const lim = await rateLimit(`opciones-clase-socia:${socioId}`, porSocia);
  if (!lim.allowed) return tooManyRequestsResponse(retryAfterSeconds(lim.resetAt, porSocia.windowSeconds));

  const cerrada = await paginaCerradaParaPeticion(req, studioId);
  if (cerrada) return cerrada;

  const admin = getSupabaseAdmin();
  if (!admin) return json({ error: 'Servidor no configurado' }, 503);

  try {
    // ¿Se puede pagar aquí? Lo mismo que miran las puertas de cobro antes de crear nada.
    const key = process.env.STRIPE_SECRET_KEY;
    const [{ data: studio }, bloqueoSuscripcion] = await Promise.all([
      admin.from('studios').select('stripe_account_id, bonos_combinados_venta_abierta').eq('id', studioId).maybeSingle(),
      bloqueoCobroAClienta(studioId),
    ]);
    const pagosOnline = !!key && !key.startsWith('sk_test_XXXX') && comprobarModoStripe().puedeCobrar && comprobarParDeClaves().ok
      && !!studio?.stripe_account_id && !bloqueoSuscripcion;

    if (await bloqueoPorPreguntasAlta(studioId, socioId, 'comprar')) {
      return json({ pagosOnline, bloqueo: 'faltan-preguntas', opciones: [] });
    }

    // Ya ha pagado esta clase y se está confirmando: ni otra opción de pago.
    const { data: enCurso } = await admin.from('pagos_clase').select('payment_intent_id')
      .eq('studio_id', studioId).eq('pagador', socioId).eq('sesion_id', sesionId).eq('estado', 'PAGADO').limit(1);
    const piEnCurso = (enCurso?.[0]?.payment_intent_id as string | null | undefined) ?? null;
    if (piEnCurso) return json({ pagosOnline, pagoEnCurso: { pi: piEnCurso }, opciones: [] });

    const { data: ses } = await admin.from('sesiones').select('inicio, tipo_clase_id, precio_puntual')
      .eq('id', sesionId).eq('studio_id', studioId).maybeSingle();
    if (!ses) return json({ error: 'Esta clase ya no existe.' }, 404);
    const tipoClaseId = (ses.tipo_clase_id as string | null) ?? null;

    // La ventana de reserva y la plaza, con las MISMAS funciones que el cobro.
    const ventana = await comprobarVentanaReserva(admin, { studioId, tipoClaseId, inicioISO: ses.inicio as string });
    const plaza = ventana
      ? { ok: false as const, codigo: ventana.codigo, error: ventana.error, posicionEspera: null }
      : await comprobarPlazaAntesDeCobrar(admin, { studioId, sesionId, socioId, email: null, spotId: body.spotId ?? null, conCompra: true });

    const { data: planRows } = await admin.from('planes_tarifa').select('*').eq('studio_id', studioId);
    // No se ofrece lo que el cobro rechazaría: el bono combinado con la venta cerrada ni la cuota sin empezar.
    const hoyVenta = hoyEnEstudio();
    const planes = conVentaCerrada(await hidratarTiposDePlanes(admin as never, studioId,
      ((planRows ?? []) as RowPlanesTarifa[]).filter((r) => !inicioFuturo(r.inicio_servicio, hoyVenta)).map(mapPlanTarifa)), studio?.bonos_combinados_venta_abierta);
    const { opciones, precioEspecial } = opcionesDeClase({
      planes, tipoClaseId, precioPuntualSesion: (ses.precio_puntual as number | null) ?? null, conCuotas: true,
    });

    // P07: la clase de prueba, PRIMERA, solo si el servidor la considera nueva (`pruebaParaSocia`, el mismo dueño que
    // las puertas de cobro) y si cubre ESTE tipo de clase. La gratis no pasa por Stripe: se ofrece sin pagos online.
    // Con precio especial no se ofrece nada (la clase no se vende en la app).
    // I-040: no se ofrece pagar nada que caduque antes del día de esta clase (la prueba gratis no se paga).
    const llega = (planId: string) => {
      const p = planes.find((x) => x.id === planId);
      return !p || !caducaAntesDeLaClase(p, ses.inicio as string);
    };
    const aTiempo = opciones.filter((o) => llega(o.planId));
    const prueba = plaza.ok && !precioEspecial ? await pruebaParaSocia(admin, studioId, socioId) : null;
    const opcionPrueba = prueba && pruebaCubreTipo(prueba, tipoClaseId) && (prueba.gratis || (pagosOnline && llega(prueba.planId)))
      ? [opcionDePrueba(prueba)] : [];

    // Llena, pero con lista de espera: se le ofrecen los BONOS que cubren la clase. Los compra como en la tienda (sin la
    // clase: no se retiene plaza que no hay) y con él se apunta a la cola. Ni la suelta ni la prueba: sería cobrar una
    // clase que quizá no llega a hacer.
    const paraLaEspera = !plaza.ok && plaza.codigo === 'llena-con-espera' && pagosOnline && !precioEspecial
      ? aTiempo.filter((o) => o.tipo === 'bono' && !o.noPagable) : [];
    // Con una cuota mensual viva no se le ofrece ninguna cuota: el cobro rechazaría la misma y cualquier otra (`cuota-ya-activa`).
    // Ni con la cuota vencida y sin pagar (I-021): la misma regla que el cobro (`tieneCuotaSinPagar`).
    let debeCuota = false;
    let cuotasVivas = new Set<string>();
    if (opciones.some((o) => o.tipo === 'cuota')) {
      const { data: vivas, error } = await admin.from('suscripciones').select('id, estado, plan_id, fecha_fin')
        .eq('studio_id', studioId).eq('socio_id', socioId).in('estado', ['ACTIVA', 'PAUSADA', 'CANCELADA']);
      if (error) throw error;
      const hoy = hoyEnEstudio();
      const debe = await tieneCuotaSinPagar(admin, studioId, vivas ?? [], hoy);
      if (debe === null) throw new Error('no se ha podido comprobar la cuota sin pagar');
      debeCuota = debe;
      cuotasVivas = new Set((vivas ?? []).filter((s) => s.estado !== 'CANCELADA').filter((s) => !s.fecha_fin || (s.fecha_fin as string) >= hoy).map((s) => s.plan_id as string));
    }
    const conMensualViva = planes.some((p) => p.tipo === 'MENSUAL' && cuotasVivas.has(p.id));
    const vendibles = plaza.ok ? (pagosOnline ? aTiempo.filter((o) => !(o.tipo === 'cuota' && (conMensualViva || debeCuota))) : []) : paraLaEspera;

    // La matrícula PREVISTA de cada plan, si es su primera vez con uno (la misma regla que el cobro, que la decide al
    // crearlo). Solo lectura: no reserva ninguna plaza de la promoción.
    const conMatricula = vendibles.some((o) => Number(planes.find((p) => p.id === o.planId)?.matricula ?? 0) > 0)
      && await primeraVezConPlan(admin, studioId, socioId, null);
    const conSuMatricula = (o: typeof opciones[number]) => {
      const m = conMatricula ? Number(planes.find((p) => p.id === o.planId)?.matricula ?? 0) : 0;
      return m > 0 ? { ...o, matricula: Math.round(m * 100) / 100 } : o;
    };

    // I-048: la cuota sin plaza se enseña como agotada, sin botón de pago. Si no se puede saber, se ofrece y decide el cobro.
    const agotadas = new Set<string>();
    await Promise.all(vendibles.filter((o) => o.tipo === 'cuota').map(async (o) => {
      try {
        if (await cuotaSinPlaza(admin, studioId, o.planId)) agotadas.add(o.planId);
      } catch (e) {
        console.error('[public/opciones-clase] no se pudo mirar la plaza de la cuota', o.planId, e);
      }
    }));
    const conSuPlaza = (o: typeof opciones[number]) => (agotadas.has(o.planId)
      ? { ...o, agotada: true, ...(avisosDeEsperaActivos() ? { conEspera: true } : {}) }
      : conSuMatricula(o));

    // Si por la caducidad no queda nada que ofrecer, se dice: si no, parecería que la clase no se vende.
    const nadaPorCaducidad = plaza.ok && pagosOnline && aTiempo.length < opciones.length && vendibles.length + opcionPrueba.length === 0;

    return json({
      pagosOnline,
      ...(nadaPorCaducidad ? { rechazo: { codigo: 'caduca-antes', error: 'Lo que puedes comprar ahora para esta clase caducaría antes de ese día. Podrás hacerlo más cerca de la fecha. En este intento no te hemos cobrado nada.' } }
        : plaza.ok ? { plaza: { ok: true } } : { rechazo: { codigo: plaza.codigo, error: plaza.error, ...(plaza.posicionEspera != null ? { posicionEspera: plaza.posicionEspera } : {}) } }),
      ...(paraLaEspera.length ? { espera: { posicionEspera: plaza.ok ? null : (plaza.posicionEspera ?? null), opciones: paraLaEspera.map(conSuMatricula) } } : {}),
      precioEspecial,
      // Sin plaza para ella, no se le ofrece pagar nada por la clase.
      opciones: plaza.ok ? [...opcionPrueba, ...vendibles.map(conSuPlaza)] : [],
    });
  } catch (err) {
    return errorInterno('public/opciones-clase:POST', err, 'No hemos podido comprobar la clase. Inténtalo en un momento.');
  }
}
