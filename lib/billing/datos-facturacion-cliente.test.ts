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
  return {
    llamadas,
    stripe: {
      customers: {
        update: async (_id: string, p: { name?: string }) => { llamadas.push(`update:${p.name}`); if (falla) throw new Error('boom'); },
        listTaxIds: async () => ({ data: existentes }),
        createTaxId: async (_id: string, p: { value: string }) => { llamadas.push(`tax:${p.value}`); },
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
