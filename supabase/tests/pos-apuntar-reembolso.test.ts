// `apuntar_reembolso_pos` (migr 20261229180000) contra una base real: el aviso de Stripe llegó antes que las líneas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { registrarDevolucion } from '../../lib/billing/registrar-devolucion.ts';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, sqlLocal, ddlSinBloquear } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
const sql = sqlLocal();
test.after(() => sql.end());

test('con el acumulado ya subido por el aviso: apunta líneas y stock una vez, sin sumar dos veces', async () => {
  const studio = await crearStudioConPropietaria(admin);
  try {
    const socio = await crearSocia(admin, studio.studioId);
    const sufijo = `ar-${process.pid}-${Date.now()}`;
    const [producto, venta] = [`prod-${sufijo}`, `vpos-${sufijo}`];
    assert.ifError((await admin.from('productos_pos').insert({
      id: producto, studio_id: studio.studioId, nombre: 'Calcetines', categoria: 'PRODUCTO', precio: 10, activo: true, stock: 5,
    })).error);
    assert.ifError((await admin.rpc('registrar_venta_pos', {
      p_venta_id: venta, p_studio_id: studio.studioId, p_socio_id: socio,
      p_lineas: [{ tipo: 'PRODUCTO', referenciaId: producto, cantidad: 2 }],
      p_descuento_tipo: null, p_descuento_valor: null, p_codigo_descuento_id: null,
      p_metodo_pago: 'TARJETA', p_caja_id: null, p_vendido_por: studio.authUserId, p_vendido_por_nombre: 'Prueba',
      p_efectivo_recibido: null, p_idempotencia_clave: null, p_estado_inicial: 'PAGADA', p_notas: null,
    })).error);
    // Lo que deja el aviso de un reembolso parcial de 10 €.
    assert.ifError((await admin.from('ventas_pos').update({ importe_devuelto: 10 }).eq('id', venta)).error);
    const { data: lineas } = await admin.from('ventas_pos_lineas').select('id').eq('venta_id', venta);
    const apuntar = (refund: string, cantidad: number, enLineas: number) => admin.rpc('apuntar_reembolso_pos', {
      p_refund_id: refund, p_venta_id: venta, p_studio_id: studio.studioId, p_lineas: [{ lineaId: lineas![0].id, cantidad }],
      p_importe_centimos: 1000, p_en_lineas_centimos: enLineas, p_caja_id: null, p_por: studio.authUserId, p_por_nombre: 'Prueba',
    });
    const leer = async () => ({
      devuelto: Number((await admin.from('ventas_pos').select('importe_devuelto').eq('id', venta).single()).data!.importe_devuelto),
      stock: (await admin.from('productos_pos').select('stock').eq('id', producto).single()).data!.stock,
    });

    assert.match((await apuntar(`re_mal${process.pid}`, 2, 0)).error!.message, /IMPORTE_NO_COINCIDE/);
    assert.deepEqual(await leer(), { devuelto: 10, stock: 3 }, 'un importe que no cuadra no deja nada escrito');
    assert.ifError((await apuntar(`re_ok${process.pid}`, 1, 0)).error);
    assert.deepEqual(await leer(), { devuelto: 10, stock: 4 });
    assert.match((await apuntar(`re_ok${process.pid}`, 1, 1000)).error!.message, /REEMBOLSO_YA_APUNTADO/);
    assert.match((await apuntar(`re_otro${process.pid}`, 1, 0)).error!.message, /VENTA_CAMBIADA/);
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
});

// Con recibo, además, los créditos de «Renovar plan»: se retiran después de los de compra, así que hacer fallar ese
// paso demuestra que también se deshace el primero.
for (const conRecibo of [false, true]) test(`si retirar los créditos falla no queda nada apuntado; al repetir, solo los de esa venta (${conRecibo ? 'con' : 'sin'} recibo)`, async () => {
  const studio = await crearStudioConPropietaria(admin);
  const sufijo = `arc${Number(conRecibo)}-${process.pid}-${Date.now()}`;
  const fallo = `falla_${Number(conRecibo)}_${process.pid}`;
  try {
    const socio = await crearSocia(admin, studio.studioId);
    const producto = `prod-${sufijo}`;
    assert.ifError((await admin.from('productos_pos').insert({
      id: producto, studio_id: studio.studioId, nombre: 'Calcetines', categoria: 'PRODUCTO', precio: 10, activo: true, stock: 9,
    })).error);
    const idCompra = (venta: string) => `ct-pos-${createHash('md5').update(`${studio.studioId}|${venta}`).digest('hex').slice(0, 20)}`;
    const ventas = [`vpos-a-${sufijo}`, `vpos-b-${sufijo}`];
    for (const venta of ventas) {
      assert.ifError((await admin.rpc('registrar_venta_pos', {
        p_venta_id: venta, p_studio_id: studio.studioId, p_socio_id: socio,
        p_lineas: [{ tipo: 'PRODUCTO', referenciaId: producto, cantidad: 1 }],
        p_descuento_tipo: null, p_descuento_valor: null, p_codigo_descuento_id: null,
        p_metodo_pago: 'TARJETA', p_caja_id: null, p_vendido_por: studio.authUserId, p_vendido_por_nombre: 'Prueba',
        p_efectivo_recibido: null, p_idempotencia_clave: null, p_estado_inicial: 'PAGADA', p_notas: null,
      })).error);
      assert.ifError((await admin.from('credit_transactions').upsert({
        id: idCompra(venta), studio_id: studio.studioId, socio_id: socio, tipo: 'GANANCIA', creditos: 7, descripcion: 'compra', ref_id: venta,
      })).error);
      if (!conRecibo) continue;
      const recibo = `rec-${venta}`;
      assert.ifError((await admin.from('recibos').insert({
        id: recibo, studio_id: studio.studioId, socio_id: socio, concepto: 'Renovación', importe: 10, estado: 'COBRADO',
        fecha_vencimiento: new Date().toISOString().slice(0, 10),
      })).error);
      assert.ifError((await admin.from('ventas_pos').update({ recibo_id: recibo }).eq('id', venta)).error);
      assert.ifError((await admin.from('reward_actions').insert({
        id: `ra-${venta}`, studio_id: studio.studioId, socio_id: socio, trigger: 'RENOVACION_PLAN', ref_id: recibo,
      })).error);
      assert.ifError((await admin.from('credit_transactions').insert({
        id: `ct-ren-${venta}`, studio_id: studio.studioId, socio_id: socio, tipo: 'GANANCIA', creditos: 5, descripcion: 'renovación', ref_id: recibo,
      })).error);
    }
    const porVenta = conRecibo ? 12 : 7;
    assert.ifError((await admin.from('member_credits').upsert({ studio_id: studio.studioId, socio_id: socio, saldo: porVenta * 2, total_ganado: porVenta * 2 })).error);
    const { data: linea } = await admin.from('ventas_pos_lineas').select('id').eq('venta_id', ventas[0]).single();
    const apuntar = () => admin.rpc('apuntar_reembolso_pos', {
      p_refund_id: `re_c${Number(conRecibo)}_${process.pid}`, p_venta_id: ventas[0], p_studio_id: studio.studioId,
      p_lineas: [{ lineaId: linea!.id, cantidad: 1 }], p_importe_centimos: 1000, p_en_lineas_centimos: 0,
      p_caja_id: null, p_por: studio.authUserId, p_por_nombre: 'Prueba',
    });
    const estado = async () => ({
      saldo: (await admin.from('member_credits').select('saldo').eq('socio_id', socio).eq('studio_id', studio.studioId).single()).data!.saldo,
      devuelto: Number((await admin.from('ventas_pos').select('importe_devuelto').eq('id', ventas[0]).single()).data!.importe_devuelto),
      apuntes: (await admin.from('pos_reembolsos_apuntados').select('stripe_refund_id').eq('venta_id', ventas[0])).data!.length,
      recibos: conRecibo
        ? (await admin.from('recibos').select('estado').in('id', ventas.map((v) => `rec-${v}`)).order('id')).data!.map((r) => r.estado)
        : [],
      renovaciones: (await admin.from('reward_actions').select('id').eq('studio_id', studio.studioId).eq('trigger', 'RENOVACION_PLAN')).data!.length,
    });

    await sql.unsafe(`create function public.${fallo}() returns trigger language plpgsql as $f$ begin raise exception 'FALLO_PROVOCADO'; end $f$`);
    await ddlSinBloquear(sql, `create trigger ${fallo} before insert on public.credit_transactions for each row
      when (new.tipo = 'REVERSION' and new.ref_id = '${conRecibo ? `rec-${ventas[0]}` : ventas[0]}') execute function public.${fallo}()`);
    assert.match((await apuntar()).error!.message, /FALLO_PROVOCADO/);
    const antes = { saldo: porVenta * 2, devuelto: 0, apuntes: 0, recibos: conRecibo ? ['COBRADO', 'COBRADO'] : [], renovaciones: conRecibo ? 2 : 0 };
    assert.deepEqual(await estado(), antes);

    await ddlSinBloquear(sql, `drop trigger ${fallo} on public.credit_transactions`);
    assert.ifError((await apuntar()).error);
    assert.match((await apuntar()).error!.message, /REEMBOLSO_YA_APUNTADO/);
    assert.deepEqual(await estado(), {
      saldo: porVenta, devuelto: 10, apuntes: 1, recibos: conRecibo ? ['DEVUELTO', 'COBRADO'] : [], renovaciones: conRecibo ? 1 : 0,
    }, 'lo de la otra compra sigue');
  } finally {
    await ddlSinBloquear(sql, `drop trigger if exists ${fallo} on public.credit_transactions`);
    await sql.unsafe(`drop function if exists public.${fallo}()`);
    await limpiarFixtures(admin, [studio]);
  }
});

// `devolver_venta_pos_stripe` con el aviso de Stripe antes (entre la lectura y el apunte) o después: nunca suma dos veces.
test('aviso antes o después, parcial y total: el acumulado cuadra con las líneas y el otro estudio no se toca', async () => {
  const estudios = [await crearStudioConPropietaria(admin), await crearStudioConPropietaria(admin)];
  try {
    const sufijo = `av-${process.pid}-${Date.now()}`;
    const ventas: string[] = [];
    for (const [i, studio] of estudios.entries()) {
      const socio = await crearSocia(admin, studio.studioId);
      const [producto, venta] = [`prod-${i}-${sufijo}`, `vpos-${i}-${sufijo}`];
      ventas.push(venta);
      assert.ifError((await admin.from('productos_pos').insert({
        id: producto, studio_id: studio.studioId, nombre: 'Calcetines', categoria: 'PRODUCTO', precio: 10, activo: true, stock: 5,
      })).error);
      assert.ifError((await admin.rpc('registrar_venta_pos', {
        p_venta_id: venta, p_studio_id: studio.studioId, p_socio_id: socio,
        p_lineas: [{ tipo: 'PRODUCTO', referenciaId: producto, cantidad: 2 }],
        p_descuento_tipo: null, p_descuento_valor: null, p_codigo_descuento_id: null,
        p_metodo_pago: 'TARJETA', p_caja_id: null, p_vendido_por: studio.authUserId, p_vendido_por_nombre: 'Prueba',
        p_efectivo_recibido: null, p_idempotencia_clave: null, p_estado_inicial: 'PAGADA', p_notas: null,
      })).error);
    }
    const [a, b] = estudios;
    const { data: linea } = await admin.from('ventas_pos_lineas').select('id').eq('venta_id', ventas[0]).single();
    const devolver = (studioId: string, id: string, enStripe: number) => admin.rpc('devolver_venta_pos_stripe', {
      p_devolucion_id: `dev-${id}-${sufijo}`, p_venta_id: ventas[0], p_studio_id: studioId,
      p_lineas: [{ lineaId: linea!.id, cantidad: 1 }], p_motivo: null, p_caja_id: null,
      p_por: a.authUserId, p_por_nombre: 'Prueba', p_stripe_centimos: enStripe,
    });
    const aviso = (centimos: number) => registrarDevolucion(admin, {
      studioId: a.studioId, ventaPosId: ventas[0], origen: centimos >= 2000 ? 'REEMBOLSO_TOTAL' : 'REEMBOLSO_PARCIAL',
      devueltoCentimos: centimos, referencia: `av:${centimos}:${sufijo}`, stripeChargeId: null,
    });
    const devuelto = async (venta: string) =>
      Number((await admin.from('ventas_pos').select('importe_devuelto').eq('id', venta).single()).data!.importe_devuelto);

    assert.match((await devolver(b.studioId, 'ajeno', 1000)).error!.message, /VENTA_NO_ENCONTRADA/);
    await aviso(1000);
    assert.ifError((await devolver(a.studioId, 'parcial', 1000)).error);
    assert.equal(await devuelto(ventas[0]), 10, 'parcial con el aviso antes');
    await aviso(1000);
    assert.equal(await devuelto(ventas[0]), 10, 'el aviso repetido después no mueve nada');
    await aviso(2000);
    assert.ifError((await devolver(a.studioId, 'total', 2000)).error);
    assert.equal(await devuelto(ventas[0]), 20, 'total con el aviso antes: ni se duplica ni se rechaza');
    assert.equal(await devuelto(ventas[1]), 0);

    // Un reembolso que falló deja su línea marcada y el acumulado a 0: el siguiente solo cuenta lo que salió de verdad.
    assert.ifError((await admin.from('ventas_pos').update({ importe_devuelto: 0, devuelta_en: null }).eq('id', ventas[1])).error);
    const { data: otra } = await admin.from('ventas_pos_lineas').select('id').eq('venta_id', ventas[1]).single();
    assert.ifError((await admin.from('ventas_pos_lineas').update({ devuelta_cantidad: 1 }).eq('id', otra!.id)).error);
    assert.ifError((await admin.rpc('devolver_venta_pos_stripe', {
      p_devolucion_id: `dev-fallido-${sufijo}`, p_venta_id: ventas[1], p_studio_id: b.studioId,
      p_lineas: [{ lineaId: otra!.id, cantidad: 1 }], p_motivo: null, p_caja_id: null,
      p_por: b.authUserId, p_por_nombre: 'Prueba', p_stripe_centimos: 1000,
    })).error);
    assert.equal(await devuelto(ventas[1]), 10);
  } finally {
    await limpiarFixtures(admin, estudios);
  }
});
