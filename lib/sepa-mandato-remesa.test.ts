// ROOM 58 — de mandato a remesa, con datos FICTICIOS (IBAN de prueba válidos, nombres inventados). Encadena las piezas
// reales y puras: la regla de evidencia que aplica la ruta GET /api/cobros/mandatos-sepa/remesa y el generador del
// cuaderno 19.14 que usa el botón de remesa. NO prueba la ruta HTTP ni el banco: eso no se ha ejecutado.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evidenciaVigente, mandatosSinEvidencia } from './billing/evidencia-mandato.ts';
import { construirRemesa, validarIBAN } from './sepa-19-14.ts';

type Fila = { socio_id: string; iban: string; ref_mandato: string; fecha_firma: string; evidencia_tipo: string | null; datos_version: number; evidencia_datos_version: number | null };
const base = { fecha_firma: '2026-12-01', evidencia_tipo: 'PAPEL_FIRMADO_ARCHIVADO' as string | null };
const ana: Fila = { ...base, socio_id: 's-ana', iban: 'ES7921000813610123456789', ref_mandato: 'MND-ANA-1', datos_version: 1, evidencia_datos_version: 1 };
const bea: Fila = { ...base, socio_id: 's-bea', iban: 'ES6621000418401234567891', ref_mandato: 'MND-BEA-1', datos_version: 1, evidencia_datos_version: 1 };
const acreedor = { nombre: 'Estudio Ficticio', titular: 'Titular Ficticia', iban: 'ES9121000418450200051332', idAcreedor: 'ES12ZZZ12345678Z' };
const remesa = (f: Fila[]) => construirRemesa({
  acreedor,
  recibosPendientes: f.map((m, i) => ({ id: `r${i}`, socioId: m.socio_id, importe: 50, concepto: 'Cuota ficticia' })),
  mandatosVigentes: f.map(m => ({ socioId: m.socio_id, iban: m.iban, refMandato: m.ref_mandato, fechaFirma: m.fecha_firma })),
  nombreSocio: id => id, msgId: 'MSG-FICTICIO-1', creDtTm: '2026-12-18T10:00:00', fechaCobro: '2026-12-28',
});

test('los IBAN de prueba son válidos (mod-97)', () => {
  for (const m of [ana, bea]) assert.equal(validarIBAN(m.iban), true);
});

test('estudio que EXIGE evidencia: con evidencia vigente se genera el fichero con su mandato y fecha', () => {
  assert.deepEqual(mandatosSinEvidencia([ana, bea], true), []);
  const r = remesa([ana, bea]);
  assert.equal(r.nAdeudos, 2);
  assert.match(r.xml, /MND-ANA-1/); assert.match(r.xml, /MND-BEA-1/); assert.match(r.xml, /2026-12-01/);
});

test('estudio que EXIGE evidencia: un mandato sin evidencia bloquea TODA la remesa y dice cuál', () => {
  const sinEvidencia: Fila = { ...bea, evidencia_tipo: null, evidencia_datos_version: null };
  const sin = mandatosSinEvidencia([ana, sinEvidencia], true);
  assert.deepEqual(sin.map(m => m.socio_id), ['s-bea']);
});

test('cambiar IBAN, referencia o fecha sube la versión de datos: la evidencia anterior deja de valer (la BD lo decide, 03-pruebas)', () => {
  const tras: Fila = { ...ana, iban: 'ES6621000418401234567891', datos_version: 2 }; // evidencia_datos_version sigue en 1
  assert.equal(evidenciaVigente(tras), false);
  assert.deepEqual(mandatosSinEvidencia([tras], true).map(m => m.socio_id), ['s-ana']);
  assert.equal(evidenciaVigente({ ...tras, evidencia_datos_version: 2 }), true); // acreditada la modificación
});

test('estudio que NO exige evidencia: nada cambia, ni siquiera con mandatos sin evidencia (por defecto)', () => {
  const sinEvidencia: Fila = { ...ana, evidencia_tipo: null, evidencia_datos_version: null };
  assert.deepEqual(mandatosSinEvidencia([sinEvidencia], false), []);
  assert.equal(remesa([sinEvidencia]).nAdeudos, 1);
});

test('un recibo cuya cliente no tiene mandato vigente queda fuera de la remesa y se cuenta', () => {
  const r = construirRemesa({
    acreedor, recibosPendientes: [{ id: 'r9', socioId: 's-zoe', importe: 30, concepto: 'x' }], mandatosVigentes: [],
    nombreSocio: id => id, msgId: 'MSG-FICTICIO-2', creDtTm: '2026-12-18T10:00:00', fechaCobro: '2026-12-28',
  });
  assert.equal(r.nAdeudos, 0); assert.equal(r.sinMandato, 1);
});
