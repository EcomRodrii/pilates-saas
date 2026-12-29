import test from 'node:test';
import { decidirCheckoutPrevio } from './checkout-saas-previo.ts';
import assert from 'node:assert/strict';
import { nombreFacturacion, nifParaStripe, sincronizarClienteFacturacion, nombreComercialEnFactura, recogidaDatosFacturaCheckout, faltaParaFacturar, impideAbrirPago, preferenciaFacturaSiCambia } from './datos-facturacion-cliente.ts';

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
        retrieve: async () => ({}),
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

test('con razón social, el pago no pide nombre: no puede pisar el fiscal', () => {
  const p = recogidaDatosFacturaCheckout({ nombre: 'CORE', razon_social: 'Ana Ejemplo', nif: '12345678Z' });
  assert.equal('tax_id_collection' in p, false);
  assert.deepEqual(p.customer_update, { address: 'auto' });
  assert.equal('tax_id_collection' in recogidaDatosFacturaCheckout({ nombre: 'CORE', razon_social: 'Ana Ejemplo', nif: null }), false);
  // Sin razón social (solo ocurre fuera de real) se pide en la página de pago.
  assert.equal('tax_id_collection' in recogidaDatosFacturaCheckout({ nombre: 'CORE', razon_social: null, nif: '12345678Z' }), true);
});

test('el nombre comercial acompaña a la razón social, nunca la sustituye', () => {
  const e = { nombre: 'CORE', razon_social: 'Ana Ejemplo', factura_muestra_nombre_comercial: true };
  assert.equal(nombreFacturacion(e), 'Ana Ejemplo');
  assert.equal(nombreComercialEnFactura(e), 'CORE');
  assert.equal(nombreComercialEnFactura({ ...e, factura_muestra_nombre_comercial: false }), null);
  assert.equal(nombreComercialEnFactura({ ...e, razon_social: '' }), null);
  assert.equal(nombreComercialEnFactura({ ...e, razon_social: 'CORE' }), null);
});

test('la preferencia pone y quita solo nuestro campo y respeta los demás', async () => {
  let campos: Array<{ name: string; value: string }> = [{ name: 'Pedido', value: '7' }];
  const { stripe } = stripeFalso();
  const conCampos = { customers: { ...stripe.customers,
    retrieve: async () => ({ invoice_settings: { custom_fields: campos } }),
    update: async (_id: string, p: { invoice_settings?: { custom_fields: typeof campos | '' } }) => {
      if (p.invoice_settings) campos = p.invoice_settings.custom_fields || [];
    },
  } };
  const e = { nombre: 'CORE', razon_social: 'Ana Ejemplo', factura_muestra_nombre_comercial: true };
  await sincronizarClienteFacturacion(conCampos, 'cus_x', e);
  assert.deepEqual(campos, [{ name: 'Pedido', value: '7' }, { name: 'Nombre comercial', value: 'CORE' }]);
  await sincronizarClienteFacturacion(conCampos, 'cus_x', { ...e, factura_muestra_nombre_comercial: false });
  assert.deepEqual(campos, [{ name: 'Pedido', value: '7' }]);
});

test('un Checkout abierto que deja cambiar el nombre no se reutiliza si el fiscal ya está puesto', () => {
  const base = { plan: 'BASE', suscripciones: [], hayDescuentoNuevo: false,
    sesionesAbiertas: [{ id: 'cs_1', url: 'https://x', plan: 'BASE', recogeNombre: true as const }] };
  assert.equal(decidirCheckoutPrevio(base).accion, 'reutilizar');
  assert.deepEqual(decidirCheckoutPrevio({ ...base, protegeNombre: true }), { accion: 'crear', expirar: ['cs_1'] });
});

test('al caducar una sesión para proteger el nombre, el descuento ya canjeado no se pierde', () => {
  const sesion = { id: 'cs_1', url: 'https://x', plan: 'BASE', recogeNombre: true as const, cupon: 'boost', conDescuento: true };
  const base = { plan: 'BASE', suscripciones: [], hayDescuentoNuevo: false, sesionesAbiertas: [sesion], protegeNombre: true };
  assert.deepEqual(decidirCheckoutPrevio(base), { accion: 'crear', expirar: ['cs_1'], cuponHeredado: 'boost' });
  // La oferta de temporada no se hereda: la decide cada vez su plazo.
  assert.deepEqual(decidirCheckoutPrevio({ ...base, oferta: { cupon: 'boost', toca: false } }), { accion: 'crear', expirar: ['cs_1'] });
});

test('antes de un pago nuevo: razón social y NIF; fuera de España no se aplica el control español', () => {
  const e = { nombre: 'CORE', razon_social: 'Ana Ejemplo', nif: '12345678Z' };
  assert.equal(faltaParaFacturar(e), false);
  assert.equal(faltaParaFacturar({ ...e, razon_social: ' ' }), true);
  assert.equal(faltaParaFacturar({ ...e, nif: '' }, true), true);
  assert.equal(faltaParaFacturar({ ...e, nif: 'FR40303265045' }), true);
  assert.equal(faltaParaFacturar({ ...e, nif: 'FR40303265045' }, true), false);
});

test('si el nombre o un NIF español no llegan a Stripe, no se abre el pago', () => {
  const e = { nombre: 'CORE', razon_social: 'Ana Ejemplo', nif: '12345678Z' };
  assert.equal(impideAbrirPago(['nombre: boom'], e), true);
  assert.equal(impideAbrirPago(['nif: boom'], e), true);
  assert.equal(impideAbrirPago(['nif: boom'], { ...e, nif: 'FR40303265045' }), false);
  assert.equal(impideAbrirPago(['nombre comercial: boom'], e), false);
});

test('fuera de España: la identificación va escrita en la factura y conserva los demás campos', async () => {
  const escritos: unknown[] = [];
  const stripe = {
    customers: {
      update: async (_id: string, params: unknown) => { escritos.push(params); },
      retrieve: async () => ({ invoice_settings: { custom_fields: [{ name: 'Nombre comercial', value: 'CORE' }] } }),
      listTaxIds: async () => ({ data: [] }),
      deleteTaxId: async () => {},
      createTaxId: async () => assert.fail('no es un NIF español'),
    },
  };
  const e = { nombre: 'CORE', razon_social: 'Ana Ejemplo', nif: null, identificacion_extranjera: 'CHE-123.456.789' };
  assert.deepEqual((await sincronizarClienteFacturacion(stripe, 'cus_x', e)).errores, []);
  assert.deepEqual(escritos.at(-1), { invoice_settings: { custom_fields: [
    { name: 'Nombre comercial', value: 'CORE' }, { name: 'Identificación fiscal', value: 'CHE-123.456.789' },
  ] } });
  assert.equal(impideAbrirPago(['identificación: boom'], e), true);
});

test('Datos fiscales: la preferencia sin tocar no viaja (ni true ni false); cambiada, sí', () => {
  assert.deepEqual(preferenciaFacturaSiCambia(true, true), {});
  assert.deepEqual(preferenciaFacturaSiCambia(false, false), {});
  assert.deepEqual(preferenciaFacturaSiCambia(true, false), { facturaMuestraNombreComercial: true });
  assert.deepEqual(preferenciaFacturaSiCambia(false, true), { facturaMuestraNombreComercial: false });
});
