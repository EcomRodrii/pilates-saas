// Domicilio del destinatario contra una base de datos real (migración 20270101120000): se guarda al numerar
// una factura completa, no cambia después y la simplificada no lo lleva. Datos sintéticos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { confirmarCobro } from '../../lib/billing/confirmar-cobro.ts';
import { sellarFacturaDeRecibo, sellarRectificativaDeFactura } from '../../lib/billing/sellar-factura-server.ts';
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

/** El mismo cliente, pero con algo que ocurre justo antes de numerar: la ficha cambia entre la lectura y la RPC. */
const conCambioAlNumerar = (cambio: () => Promise<void>): typeof admin => new Proxy(admin, {
  get(real, prop) {
    if (prop !== 'rpc') { const v = Reflect.get(real, prop); return typeof v === 'function' ? v.bind(real) : v; }
    return (nombre: string, args: Record<string, unknown>) => {
      if (nombre !== 'reservar_factura_con_domicilio') return real.rpc(nombre as never, args as never);
      return { single: async () => { await cambio(); return real.rpc(nombre as never, args as never).single(); } };
    };
  },
});

test('la dirección cambia o se borra entre la lectura y la numeración: la fila guarda la validada', async () => {
  for (const despues of ['Otra calle 2', null]) {
    await montar(async ({ studioId, recibo }) => {
      await ficha(recibo, { nif: '00000000T', direccion: 'Calle validada 1' });
      const r = await sellarFacturaDeRecibo(conCambioAlNumerar(() => ficha(recibo, { direccion: despues })), {
        studioId, reciboId: recibo, facturaId: `fac-${recibo}`,
      });
      assert.equal(r.ok, true, r.error);
      assert.equal(r.factura?.receptorDomicilio, 'Calle validada 1');
      assert.equal((await factura(recibo)).receptor_domicilio, 'Calle validada 1');
    });
  }
});

test('rectificativa con la ficha corregida; una copia restaurada no hereda la dirección actual', async () => {
  await montar(async ({ studioId, recibo }) => {
    await ficha(recibo, { nif: '00000000T', direccion: 'Calle mal escrita' });
    assert.equal((await cobrar(studioId, recibo)).ok, true);
    const { id } = await factura(recibo);
    await ficha(recibo, { direccion: 'Calle corregida 3' });
    const rect = await sellarRectificativaDeFactura(admin, {
      studioId, facturaOriginalId: id, facturaRectificativaId: `${id}-r`, tipoFactura: 'R1', tipoRectificativa: 'S',
      baseImponible: 37.19, cuotaIVA: 7.81, total: 45, importeRectificacion: 45,
    });
    assert.equal(rect.ok, true, rect.error);
    const { data: r, error: errR } = await admin.from('facturas').select('receptor_domicilio').eq('id', `${id}-r`).single();
    assert.equal(errR, null, errR?.message);
    assert.equal(r!.receptor_domicilio, 'Calle corregida 3');
    // Copia antigua de una completa emitida hoy, sin firma y sin domicilio: se queda sin él.
    const { data: original } = await admin.from('facturas').select('*').eq('id', id).single();
    const { data: copia, error } = await admin.from('facturas').insert({
      ...original!, id: `${id}-c`, numero_completo: `C-${id}`, recibo_id: null,
      verifactu_seq: null, verifactu_hash: null, receptor_domicilio: null,
    }).select('receptor_domicilio').single();
    assert.equal(error, null, error?.message);
    assert.equal(copia!.receptor_domicilio, null);
  });
});
