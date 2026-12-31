import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ANOS_REGISTRO_SOLICITUD, cierreEfectivo, dictaminar, evidenciaMinima, plazoDeRespuesta, simularPurga, sumarMeses,
  type Fila, type Politica, type Retencion, type Solicitud,
} from './conservacion.ts';

// Política HIPOTÉTICA de las pruebas: ningún plazo vive en el código.
const P: Politica = { studioId: 'a', circuito: 'B2C_ESTUDIO', version: 'prueba', activa: true, aprobacionRef: 'PRUEBA-1', anos: { mercantil: 6, tributaria: 4, accionPersonal: 5, registroSolicitud: ANOS_REGISTRO_SOLICITUD } };
const FACTURA: Fila = {
  id: 'f1', studioId: 'a', circuito: 'B2C_ESTUDIO', categoria: 'factura', supresionPedida: true, enUso: false, retenciones: [],
  causas: [{ tipo: 'mercantil', aplica: true, hito: '2020-03-01' }, { tipo: 'tributaria', aplica: true, hito: '2021-01-30' }, { tipo: 'accionPersonal', aplica: false, hito: null }],
};
const de = (cambios: Partial<Fila>, hoy = '2030-01-01', p: Politica | null = P) => dictaminar({ ...FACTURA, ...cambios }, p, hoy);

test('manda el vencimiento más tardío de las causas documentadas, no la fecha de emisión', () => {
  const r = de({}, '2026-03-01');
  assert.equal(r.vence, '2026-03-01'); // mercantil 2020+6; la tributaria acaba el 2025-01-31
  assert.equal(r.estado, 'bloqueado');
  assert.equal(r.elegible, false);
  assert.equal(de({}, '2026-03-02').estado, 'destruible');
});

test('la tributaria cuenta desde el día siguiente y una interrupción la reinicia', () => {
  const causas = [{ tipo: 'mercantil' as const, aplica: false, hito: null }, { tipo: 'tributaria' as const, aplica: true, hito: '2021-01-30' }];
  const no = FACTURA.causas[2];
  assert.equal(de({ causas: [...causas, no] }).vence, '2025-01-31');
  assert.equal(de({ causas: [causas[0], { ...causas[1], interrupciones: ['2024-06-10'] }, no] }).vence, '2028-06-10');
});

test('hito desconocido, sin decidir o causa sin evaluar: revisión, nunca elegible', () => {
  for (const causas of [
    [{ ...FACTURA.causas[0], hito: null }, ...FACTURA.causas.slice(1)],
    [{ ...FACTURA.causas[0], hito: '2020-02-30' }, ...FACTURA.causas.slice(1)],
    [{ ...FACTURA.causas[0], hito: '9999-12-31' }, ...FACTURA.causas.slice(1)],
    [FACTURA.causas[0], { ...FACTURA.causas[1], aplica: undefined }, FACTURA.causas[2]],
    [FACTURA.causas[0], { ...FACTURA.causas[1], interrupciones: ['ayer'] }, FACTURA.causas[2]],
    FACTURA.causas.slice(0, 2),
    [FACTURA.causas[0]],
    [],
    [{ tipo: 'mercantil' as const, aplica: false, hito: null }, { tipo: 'tributaria' as const, aplica: false, hito: null }, FACTURA.causas[2]],
  ]) {
    const r = de({ causas }, '2099-01-01');
    assert.equal(r.estado, 'revision', JSON.stringify(causas));
    assert.equal(r.elegible, false);
  }
});

test('por defecto nada es elegible: sin política, apagada, sin aprobación, sin plazo o de otro circuito', () => {
  for (const p of [null, { ...P, activa: false }, { ...P, aprobacionRef: null }, { ...P, anos: { ...P.anos, mercantil: null } }, { ...P, circuito: 'SAAS_TENTARE' as const }, { ...P, studioId: 'b' }]) {
    assert.equal(de({}, '2099-01-01', p).elegible, false, JSON.stringify(p));
  }
});

const RETENCION: Retencion = { causa: 'reclamacion', alcance: ['f1'], responsable: 'estudio', revisarEl: '2099-06-01', condicionCierre: 'resolución firme', cerradaEn: null };

test('bono o uso vigente: activo; una retención concreta frena solo lo que alcanza', () => {
  assert.equal(de({ enUso: true }, '2099-01-01').estado, 'activo');
  const filas = [{ ...FACTURA, retenciones: [RETENCION] }, { ...FACTURA, id: 'f2' }];
  assert.deepEqual(simularPurga(filas, 'a', P, '2030-01-01').candidatas, ['f2']);
  assert.equal(de({ retenciones: [RETENCION] }, '2099-01-01').estado, 'limitado_reclamacion');
  const lejana = [{ ...FACTURA, retenciones: [{ ...RETENCION, alcance: ['f1', 'f2'] }] }, { ...FACTURA, id: 'f2' }];
  assert.deepEqual(simularPurga(lejana, 'a', P, '2030-01-01').candidatas, []);
});

test('retención: revisión vencida o datos incompletos no la sueltan; cerrada, se vuelve a calcular', () => {
  assert.deepEqual(de({ retenciones: [{ ...RETENCION, revisarEl: '2029-01-01' }] }).motivos, ['retencion:reclamacion', 'revision_vencida']);
  assert.equal(de({ retenciones: [{ ...RETENCION, responsable: ' ' }] }).estado, 'limitado_reclamacion');
  assert.equal(de({ retenciones: [{ ...RETENCION, cerradaEn: 'ayer' }] }).estado, 'limitado_reclamacion');
  assert.equal(de({ retenciones: [{ ...RETENCION, alcance: [] }] }).estado, 'revision');
  assert.equal(de({ retenciones: [{ ...RETENCION, cerradaEn: '2029-12-01' }] }).estado, 'destruible');
});

test('lo que no consta no cuenta como «no»: uso, reclamación y la fecha de hoy', () => {
  for (const cambios of [{ enUso: undefined }, { retenciones: undefined }] as unknown as Partial<Fila>[]) {
    assert.equal(de(cambios, '2099-01-01').estado, 'revision');
  }
  for (const hoy of ['2026-03-01T00:00:00Z', 'ayer', '']) assert.equal(de({}, hoy).elegible, false, hoy);
});

test('la ficha operativa se retira sin heredar los seis años, y solo si se pidió', () => {
  const ficha: Partial<Fila> = { categoria: 'ficha_operativa', causas: [FACTURA.causas[2]] };
  assert.equal(de({ categoria: 'ficha_operativa', causas: [] }).estado, 'revision'); // nadie lo ha decidido
  assert.equal(de(ficha, '2026-12-29').estado, 'destruible');
  assert.equal(de({ ...ficha, supresionPedida: false }).estado, 'activo');
  assert.equal(de({ categoria: 'ficha_operativa' }, '2099-01-01').estado, 'revision'); // trae causas contables
});

const SOLICITUD: Solicitud = {
  recibida: '2027-01-10', acuseEnviado: '2027-01-10', supresionesEjecutadas: '2027-01-20', retencionesSegregadas: '2027-01-21',
  respuestaFinalEnviada: '2027-02-01', terceros: [{ enviado: '2027-01-20', resultado: '2027-03-15' }],
};
const registro = (s: Partial<Solicitud> | null, hoy = '2099-01-01', p: Politica = P) =>
  de({ categoria: 'registro_solicitud', causas: [], solicitud: s && { ...SOLICITUD, ...s } }, hoy, p);

test('el plazo cuenta desde la última actuación sustantiva: 5 años naturales', () => {
  assert.equal(cierreEfectivo(SOLICITUD, '2099-01-01').fecha, '2027-03-15');
  assert.equal(registro({}, '2032-03-15').estado, 'bloqueado'); // el último día aún no
  assert.equal(registro({}, '2032-03-15').vence, '2032-03-15');
  assert.equal(registro({}, '2032-03-16').estado, 'destruible');
});

test('sin respuesta final o con un tercero pendiente sigue abierta: ni acuse ni envío la cierran', () => {
  for (const s of [{ respuestaFinalEnviada: null }, { terceros: [{ enviado: '2027-01-20', resultado: null }] }, { terceros: undefined },
    { terceros: [{ resultado: null, excepcion: { motivo: ' ', fecha: '2027-02-01' } }] }, { retencionesSegregadas: null }]) {
    const r = registro(s);
    assert.equal(r.estado, 'solicitud', JSON.stringify(s));
    assert.equal(r.elegible, false);
  }
  assert.equal(registro({ terceros: [{ resultado: null, excepcion: { motivo: 'obligación de conservar', fecha: '2027-04-02' } }] }, '2027-05-01').vence, '2032-04-02');
});

test('histórico sin fechas: revisión o abierta, nunca se le imputa un cierre', () => {
  assert.equal(registro(null).estado, 'revision');
  assert.equal(registro({ respuestaFinalEnviada: null, supresionesEjecutadas: null }).vence, null);
  assert.equal(registro({ respuestaFinalEnviada: '2026-01-01' }).elegible, false); // anterior a la recepción
  assert.equal(registro({}, '2027-02-15').estado, 'solicitud'); // un resultado con fecha futura no consta
});

test('bisiesto y sin plazo aprobado', () => {
  const s = { respuestaFinalEnviada: '2028-02-29', terceros: [] };
  assert.equal(registro(s, '2033-02-28').vence, '2033-02-28');
  assert.equal(registro(s, '2033-03-01').estado, 'destruible');
  assert.equal(registro(s, '2099-01-01', { ...P, anos: { ...P.anos, registroSolicitud: null } }).estado, 'revision');
  assert.equal(registro(s, '2099-01-01', { ...P, anos: { ...P.anos, registroSolicitud: 1 } }).estado, 'revision');
});

test('dos circuitos: cada política dictamina solo el suyo y la constancia no lleva datos de la persona', () => {
  const saas: Fila = { ...FACTURA, id: 's1', circuito: 'SAAS_TENTARE' };
  assert.deepEqual(simularPurga([FACTURA, saas], 'a', P, '2030-01-01').candidatas, ['f1']);
  assert.deepEqual(simularPurga([FACTURA, saas], 'a', { ...P, circuito: 'SAAS_TENTARE' }, '2030-01-01').candidatas, ['s1']);
  const b2c = evidenciaMinima('B2C_ESTUDIO', SOLICITUD, '2099-01-01');
  assert.equal(b2c.responsable, 'estudio');
  assert.equal(b2c.papelTentare, 'encargado');
  assert.equal(evidenciaMinima('SAAS_TENTARE', SOLICITUD, '2099-01-01').responsable, 'tentare');
  assert.deepEqual(Object.keys(b2c), ['circuito', 'responsable', 'papelTentare', 'recibida', 'respuestaFinalEnviada', 'cierreEfectivo', 'tercerosComprobados']);
});

test('el simulacro no cruza estudios y una compra sin ficha se trata igual', () => {
  const r = simularPurga([FACTURA, { ...FACTURA, id: 'f2', studioId: 'b' }, { ...FACTURA, id: 'sin-ficha', causas: [] }], 'a', P, '2030-01-01');
  assert.deepEqual(r.candidatas, ['f1']);
  assert.deepEqual(r.enRevision.map((x) => x.id), ['sin-ficha']);
  assert.equal(r.simulacro, true);
});

test('fechas: fin de mes, bisiesto y prórroga solo motivada', () => {
  assert.equal(sumarMeses('2024-02-29', 12), '2025-02-28');
  assert.equal(plazoDeRespuesta('2027-01-31'), '2027-02-28');
  const p = { meses: 2, motivo: 'volumen', comunicadaEn: '2027-02-01' };
  assert.equal(plazoDeRespuesta('2027-01-15', p), '2027-04-15');
  for (const mal of [{ motivo: ' ' }, { meses: 9 }, { comunicadaEn: '2027-02-16' }, { comunicadaEn: '' }]) {
    assert.equal(plazoDeRespuesta('2027-01-15', { ...p, ...mal }), '2027-02-15', JSON.stringify(mal));
  }
});
