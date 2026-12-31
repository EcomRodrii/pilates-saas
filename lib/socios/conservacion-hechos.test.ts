import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cierreEfectivo, dictaminar, type Politica } from './conservacion.ts';
import { enUsoComprobado, filaDeDocumento, retencionDesdeBd, solicitudDesdeBd, type FilaSupresionBd } from './conservacion-hechos.ts';

const NADA = { bonosVigentes: 0, reservasFuturas: 0, disputasAbiertas: 0, devolucionesSinCerrar: 0 };
const SUP: FilaSupresionBd = { ejecutada_en: '2027-01-20T10:00:00Z', terceros_pendientes: [], terceros_revisados_en: '2027-01-20T10:00:00Z', terceros_verificados_en: '2027-01-20T10:00:00Z' };

test('una consulta que falta no cuenta como cero', () => {
  assert.equal(enUsoComprobado(NADA), false);
  assert.equal(enUsoComprobado({ ...NADA, reservasFuturas: null }), undefined);
  assert.equal(enUsoComprobado({ ...NADA, reservasFuturas: null, bonosVigentes: 1 }), true);
});

test('con el esquema de hoy ninguna solicitud se da por cerrada', () => {
  const s = solicitudDesdeBd({ solicitada_en: '2027-01-10T09:00:00Z' }, SUP);
  assert.deepEqual(cierreEfectivo(s, '2099-01-01').falta, ['retenciones_segregadas', 'respuesta_final']);
});

test('con las columnas propuestas se cierra, en el día del estudio', () => {
  const s = solicitudDesdeBd({ solicitada_en: '2027-01-10T23:30:00Z', retenciones_segregadas_en: '2027-01-21T10:00:00Z', respuesta_final_enviada_en: '2027-02-01T23:30:00Z' }, SUP);
  assert.equal(s.recibida, '2027-01-11');
  assert.equal(cierreEfectivo(s, '2099-01-01').fecha, '2027-02-02');
});

test('terceros: pendiente, sin verificar o sin supresión no se dan por resueltos', () => {
  const sol = { solicitada_en: '2027-01-10T09:00:00Z' };
  assert.deepEqual(solicitudDesdeBd(sol, { ...SUP, terceros_pendientes: [{ tercero: 'stripe_customer' }] }).terceros, [{ resultado: null }]);
  assert.equal(solicitudDesdeBd(sol, { ...SUP, terceros_verificados_en: null }).terceros, undefined);
  assert.equal(solicitudDesdeBd(sol, null).terceros, undefined);
});

test('retención cerrada llega como día; abierta o ilegible no se da por cerrada', () => {
  const r = { causa: 'reclamacion' as const, filas: ['f1'], responsable: 'u1', revisar_el: '2027-06-01', condicion_cierre: 'resolución' };
  assert.equal(retencionDesdeBd({ ...r, cerrada_en: '2027-03-01T23:30:00Z' }).cerradaEn, '2027-03-02');
  assert.equal(retencionDesdeBd({ ...r, cerrada_en: null }).cerradaEn, null);
  assert.equal(retencionDesdeBd({ ...r, cerrada_en: 'ayer' }).cerradaEn, 'ayer');
});

test('BLOQUEO: una factura no tiene hitos contables en la base, así que queda en revisión', () => {
  const P: Politica = { studioId: 'a', circuito: 'B2C_ESTUDIO', version: 'prueba', activa: true, aprobacionRef: 'PRUEBA-1', anos: { mercantil: 6, tributaria: 4, accionPersonal: 5, registroSolicitud: 5 } };
  const fila = filaDeDocumento({ id: 'f1', studioId: 'a', circuito: 'B2C_ESTUDIO', categoria: 'factura', supresionPedida: true, uso: NADA, retenciones: [] });
  const r = dictaminar(fila, P, '2099-01-01');
  assert.equal(r.estado, 'revision');
  assert.deepEqual(r.motivos, ['sin_decidir:mercantil', 'sin_decidir:tributaria', 'sin_decidir:accionPersonal']);
  // Sin registro de retenciones, tampoco se da por hecho que no hay ninguna.
  assert.equal(dictaminar({ ...fila, retenciones: undefined }, P, '2099-01-01').estado, 'revision');
});
