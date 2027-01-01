// Domicilio del destinatario en la factura completa. Datos sintéticos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generarFacturaHTML, type FacturaImprimible } from './factura-pdf.ts';
import { DIRECCION_SOCIA_MAX, normalizarDireccionSocia } from './socios/datos-privados.ts';

const base: FacturaImprimible = {
  numeroCompleto: 'A-2027-0001', fechaEmision: '2027-01-01', receptorNombre: 'Persona Inventada',
  receptorNIF: '00000000T', baseImponible: 37.19, tipoIVA: 21, cuotaIVA: 7.81, total: 45,
};
const html = (f: FacturaImprimible) => generarFacturaHTML(f, { nombre: 'Estudio', nif: 'B00000000', direccion: 'Calle Emisor 1' }, null, null);

test('la factura completa imprime el domicilio del receptor, escapado', () => {
  assert.match(html({ ...base, receptorDomicilio: 'Calle <Falsa> 123, 00000 Ciudad' }), /Calle &lt;Falsa&gt; 123, 00000 Ciudad/);
});

test('sin domicilio (simplificada o anterior) no se inventa ni se deja hueco', () => {
  for (const receptorDomicilio of [null, undefined]) {
    const salida = html({ ...base, receptorNIF: null, receptorDomicilio });
    assert.doesNotMatch(salida, /undefined|null/);
  }
});

test('la dirección se guarda en una línea, vacía es null y lo imposible se rechaza', () => {
  assert.equal(normalizarDireccionSocia('  Calle Uno 2\n00000  Ciudad '), 'Calle Uno 2 00000 Ciudad');
  assert.equal(normalizarDireccionSocia('   '), null);
  assert.equal(normalizarDireccionSocia(null), null);
  assert.equal(normalizarDireccionSocia(7), undefined);
  assert.equal(normalizarDireccionSocia('x'.repeat(DIRECCION_SOCIA_MAX + 1)), undefined);
});
