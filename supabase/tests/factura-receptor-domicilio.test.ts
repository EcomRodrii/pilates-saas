// Domicilio del destinatario contra una base de datos real (migración 20270101120000): se copia de la ficha al
// emitir una factura completa, no cambia después y la simplificada no lo lleva. Datos sintéticos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { confirmarCobro } from '../../lib/billing/confirmar-cobro.ts';
import { hoyEnEstudio } from '../../lib/utils.ts';
import { clienteAdminLocal, crearStudioConPropietaria, crearSocia, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
let n = 0;
const id = (p: string) => `${p}-dom-${process.pid}-${Date.now()}-${++n}`;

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


const factura = async (recibo: string) => {
  const { data, error } = await admin.from('facturas').select('id, tipo, receptor_domicilio').eq('recibo_id', recibo).single();
  assert.equal(error, null, error?.message);
  return data as { id: string; tipo: string; receptor_domicilio: string | null };
};
const ficha = async (recibo: string, datos: { nif?: string | null; direccion?: string | null }) => {
  const { data } = await admin.from('recibos').select('socio_id').eq('id', recibo).single();
  const { error } = await admin.from('socios').update(datos).eq('id', data!.socio_id as string);
  assert.equal(error, null, error?.message);
};

test('con NIF: copia el domicilio al emitir y ya no cambia aunque cambie la ficha', async () => {
  await montar(async ({ studioId, recibo }) => {
    await ficha(recibo, { nif: '00000000T', direccion: 'Calle Inventada 1, 00000 Ciudad' });
    assert.equal((await cobrar(studioId, recibo)).ok, true);
    const f = await factura(recibo);
    assert.deepEqual([f.tipo, f.receptor_domicilio], ['F1', 'Calle Inventada 1, 00000 Ciudad']);
    await ficha(recibo, { direccion: 'Otra calle 2' });
    await admin.from('facturas').update({ receptor_domicilio: 'Otra calle 2' }).eq('id', f.id);
    assert.equal((await factura(recibo)).receptor_domicilio, 'Calle Inventada 1, 00000 Ciudad');
  });
});

test('sin NIF: simplificada, sin domicilio aunque la ficha lo tenga', async () => {
  await montar(async ({ studioId, recibo }) => {
    await ficha(recibo, { direccion: 'Calle Inventada 1' });
    assert.equal((await cobrar(studioId, recibo)).ok, true);
    const f = await factura(recibo);
    assert.deepEqual([f.tipo, f.receptor_domicilio], ['F2', null]);
  });
});

test('rectificativa: toma la ficha actual; restaurar una copia conserva el domicilio que traía', async () => {
  await montar(async ({ studioId, recibo }) => {
    await ficha(recibo, { nif: '00000000T', direccion: 'Calle mal escrita' });
    assert.equal((await cobrar(studioId, recibo)).ok, true);
    const { id } = await factura(recibo);
    const { data: original } = await admin.from('facturas').select('*').eq('id', id).single();
    await ficha(recibo, { direccion: 'Calle corregida 3' });
    const insertar = async (cambios: Record<string, unknown>) => {
      const fila = { ...original!, recibo_id: null, verifactu_seq: null, ...cambios };
      const { data, error } = await admin.from('facturas').insert(fila).select('receptor_domicilio').single();
      assert.equal(error, null, error?.message);
      return data!.receptor_domicilio as string | null;
    };
    assert.equal(await insertar({
      id: `${id}-r`, numero_completo: `R-${id}`, serie: 'R', tipo: 'R1', tipo_rectificativa: 'S',
      rectifica_a: id, receptor_domicilio: null,
    }), 'Calle corregida 3');
    assert.equal(await insertar({ id: `${id}-c`, numero_completo: `C-${id}`, fecha_emision: '2026-01-15' }), 'Calle mal escrita');
  });
});
