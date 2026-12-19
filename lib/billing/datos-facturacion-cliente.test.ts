import test from 'node:test';
import assert from 'node:assert/strict';
import { nombreFacturacion, nifParaStripe, sincronizarClienteFacturacion } from './datos-facturacion-cliente.ts';

test('el nombre de la factura es la razón social y, sin ella, el nombre comercial', () => {
  assert.equal(nombreFacturacion({ nombre: 'CORE', razon_social: ' Ana Ejemplo Sánchez ' }), 'Ana Ejemplo Sánchez');
  assert.equal(nombreFacturacion({ nombre: 'CORE', razon_social: '  ' }), 'CORE');
  assert.equal(nombreFacturacion({ nombre: null, razon_social: null }), undefined);
});

test('el NIF se normaliza y se descarta lo que no parece un identificador español', () => {
  assert.equal(nifParaStripe('12345678z'), '12345678Z');
  assert.equal(nifParaStripe('B-1234567-8'), 'B12345678');
  assert.equal(nifParaStripe('abc'), null);
  assert.equal(nifParaStripe(null), null);
  assert.equal(nifParaStripe('ABCDEFGHI'), null);
});

function stripeFalso(existentes: Array<{ type: string; value: string }> = [], falla = false) {
  const llamadas: string[] = [];
  // Estado: los NIF que tiene el cliente en este momento.
  const ids = existentes.map((t, i) => ({ id: `txi_${i}`, ...t }));
  return {
    llamadas,
    ids,
    stripe: {
      customers: {
        update: async (_id: string, p: { name?: string }) => { llamadas.push(`update:${p.name}`); if (falla) throw new Error('boom'); },
        listTaxIds: async () => ({ data: [...ids] }),
        createTaxId: async (_id: string, p: { value: string }) => { llamadas.push(`tax:${p.value}`); ids.push({ id: `txi_n${ids.length}`, type: 'es_cif', value: p.value }); },
        deleteTaxId: async (_id: string, taxId: string) => { llamadas.push(`del:${taxId}`); ids.splice(ids.findIndex(t => t.id === taxId), 1); },
      },
    },
  };
}

test('sincroniza nombre y NIF en el cliente', async () => {
  const { stripe, llamadas } = stripeFalso();
  const r = await sincronizarClienteFacturacion(stripe, 'cus_x', { nombre: 'CORE', razon_social: 'Ana Ejemplo', nif: '12345678z' });
  assert.deepEqual(llamadas, ['update:Ana Ejemplo', 'tax:12345678Z']);
  assert.deepEqual(r.errores, []);
});

test('no duplica un NIF que ya tiene el cliente', async () => {
  const { stripe, llamadas } = stripeFalso([{ type: 'es_cif', value: '12345678Z' }]);
  await sincronizarClienteFacturacion(stripe, 'cus_x', { nombre: 'CORE', nif: '12345678Z' });
  assert.deepEqual(llamadas, ['update:CORE']);
});

test('un fallo de Stripe se devuelve y no lanza', async () => {
  const { stripe } = stripeFalso([], true);
  const r = await sincronizarClienteFacturacion(stripe, 'cus_x', { nombre: 'CORE' });
  assert.equal(r.errores.length, 1);
});

test('un NIF sustituido no queda duplicado: se deja solo el vigente', async () => {
  const { stripe, ids } = stripeFalso([{ type: 'es_cif', value: 'B11111111' }]);
  await sincronizarClienteFacturacion(stripe, 'cus_x', { nombre: 'CORE', nif: 'b-2222222-2' });
  assert.deepEqual(ids.map(t => t.value), ['B22222222']);
  // Repetirlo no cambia nada.
  await sincronizarClienteFacturacion(stripe, 'cus_x', { nombre: 'CORE', nif: 'B22222222' });
  assert.deepEqual(ids.map(t => t.value), ['B22222222']);
});

test('particular y empresa: el mismo camino deja nombre fiscal y un solo NIF', async () => {
  for (const [razon, nif] of [['Ana Ejemplo Sánchez', '12345678Z'], ['Ejemplo Pilates S.L.', 'B12345678']]) {
    const { stripe, llamadas, ids } = stripeFalso();
    await sincronizarClienteFacturacion(stripe, 'cus_x', { nombre: 'CORE', razon_social: razon, nif });
    assert.deepEqual(llamadas, [`update:${razon}`, `tax:${nif}`]);
    assert.equal(ids.length, 1);
  }
});

test('un NIF de otro tipo no se toca', async () => {
  const { stripe, ids } = stripeFalso([{ type: 'eu_vat', value: 'ESB11111111' }]);
  await sincronizarClienteFacturacion(stripe, 'cus_x', { nombre: 'CORE', nif: 'B22222222' });
  assert.deepEqual(ids.map(t => t.value).sort(), ['B22222222', 'ESB11111111']);
});
