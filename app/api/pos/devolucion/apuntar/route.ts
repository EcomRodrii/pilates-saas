import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { puedeMoverDinero } from '@/lib/permisos-reglas';
import { errorInterno } from '@/lib/errores-servidor';
import { enforceRateLimit } from '@/lib/rate-limit';
import { contextoCobroDe } from '@/lib/pos/terminal';
import { fallarWebhookEvent, marcarWebhookProcesado, reclamarOperacion } from '@/lib/webhook-idempotencia';
import { devueltoEnLineas } from '@/lib/pos/conciliar-devolucion-stripe';
import { comprobarApunte } from '@/lib/pos/apuntar-reembolso';
import { codigoDeErrorPg, COMPRA_NO_SE_QUITA, mensajeErrorVenta } from '@/lib/pos/tipos';
import { mensajeDevueltoSinApunte } from '@/lib/pos/dinero-devuelto-sin-apunte';
import { anotarDevolucionPendiente } from '@/lib/pos/anotar-devolucion-pendiente';
import { registrarAuditoriaServidor } from '@/lib/auditoria/registrar-servidor';

export const dynamic = 'force-dynamic';

const MOTIVOS: Record<string, string> = {
  REEMBOLSO_YA_APUNTADO: 'Ese reembolso ya está apuntado.',
  VENTA_CAMBIADA: 'La venta ha cambiado mientras la comprobábamos. Vuelve a abrirla.',
  IMPORTE_NO_COINCIDE: 'Las líneas elegidas no suman lo que se reembolsó en Stripe.',
  LINEAS_OBLIGATORIAS: 'Elige qué líneas cubre ese reembolso.',
};

/** Apunta un reembolso que Stripe ya tiene hecho. Aquí no se crea ningún reembolso: no sale dinero. */
export async function POST(req: NextRequest) {
  const limitado = await enforceRateLimit(req, 'pos-devolucion', { max: 20, windowSeconds: 60 });
  if (limitado) return limitado;

  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeMoverDinero(sesion.rol)) return NextResponse.json({ error: 'Tu rol no puede hacer devoluciones' }, { status: 403 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const ventaId = typeof body?.ventaId === 'string' ? body.ventaId : '';
  const refundId = typeof body?.refundId === 'string' ? body.refundId : '';
  const lineas = (Array.isArray(body?.lineas) ? body.lineas as Record<string, unknown>[] : [])
    .map((l) => ({ lineaId: String(l?.lineaId ?? ''), cantidad: Number(l?.cantidad ?? 0) }));
  if (!ventaId || !/^(re|pyr)_\w+$/.test(refundId) || !lineas.length
    || lineas.some((l) => !l.lineaId || !Number.isInteger(l.cantidad) || l.cantidad <= 0)) {
    return NextResponse.json({ error: 'Faltan la venta, el reembolso o las líneas.' }, { status: 400 });
  }

  const { data: venta, error: errVenta } = await admin.from('ventas_pos')
    .select('id, estado, socio_id, numero, stripe_payment_intent_id, ventas_pos_lineas(total, cantidad, devuelta_cantidad)')
    .eq('id', ventaId).eq('studio_id', sesion.studioId).maybeSingle();
  if (errVenta) return errorInterno('pos:apuntar-reembolso:venta', errVenta, 'No se ha podido leer la venta.');
  if (!venta) return NextResponse.json({ error: 'No encontramos esa venta' }, { status: 404 });
  const pago = venta.stripe_payment_intent_id as string | null;
  if (venta.estado !== 'PAGADA' || !pago?.startsWith('pi_')) {
    return NextResponse.json({ error: 'Esa venta no se cobró con Stripe.' }, { status: 409 });
  }

  const ctx = await contextoCobroDe(admin, sesion.studioId);
  if (!ctx.ok) return NextResponse.json({ error: ctx.motivo }, { status: ctx.status });

  const enLineas = devueltoEnLineas(venta.ventas_pos_lineas ?? []);
  // El mismo candado que la devolución normal: las dos parten de este estado de la venta.
  const candado = `pos-devol:${ventaId}:${enLineas}`;
  const reclamo = await reclamarOperacion(admin, candado, 'pos.devolucion', 600);
  if (reclamo.estado !== 'reclamada') {
    return NextResponse.json({ error: 'Hay otra devolución de esta venta en marcha, o no se ha podido comprobar.' },
      { status: reclamo.estado === 'ocupada' ? 409 : 503 });
  }
  let apuntado = false;
  try {
    const hechos = await ctx.ctx.stripe.refunds.list({ payment_intent: pago, limit: 100 }, { stripeAccount: ctx.ctx.stripeAccount });
    if (hechos.has_more) return NextResponse.json({ error: 'Este cobro tiene demasiados reembolsos.', revisionManual: true }, { status: 409 });
    const apunte = comprobarApunte({ reembolsos: hechos.data, refundId, studioId: sesion.studioId, ventaId, enLineas });
    if (!apunte.ok) return NextResponse.json({ error: apunte.motivo, revisionManual: apunte.revisionManual }, { status: 409 });

    const { data: caja } = await admin.from('cajas')
      .select('id').eq('studio_id', sesion.studioId).eq('estado', 'ABIERTA').maybeSingle();
    const { data, error } = await admin.rpc('apuntar_reembolso_pos', {
      p_refund_id: refundId, p_venta_id: ventaId, p_studio_id: sesion.studioId, p_lineas: lineas,
      p_importe_centimos: apunte.importe, p_en_lineas_centimos: enLineas,
      p_caja_id: caja?.id ?? null, p_por: sesion.userId, p_por_nombre: sesion.nombre,
    });
    if (error) {
      const codigo = codigoDeErrorPg(error.message);
      // El reembolso está confirmado (`comprobarApunte`) pero lo comprado no se puede quitar: no se fuerza.
      if (COMPRA_NO_SE_QUITA.test(codigo)) {
        await anotarDevolucionPendiente(admin, {
          sesion, ventaId, numero: venta.numero, socioId: (venta.socio_id as string | null) ?? null,
          importe: apunte.importe, ids: [refundId],
        });
        return NextResponse.json({
          error: mensajeDevueltoSinApunte(apunte.importe, [refundId]), codigo,
          dineroDevuelto: true, revisionManual: true, refundIds: [refundId],
        }, { status: 409 });
      }
      // Solo los códigos conocidos son un 409: cualquier otro fallo de la base es un error nuestro y se registra.
      const generica = mensajeErrorVenta('');
      const frase = MOTIVOS[codigo.split(':')[0]] ?? mensajeErrorVenta(codigo);
      if (frase !== generica) {
        return NextResponse.json({ error: frase, codigo, revisionManual: codigo.startsWith('IMPORTE_NO_COINCIDE') }, { status: 409 });
      }
      return errorInterno('pos:apuntar-reembolso', error, 'No se ha podido apuntar el reembolso.');
    }
    apuntado = true;

    await registrarAuditoriaServidor(admin, {
      sesion, tabla: 'ventas_pos', filaId: ventaId, operacion: 'UPDATE', socioId: (venta.socio_id as string | null) ?? null,
      // La auditoría solo guarda lo que cambia: lo apuntado en las líneas (el total de la venta puede no moverse).
      antes: { apuntado_en_lineas: enLineas / 100 }, despues: { apuntado_en_lineas: (enLineas + apunte.importe) / 100 },
      contexto: {
        accion: 'REEMBOLSO_APUNTADO', concepto: `Venta #${String(venta.numero ?? '').padStart(6, '0')}`,
        importe: apunte.importe / 100, stripe_refund_id: refundId,
      },
    });
    const fila = Array.isArray(data) ? data[0] : data;
    // Los créditos de una devolución total ya los ha retirado la función, en su misma transacción.
    return NextResponse.json({ ok: true, importe: apunte.importe / 100, esTotal: fila?.r_es_total === true });
  } catch (e) {
    return errorInterno('pos:apuntar-reembolso', e, 'No se ha podido comprobar el reembolso en Stripe.');
  } finally {
    await (apuntado ? marcarWebhookProcesado : fallarWebhookEvent)(admin, candado);
  }
}
