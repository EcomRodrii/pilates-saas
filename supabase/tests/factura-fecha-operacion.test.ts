// «Fecha del cobro» contra una base de datos real (migración 20261231090000): la factura de un cobro de otro
// día lleva fecha de operación, no se puede reescribir, y dos cobros a la vez no dejan dos fechas ni dos facturas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { confirmarCobro } from '../../lib/billing/confirmar-cobro.ts';
import { hoyEnEstudio, masDias } from '../../lib/utils.ts';
import { clienteAdminLocal, crearStudioConPropietaria, crearSocia, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
let n = 0;
const id = (p: string) => `${p}-fop-${process.pid}-${Date.now()}-${++n}`;

async function montar(cuerpo: (c: { studioId: string; recibo: string }) => Promise<void>) {
  const studio = await crearStudioConPropietaria(admin);
  try {
    const { error: es } = await admin.from('studios')
      .update({ nif: '41725836X', modo_facturacion: 'facturas' }).eq('id', studio.studioId);
    assert.ok(!es, es?.message);
    const socio = await crearSocia(admin, studio.studioId);
    const recibo = id('rec');
    const { error } = await admin.from('recibos').insert({
      id: recibo, studio_id: studio.studioId, socio_id: socio, concepto: 'Cuota mensual', importe: 45,
      estado: 'PENDIENTE', fecha_vencimiento: hoyEnEstudio(),
    });
    assert.ok(!error, error?.message);
    await cuerpo({ studioId: studio.studioId, recibo });
  } finally {
    // La factura emitida no se borra (a propósito): en la base efímera del job se queda.
    await limpiarFixtures(admin, [studio]);
  }
}

const cobrar = (studioId: string, recibo: string, fechaCobro?: string) => confirmarCobro(admin, {
  studioId, reciboId: recibo, metodo: 'BIZUM', origen: 'manual', paymentIntentId: null,
  avisarSocia: false, facturaId: `fac-${recibo}`, ...(fechaCobro ? { fechaCobro } : {}),
});

const facturas = async (recibo: string) => {
  const { data, error } = await admin.from('facturas').select('id, fecha_emision, fecha_operacion').eq('recibo_id', recibo);
  assert.equal(error, null, error?.message);
  return data as { id: string; fecha_emision: string; fecha_operacion: string | null }[];
};

test('cobrado otro día: la factura lleva la fecha de operación y ya no se cambia', async () => {
  await montar(async ({ studioId, recibo }) => {
    const antes = masDias(hoyEnEstudio(), -10);
    const r = await cobrar(studioId, recibo, antes);
    assert.equal(r.ok, true);
    const { data: rec } = await admin.from('recibos').select('estado, fecha_cobro, entrega_pendiente_desde').eq('id', recibo).single();
    assert.deepEqual([rec?.estado, rec?.fecha_cobro, rec?.entrega_pendiente_desde], ['COBRADO', antes, null]);
    const [f, ...otras] = await facturas(recibo);
    assert.equal(otras.length, 0);
    assert.equal(f.fecha_operacion, antes);
    assert.ok(f.fecha_operacion < f.fecha_emision);
    const { error } = await admin.from('facturas').update({ fecha_operacion: null }).eq('id', f.id);
    assert.match(error?.message ?? '', /FACTURA_SELLADA/);
  });
});

test('cobrado hoy: sin fecha de operación', async () => {
  await montar(async ({ studioId, recibo }) => {
    assert.equal((await cobrar(studioId, recibo)).ok, true);
    assert.equal((await facturas(recibo))[0].fecha_operacion, null);
  });
});

test('dos cobros a la vez con fechas distintas: una fecha, una factura y coherentes', async () => {
  await montar(async ({ studioId, recibo }) => {
    const fechas = [masDias(hoyEnEstudio(), -3), masDias(hoyEnEstudio(), -7)];
    await Promise.all(fechas.map(f => cobrar(studioId, recibo, f)));
    const { data: rec } = await admin.from('recibos').select('fecha_cobro').eq('id', recibo).single();
    assert.ok(fechas.includes(rec?.fecha_cobro));
    const lista = await facturas(recibo);
    assert.equal(lista.length, 1);
    assert.equal(lista[0].fecha_operacion, rec?.fecha_cobro);
  });
});
