import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import * as Sentry from '@sentry/nextjs';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { puedeMoverDinero } from '@/lib/permisos-reglas';
import { errorInterno } from '@/lib/errores-servidor';
import { enforceRateLimit } from '@/lib/rate-limit';
import { uid } from '@/lib/utils';
import { contextoCobroDe } from '@/lib/pos/terminal';
import { proveedorDeReferencia } from '@/lib/pos/sumup';
import { devolverEnSumup } from '@/lib/pos/sumup-devolucion';
import { fallarWebhookEvent, marcarWebhookProcesado, reclamarOperacion } from '@/lib/webhook-idempotencia';
import { revertirCreditosVentaPOS } from '@/lib/pos/venta-servidor';
import { registrarDevolucion } from '@/lib/billing/registrar-devolucion';
import { seguirCreditosAlRecibo } from '@/lib/billing/creditos-recibo-server';
import { mensajeErrorVenta, codigoDeErrorPg, COMPRA_NO_SE_QUITA } from '@/lib/pos/tipos';
import { decidirDevolucionStripe, devueltoEnLineas, devueltoEnStripe, firmaDevolucion, comprobarReembolso, AVISO_REEMBOLSO } from '@/lib/pos/conciliar-devolucion-stripe';
import { confirmadoSinApuntar, mensajeDevueltoSinApunte } from '@/lib/pos/dinero-devuelto-sin-apunte';
import { anotarDevolucionPendiente } from '@/lib/pos/anotar-devolucion-pendiente';
import { comprobarModoStripe } from '@/lib/billing/modo-stripe';
import { registrarAuditoriaServidor } from '@/lib/auditoria/registrar-servidor';

export const dynamic = 'force-dynamic';

// ─────────────────────────────────────────────────────────────────────────────
// Devolver una venta, entera o en parte.
//
// La venta original NUNCA se borra ni se edita: se marca cuánto se ha devuelto
// de cada línea y se deja el rastro. Un registro financiero con factura sellada
// detrás no se borra.
//
// ─── El orden: primero el dinero, después el libro ────────────────────────
// Para cobros con tarjeta/Bizum se reembolsa en Stripe ANTES de tocar nada
// nuestro. Si el reembolso falla, no se ha escrito nada y se puede reintentar
// limpiamente. Lo cobrado con el datáfono de SumUp, igual, en SumUp
// (lib/pos/sumup-devolucion.ts, con su candado y su conciliación propios).
//
// Si falla AL REVÉS —Stripe devuelve el dinero y nuestro registro no se
// escribe— NO se responde error: el dinero ya salió y decirle a quien está en
// el mostrador que "no se pudo" le haría intentarlo otra vez y devolver dos
// veces. Se reporta a Sentry y el webhook `charge.refunded` acaba escribiendo
// la fila de `devoluciones` por su cuenta. Es el mismo criterio que ya usa
// /api/reembolsos.
//
// ─── Lo que NO hace ───────────────────────────────────────────────────────
// No emite factura rectificativa. Esa decisión necesita criterio de gestoría
// (qué tipo R1–R5, por sustitución o por diferencia) y ya tiene su sitio en
// /api/facturas/rectificar, con una persona delante.
// ─────────────────────────────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  const limitado = await enforceRateLimit(req, 'pos-devolucion', { max: 20, windowSeconds: 60 });
  if (limitado) return limitado;

  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeMoverDinero(sesion.rol)) {
    return NextResponse.json({ error: 'Tu rol no puede hacer devoluciones' }, { status: 403 });
  }
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const ventaId = typeof body?.ventaId === 'string' ? body.ventaId : null;
  if (!ventaId) return NextResponse.json({ error: 'Falta la venta' }, { status: 400 });
  const motivo = typeof body?.motivo === 'string' ? body.motivo.slice(0, 200) : null;
  // Solo SumUp: ya devuelta desde su app, se apunta sin devolver (lo valida devolverEnSumup).
  const soloApuntar = body?.soloApuntar === true;

  // Líneas explícitas para una devolución parcial; sin ellas, se devuelve todo
  // lo que quede pendiente.
  let lineas: { lineaId: string; cantidad: number }[] | null = null;
  if (Array.isArray(body?.lineas) && body.lineas.length > 0) {
    lineas = [];
    for (const raw of body.lineas as unknown[]) {
      const l = raw as Record<string, unknown>;
      const lineaId = typeof l?.lineaId === 'string' ? l.lineaId : '';
      const cantidad = Number(l?.cantidad ?? 0);
      if (!lineaId || !Number.isInteger(cantidad) || cantidad <= 0) {
        return NextResponse.json({ error: 'Línea de devolución no válida.' }, { status: 400 });
      }
      lineas.push({ lineaId, cantidad });
    }
  }

  const { data: venta } = await admin.from('ventas_pos')
    .select('id, estado, total, importe_devuelto, metodo_pago, stripe_payment_intent_id, socio_id, numero, recibo_id, ventas_pos_lineas(total, cantidad, devuelta_cantidad)')
    .eq('id', ventaId).eq('studio_id', sesion.studioId)
    .maybeSingle();
  if (!venta) return NextResponse.json({ error: 'No encontramos esa venta' }, { status: 404 });
  if (venta.estado !== 'PAGADA') {
    return NextResponse.json({ error: 'Esa venta no está cobrada, así que no hay nada que devolver.' }, { status: 409 });
  }

  const { data: caja } = await admin.from('cajas')
    .select('id').eq('studio_id', sesion.studioId).eq('estado', 'ABIERTA').maybeSingle();

  const devolucionId = `dev-${uid()}`;
  // El dinero lo devuelve quien lo cobró: Stripe, o el datáfono de SumUp (`sumup:`).
  const porProveedor = Boolean(venta.stripe_payment_intent_id)
    && (venta.metodo_pago === 'DATAFONO' || venta.metodo_pago === 'BIZUM' || venta.metodo_pago === 'TARJETA');
  const porSumup = porProveedor && proveedorDeReferencia(venta.stripe_payment_intent_id) === 'sumup';
  const porStripe = porProveedor && !porSumup;

  const traducirFallo = (e: { message: string }, contexto: string) => {
    const codigo = codigoDeErrorPg(e.message);
    const frase = mensajeErrorVenta(codigo);
    if (codigo && frase !== 'No se ha podido completar la operación. Inténtalo de nuevo.') {
      return NextResponse.json({ error: frase, codigo }, { status: 409 });
    }
    return errorInterno(contexto, e, 'No se ha podido registrar la devolución.');
  };

  // Stripe ya tiene dinero devuelto y lo comprado no se puede quitar: se anota para revisar. Solo lee en Stripe.
  // `null` = no hay nada confirmado sin apuntar. Lanza si no se ha podido comprobar.
  const devueltoSinApunte = async () => {
    const ctx = await contextoCobroDe(admin, sesion.studioId);
    if (!ctx.ok) throw new Error(ctx.motivo);
    const hechos = await ctx.ctx.stripe.refunds.list(
      { payment_intent: venta.stripe_payment_intent_id!, limit: 100 }, { stripeAccount: ctx.ctx.stripeAccount },
    );
    if (hechos.has_more) throw new Error('Demasiados reembolsos para comprobarlos');
    const visto = confirmadoSinApuntar({
      reembolsos: hechos.data, studioId: sesion.studioId, ventaId, enLineas: devueltoEnLineas(venta.ventas_pos_lineas ?? []),
    });
    if (visto) {
      await anotarDevolucionPendiente(admin, {
        sesion, ventaId, numero: venta.numero, socioId: (venta.socio_id as string | null) ?? null, ...visto,
      });
    }
    return visto;
  };

  // ── 1. PRE-VUELO: cuánto toca devolver, sin escribir nada ────────────────
  // `p_simular` calcula y vuelve antes de tocar una sola fila. Hace falta el
  // importe exacto ANTES de mover dinero en Stripe, y el prorrateo del
  // descuento y el redondeo por línea viven en la RPC — replicarlos aquí sería
  // una segunda implementación que se desviaría.
  const { data: previo, error: errPrevio } = await admin.rpc('devolver_venta_pos', {
    p_devolucion_id: devolucionId, p_venta_id: ventaId, p_studio_id: sesion.studioId,
    p_lineas: lineas, p_motivo: motivo, p_caja_id: caja?.id ?? null,
    p_por: sesion.userId, p_por_nombre: sesion.nombre, p_simular: true,
  });
  // Con SumUp el dinero puede estar ya devuelto (desde su app, o un intento nuestro sin apuntar) y la compra no poderse
  // quitar: entonces no se devuelve nada, pero lo que ya salió se apunta. El importe viene en el detalle del rechazo.
  const noSeQuita = errPrevio && porSumup && COMPRA_NO_SE_QUITA.test(codigoDeErrorPg(errPrevio.message))
    ? { importe: Number(errPrevio.details) || 0, motivo: mensajeErrorVenta(codigoDeErrorPg(errPrevio.message)) }
    : null;
  if (errPrevio && porStripe && COMPRA_NO_SE_QUITA.test(codigoDeErrorPg(errPrevio.message))) {
    let visto: Awaited<ReturnType<typeof devueltoSinApunte>>;
    try {
      visto = await devueltoSinApunte();
    } catch (err) {
      Sentry.captureException(err instanceof Error ? err : new Error('No se pudo mirar en Stripe una venta que no se puede quitar'), {
        level: 'warning', tags: { area: 'cobros' }, extra: { ventaId, studioId: sesion.studioId },
      });
      return NextResponse.json({
        error: 'Lo comprado no se puede quitar y no hemos podido comprobar en Stripe si ya hay dinero devuelto. No se ha devuelto nada ahora: míralo en Stripe antes de hacer nada más.',
      }, { status: 503 });
    }
    if (visto) {
      return NextResponse.json({
        error: mensajeDevueltoSinApunte(visto.importe, visto.ids),
        importe: visto.importe / 100, dineroDevuelto: true, revisionManual: true, refundIds: visto.ids,
      }, { status: 409 });
    }
  }
  if (errPrevio && !(noSeQuita && noSeQuita.importe > 0)) return traducirFallo(errPrevio, 'pos:devolucion:previo');

  const filaPrevia = Array.isArray(previo) ? previo[0] : previo;
  const importe = noSeQuita?.importe ?? Number(filaPrevia?.r_importe_devuelto ?? 0);

  // ── 2. Dinero de vuelta, ANTES del libro ─────────────────────────────────
  // Este orden importa. Al revés, un fallo de Stripe dejaba a la clienta sin
  // bono y sin dinero, y el reintento era imposible: la segunda llamada chocaba
  // con DEVOLUCION_EXCEDE porque el libro ya se había escrito. Así, si el
  // reembolso no sale, no se ha tocado nada y se puede repetir.
  // Cobrada con el datáfono de SumUp: se devuelve en SumUp, con su candado (un
  // doble toque no devuelve dos veces) y mirando antes lo que SumUp tiene ya
  // devuelto (si un intento anterior devolvió y no se apuntó, ahora solo se apunta).
  let sumup: { transaccionId: string; candado: string; yaEstaba: boolean } | null = null;
  if (porSumup && importe > 0) {
    const r = await devolverEnSumup(admin, {
      studioId: sesion.studioId, ventaId, referencia: venta.stripe_payment_intent_id as string,
      totalVenta: Math.round(Number(venta.total ?? 0) * 100),
      devueltoLibro: Math.round(Number(venta.importe_devuelto ?? 0) * 100),
      pedido: Math.round(importe * 100),
      soloApuntar,
      noDevolver: noSeQuita?.motivo,
    });
    if (!r.ok) {
      return NextResponse.json({ error: r.error, importe, dineroDevuelto: false, ...(r.codigo ? { codigo: r.codigo } : {}) }, { status: r.status });
    }
    sumup = { transaccionId: r.transaccionId, candado: r.candado, yaEstaba: r.yaEstaba };
  }

  // El candado y la clave de Stripe cuelgan del ESTADO de la venta (lo que sus
  // LÍNEAS llevan ya devuelto) y no de un id nuevo por petición: dos peticiones a
  // la vez (un doble clic, dos pestañas) ven el mismo estado, así que la segunda
  // se para aquí y, si llegara a Stripe, recibiría el MISMO reembolso. Una
  // devolución parcial legítima posterior ve un estado distinto y pasa.
  const devueltoCentimos = Math.round(Number(venta.importe_devuelto ?? 0) * 100);
  // Las líneas vienen en la MISMA consulta que la venta: leídas después, una devolución que termine entre medias
  // daría un estado nuevo, otro candado y otra clave, y esta petición devolvería dinero otra vez.
  const enLineas = devueltoEnLineas(venta.ventas_pos_lineas ?? []);
  const candadoStripe = `pos-devol:${ventaId}:${enLineas}`;
  let candadoStripeTomado = false;
  let enStripe = 0; // céntimos devueltos en Stripe, contando esta devolución
  let yaHechos: string[] = [];
  if (porStripe && importe > 0) {
    // Mismo guardia que /api/reembolsos: clave live fuera de producción
    // devolvería dinero real desde un `npm run dev`, y clave test en producción
    // dejaría una devolución apuntada que nunca salió.
    const modo = comprobarModoStripe();
    if (!modo.puedeCobrar) {
      return NextResponse.json({ error: modo.motivo, importe, dineroDevuelto: false }, { status: 503 });
    }
    const ctx = await contextoCobroDe(admin, sesion.studioId);
    if (!ctx.ok) {
      return NextResponse.json({ error: ctx.motivo, importe, dineroDevuelto: false }, { status: ctx.status });
    }
    const reclamo = await reclamarOperacion(admin, candadoStripe, 'pos.devolucion', 600);
    if (reclamo.estado === 'error') {
      return NextResponse.json({
        error: 'No hemos podido comprobar si hay otra devolución en marcha. No se ha devuelto nada: inténtalo en un momento.',
        importe, dineroDevuelto: false,
      }, { status: 503 });
    }
    if (reclamo.estado === 'ocupada') {
      return NextResponse.json({
        error: 'Ya hay una devolución de esta venta en marcha. Espera unos segundos y vuelve a abrirla antes de repetirla.',
        importe, dineroDevuelto: false,
      }, { status: 409 });
    }
    candadoStripeTomado = true;
    const pedido = Math.round(importe * 100);
    const firma = firmaDevolucion(enLineas, lineas);
    let decision: ReturnType<typeof decidirDevolucionStripe>;
    try {
      const hechos = await ctx.ctx.stripe.refunds.list(
        { payment_intent: venta.stripe_payment_intent_id!, limit: 100 }, { stripeAccount: ctx.ctx.stripeAccount },
      );
      if (hechos.has_more) throw new Error('Demasiados reembolsos para comprobarlos');
      enStripe = devueltoEnStripe(hechos.data);
      yaHechos = hechos.data.map((h) => h.id);
      decision = decidirDevolucionStripe({
        reembolsos: hechos.data, enLineas, enVenta: devueltoCentimos, pedido, firma, studioId: sesion.studioId, ventaId,
      });
    } catch (err) {
      await fallarWebhookEvent(admin, candadoStripe);
      Sentry.captureException(err instanceof Error ? err : new Error('No se pudo conciliar una devolución de venta POS'), {
        level: 'warning', tags: { area: 'cobros' }, extra: { ventaId, studioId: sesion.studioId },
      });
      return NextResponse.json({
        error: 'No hemos podido comprobar en Stripe lo que ya está devuelto. No se ha devuelto nada: inténtalo en un momento.',
        importe, dineroDevuelto: false,
      }, { status: 503 });
    }
    if (decision.tipo === 'esperar') {
      await fallarWebhookEvent(admin, candadoStripe);
      return NextResponse.json({ error: AVISO_REEMBOLSO.esperar, importe, dineroDevuelto: false }, { status: 409 });
    }
    if (decision.tipo === 'revisar') {
      await fallarWebhookEvent(admin, candadoStripe);
      return NextResponse.json({
        error: `En Stripe ya hay ${(decision.sinApuntar / 100).toFixed(2).replace('.', ',')} € devueltos de esta venta que aquí no están apuntados. No se ha devuelto nada más: revísalo en Stripe antes de repetir.`,
        importe, dineroDevuelto: false,
      }, { status: 409 });
    }
    let creado: Stripe.Refund | null = null;
    try {
      // `apuntar`: el dinero de esta devolución ya salió; solo falta el libro.
      if (decision.tipo === 'devolver') creado = await ctx.ctx.stripe.refunds.create({
        payment_intent: venta.stripe_payment_intent_id!,
        amount: pedido,
        // Con clave de idempotencia fija, los datos también: un id nuevo por petición haría fallar el reintento.
        metadata: { studioId: sesion.studioId, ventaId, origen: 'pos_devolucion', firma },
      }, {
        stripeAccount: ctx.ctx.stripeAccount,
        idempotencyKey: `pos-devol-${ventaId}-${firma}-${pedido}`,
      });
    } catch (err) {
      await fallarWebhookEvent(admin, candadoStripe);
      const msg = err instanceof Stripe.errors.StripeError ? err.message : String(err);
      Sentry.captureException(err instanceof Error ? err : new Error('Fallo al reembolsar venta POS'), {
        level: 'error', tags: { area: 'cobros' },
        extra: { ventaId, devolucionId, importe, studioId: sesion.studioId },
      });
      // Nada escrito: se puede reintentar tal cual.
      return NextResponse.json({
        error: `No se ha podido devolver el dinero: ${msg}. No se ha apuntado nada, puedes volver a intentarlo.`,
        importe, dineroDevuelto: false,
      }, { status: 502 });
    }
    if (creado) {
      // Con la misma clave, Stripe puede repetir la respuesta GUARDADA de un intento anterior: vale el estado de ahora,
      // y un reembolso que ya estaba en la lista no es dinero nuevo.
      let estado: 'confirmado' | 'esperar' | 'revisar' = 'revisar';
      try {
        const actual = await ctx.ctx.stripe.refunds.retrieve(creado.id, {}, { stripeAccount: ctx.ctx.stripeAccount });
        if (!yaHechos.includes(actual.id)) {
          estado = comprobarReembolso({
            reembolso: actual, pedido, pago: venta.stripe_payment_intent_id!, studioId: sesion.studioId, ventaId,
          });
        }
      } catch (err) {
        estado = 'esperar';
        Sentry.captureException(err instanceof Error ? err : new Error('No se pudo comprobar un reembolso de venta POS'), {
          level: 'error', tags: { area: 'cobros' }, extra: { ventaId, studioId: sesion.studioId },
        });
      }
      if (estado !== 'confirmado') {
        await fallarWebhookEvent(admin, candadoStripe);
        return NextResponse.json({ error: AVISO_REEMBOLSO[estado], importe, dineroDevuelto: false }, { status: 409 });
      }
      enStripe += pedido;
    }
  }

  // ── 3. El libro: cantidades, stock, bono y caja ──────────────────────────
  const apunte = {
    p_devolucion_id: devolucionId, p_venta_id: ventaId, p_studio_id: sesion.studioId,
    p_lineas: lineas, p_motivo: motivo, p_caja_id: caja?.id ?? null,
    p_por: sesion.userId, p_por_nombre: sesion.nombre,
  };
  // Con Stripe, el aviso puede haber subido ya el acumulado: la base recibe el total de Stripe en vez de sumar.
  const { data: aplicado, error: errAplicar } = candadoStripeTomado
    ? await admin.rpc('devolver_venta_pos_stripe', { ...apunte, p_stripe_centimos: enStripe })
    : await admin.rpc('devolver_venta_pos', { ...apunte, p_simular: false });
  if (errAplicar) {
    // El dinero YA salió (si era por Stripe). Responder error aquí haría que
    // alguien lo reintentara y devolviera dos veces. Se avisa a gritos y se
    // sigue: el webhook `charge.refunded` acaba escribiendo la fila de
    // `devoluciones` por su cuenta. Mismo criterio que /api/reembolsos.
    Sentry.captureException(new Error(porSumup
      ? 'Devolución hecha en SumUp pero sin registrar en el libro'
      : 'Devolución cobrada en Stripe pero sin registrar en el libro'), {
      level: 'error', tags: { area: 'cobros' },
      extra: { ventaId, devolucionId, importe, studioId: sesion.studioId, detalle: errAplicar.message },
    });
    // SumUp no tiene aviso que lo repare: se apunta aquí y se suelta el candado.
    if (sumup) {
      // La fila de `devoluciones` sí, aunque el libro falle: SumUp no tiene aviso que
      // la escriba después, y el dinero ya salió. Idempotente por referencia: el
      // reintento que apunte no la duplica.
      const acumulado = Math.round((Number(venta.importe_devuelto ?? 0) + importe) * 100);
      await registrarDevolucion(admin, {
        studioId: sesion.studioId, ventaPosId: ventaId,
        origen: acumulado >= Math.round(Number(venta.total ?? 0) * 100) ? 'REEMBOLSO_TOTAL' : 'REEMBOLSO_PARCIAL',
        devueltoCentimos: acumulado,
        referencia: `sumup:${sumup.transaccionId}:${acumulado}`,
        stripeChargeId: null,
      });
      await fallarWebhookEvent(admin, sumup.candado);
      // Si el importe quedó apuntado, repetir podría devolver otra vez en una devolución por partes; si no, repetir solo apunta.
      const { data: tras, error: errTras } = await admin.from('ventas_pos').select('importe_devuelto').eq('id', ventaId).eq('studio_id', sesion.studioId).maybeSingle();
      const apuntado = Math.round(Number(tras?.importe_devuelto ?? 0) * 100) >= acumulado;
      return NextResponse.json({
        error: errTras || !tras
          ? 'El dinero se ha devuelto en SumUp, pero no sabemos si ha quedado apuntado aquí. No lo devuelvas otra vez: mira la venta en un momento.'
          : !apuntado
            ? 'El dinero se ha devuelto en SumUp, pero no hemos podido apuntarlo aquí. Vuelve a pulsar Devolver con lo mismo: solo se apuntará, no se devolverá otra vez.'
            : noSeQuita
              ? 'El dinero ya estaba devuelto en SumUp y queda apuntado. Lo comprado sigue activo, porque ya se ha usado o renovado: quítaselo desde la ficha del cliente si toca.'
              : 'El dinero se ha devuelto en SumUp y queda apuntado, pero no se ha podido quitar lo comprado. No lo devuelvas otra vez: revísalo en la ficha del cliente.',
        importe, dineroDevuelto: true,
      }, { status: 500 });
    }
    if (!porStripe) return traducirFallo(errAplicar, 'pos:devolucion');
    // La compra dejó de poderse quitar entre el pre-vuelo y el libro: el dinero ya salió, queda anotado.
    if (COMPRA_NO_SE_QUITA.test(codigoDeErrorPg(errAplicar.message))) {
      await devueltoSinApunte().catch((err) => Sentry.captureException(err, {
        level: 'error', tags: { area: 'cobros' }, extra: { ventaId, studioId: sesion.studioId },
      }));
    }
  }
  if (sumup) await marcarWebhookProcesado(admin, sumup.candado);
  // Con el libro sin apuntar se suelta: el reintento concilia con Stripe y solo apunta, no devuelve otra vez.
  if (candadoStripeTomado) await (errAplicar ? fallarWebhookEvent : marcarWebhookProcesado)(admin, candadoStripe);

  const fila = Array.isArray(aplicado) ? aplicado[0] : aplicado;
  const esTotal = fila?.r_es_total === true;

  // Libro de auditoría: alguien devolvió dinero (o efectivo) de una venta de la caja. El actor de esta
  // devolución solo constaba en el apunte de caja, y ese no se escribe si no hay turno abierto: entonces
  // no quedaba QUIÉN. Esta ruta usa service-role, así que el trigger no lo ve; el actor es la SESIÓN.
  // Va cuando el dinero ya ha salido (o el efectivo está apuntado). El motivo es texto libre y NO entra:
  // un libro que no se puede rectificar no lleva lo que se escribe a mano. Nunca lanza.
  if (importe > 0) {
    const yaDevuelto = Number(venta.importe_devuelto ?? 0);
    // Lo que guardó la RPC (`r_total_acumulado`); si no se aplicó (el dinero salió por Stripe y el libro de la
    // venta falló, que el webhook concilia), lo que habría quedado — y `libro_aplicado` lo dice.
    const acumulado = Number(fila?.r_total_acumulado);
    await registrarAuditoriaServidor(admin, {
      sesion,
      tabla: 'ventas_pos', filaId: ventaId, operacion: 'UPDATE', socioId: (venta.socio_id as string | null) ?? null,
      // `apuntado_en_lineas` cambia siempre; el total puede no moverse (el aviso de Stripe ya lo subió) y sin ningún
      // cambio la entrada se descarta, con lo que no quedaría quién devolvió.
      antes: { importe_devuelto: yaDevuelto, apuntado_en_lineas: enLineas / 100 },
      despues: {
        importe_devuelto: Number.isFinite(acumulado) ? acumulado : Math.round((yaDevuelto + importe) * 100) / 100,
        apuntado_en_lineas: errAplicar ? enLineas / 100 : Math.round(enLineas + importe * 100) / 100,
      },
      contexto: {
        accion: 'DEVOLUCION_CAJA',
        concepto: `Venta #${String(venta.numero ?? '').padStart(6, '0')}`,
        importe,
        // null = no se sabe (la RPC no llegó a contestar).
        es_total: fila ? esTotal : null,
        // Cómo se pagó la venta (EFECTIVO, TARJETA, BIZUM…), y si el dinero lo devolvió Stripe o salió a mano:
        // «tarjeta» no es lo mismo que «reembolsado por Stripe».
        metodo_pago: (venta.metodo_pago as string | null) ?? null,
        reembolsado_por: porStripe ? 'stripe' : porSumup ? 'sumup' : 'a mano',
        libro_aplicado: !errAplicar,
        devolucion_id: devolucionId,
      },
    });
  }

  // ── 4. Fila de auditoría del canal EFECTIVO (y SumUp) ────────────────────
  // Para tarjeta y Bizum la escribe el webhook `charge.refunded`
  // (`procesarReembolsoVentaPos`), idempotente por charge. El efectivo no pasa
  // por Stripe, así que si no se escribe aquí «la tabla única de reembolsos de
  // cualquier canal» se queda justo sin ese canal. SumUp tampoco avisa: se
  // escribe aquí, con una referencia por transacción y acumulado (idempotente).
  if (!porStripe && importe > 0) {
    const devueltoCentimos = Math.round((Number(venta.importe_devuelto ?? 0) + importe) * 100);
    await registrarDevolucion(admin, {
      studioId: sesion.studioId,
      ventaPosId: ventaId,
      origen: esTotal ? 'REEMBOLSO_TOTAL' : 'REEMBOLSO_PARCIAL',
      devueltoCentimos,
      referencia: sumup ? `sumup:${sumup.transaccionId}:${devueltoCentimos}` : `pos-efectivo:${devolucionId}`,
      stripeChargeId: null,
    });
  }

  // ── 3. Créditos de gamificación ──────────────────────────────────────────
  // Solo al devolver la venta ENTERA. Retirar créditos proporcionales a una
  // devolución parcial sería un cálculo que la socia no puede seguir; y comprar
  // y devolver del todo no puede ser una máquina de fabricar créditos.
  let creditosRetirados = 0;
  if (esTotal) {
    creditosRetirados = await revertirCreditosVentaPOS(admin, {
      studioId: sesion.studioId, ventaId, socioId: venta.socio_id ?? null,
    });
    // Y los de «Renovar plan», si el ticket los dio (recompra del mismo plan).
    // Estos no se quedan en lo que quede de saldo: lo ya gastado queda por
    // compensar (migr 20260917010429). Nunca lanza.
    if (venta.recibo_id) {
      await seguirCreditosAlRecibo(admin, { studioId: sesion.studioId, reciboId: venta.recibo_id as string });
    }
  }

  return NextResponse.json({
    ok: true, devolucionId, importe, esTotal,
    dineroDevuelto: true,
    creditosRetirados,
    // El efectivo sale del cajón a mano: el libro ya lo apuntó, pero quien
    // cobra tiene que sacarlo físicamente.
    enEfectivo: !porProveedor,
    // SumUp: ya estaba devuelto allí; aquí solo se ha apuntado (no ha salido dinero nuevo).
    yaEstaba: sumup?.yaEstaba ?? false,
    // El dinero salió y el libro no pudo (p. ej., se empezó a usar justo entonces): lo comprado sigue activo y hay que decirlo.
    sinQuitar: Boolean(errAplicar),
  });
}
