import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { leerFicheroBanco, claveLineaBanco, detectarTipo, resolverDestino, type Candidato } from './banco-ficheros.ts';
import { transicionPermitida, ORIGEN_DE, textoEstadoRemesa } from './remesa-ciclo.ts';

// Ficheros FICTICIOS escritos según el estándar ISO 20022. No son de ningún banco real.
const PAIN002 = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.002.001.03"><CstmrPmtStsRpt>
<GrpHdr><MsgId>ESTADO-1</MsgId><CreDtTm>2026-12-19T09:00:00</CreDtTm></GrpHdr>
<OrgnlGrpInfAndSts><OrgnlMsgId>TENTARE-20261218-1432-ab12</OrgnlMsgId><OrgnlMsgNmId>pain.008.001.02</OrgnlMsgNmId><GrpSts>PART</GrpSts></OrgnlGrpInfAndSts>
<OrgnlPmtInfAndSts><OrgnlPmtInfId>PMT-1</OrgnlPmtInfId>
<TxInfAndSts><OrgnlEndToEndId>rec-ok</OrgnlEndToEndId><TxSts>ACCP</TxSts></TxInfAndSts>
<TxInfAndSts><OrgnlEndToEndId>rec-mal</OrgnlEndToEndId><TxSts>RJCT</TxSts><StsRsnInf><Rsn><Cd>AC01</Cd></Rsn></StsRsnInf></TxInfAndSts>
<TxInfAndSts><OrgnlEndToEndId>rec-raro</OrgnlEndToEndId><TxSts>PDNG</TxSts></TxInfAndSts>
</OrgnlPmtInfAndSts></CstmrPmtStsRpt></Document>`;
const PAIN002_GRUPO = PAIN002.replace('<GrpSts>PART</GrpSts>', '<GrpSts>RJCT</GrpSts><StsRsnInf><Rsn><Cd>FF01</Cd></Rsn></StsRsnInf>');
const CAMT054 = `<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.054.001.02"><BkToCstmrDbtCdtNtfctn><Ntfctn>
<Ntry><Amt Ccy="EUR">55.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><RvslInd>true</RvslInd><BookgDt><Dt>2026-12-22</Dt></BookgDt>
<NtryDtls><TxDtls><Refs><EndToEndId>rec-dev</EndToEndId></Refs><RtrInf><Rsn><Cd>AM04</Cd></Rsn></RtrInf></TxDtls></NtryDtls></Ntry>
<Ntry><Amt Ccy="EUR">10.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><BookgDt><Dt>2026-12-22</Dt></BookgDt><NtryDtls><TxDtls><Refs><EndToEndId>rec-abono</EndToEndId></Refs></TxDtls></NtryDtls></Ntry>
<Ntry><Amt Ccy="EUR">5.00</Amt><RvslInd>true</RvslInd><BookgDt><Dt>2026-12-22</Dt></BookgDt><NtryDtls><TxDtls><Refs><EndToEndId>NOTPROVIDED</EndToEndId></Refs></TxDtls></NtryDtls></Ntry>
</Ntfctn></BkToCstmrDbtCdtNtfctn></Document>`;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

test('pain.002: acepta, rechaza con motivo, ignora estados sin resultado firme', () => {
  assert.equal(detectarTipo(PAIN002), 'pain.002');
  const f = leerFicheroBanco(PAIN002)!;
  assert.equal(f.mensajeOriginal, 'TENTARE-20261218-1432-ab12');
  assert.equal(f.estadoGrupo, null, 'PART no es un resultado firme');
  assert.deepEqual(f.lineas.map(l => [l.endToEndId, l.resultado, l.motivo]), [['rec-ok', 'ACEPTADA', null], ['rec-mal', 'RECHAZADA', 'AC01']]);
  assert.equal(f.noReconocidas, 1);
  const g = leerFicheroBanco(PAIN002_GRUPO)!;
  assert.equal(g.estadoGrupo, 'RECHAZADA');
  assert.equal(g.motivoGrupo, 'FF01');
});

test('camt.054: solo las devoluciones; sin EndToEndId no se aplica nada y se cuenta', () => {
  const f = leerFicheroBanco(CAMT054)!;
  assert.equal(f.tipo, 'camt.054');
  assert.deepEqual(f.lineas, [{ tipo: 'camt.054', endToEndId: 'rec-dev', resultado: 'DEVUELTA', motivo: 'AM04', importeCentimos: 5500, fecha: '2026-12-22' }]);
  assert.equal(f.noReconocidas, 1);
});

test('lo que no es un fichero del banco no se lee', () => {
  assert.equal(leerFicheroBanco('<a>x</a>'), null);
  assert.equal(leerFicheroBanco('no es xml'), null);
});

test('clave de línea: estable y distinta si cambia el hecho', () => {
  const l = leerFicheroBanco(CAMT054)!.lineas[0]!;
  assert.equal(claveLineaBanco(l, sha), claveLineaBanco({ ...l }, sha));
  assert.notEqual(claveLineaBanco(l, sha), claveLineaBanco({ ...l, fecha: '2026-12-23' }, sha));
});

test('ciclo: solo se avanza; el banco solo lo afirma un fichero del banco', () => {
  assert.equal(transicionPermitida('GENERADA', 'DESCARGADA'), true);
  assert.equal(transicionPermitida('ENVIADA', 'DESCARGADA'), false);
  assert.equal(transicionPermitida('ACEPTADA', 'PROCESADA'), true);
  assert.equal(transicionPermitida('PROCESADA', 'RECHAZADA'), false);
  assert.equal(transicionPermitida('RECHAZADA', 'ACEPTADA'), false);
  assert.equal(ORIGEN_DE.ENVIADA, 'registro_manual');
  for (const e of ['ACEPTADA', 'PROCESADA', 'RECHAZADA'] as const) assert.equal(ORIGEN_DE[e], 'fichero_banco');
  assert.match(textoEstadoRemesa('ENVIADA'), /aún no/);
});

const C1: Candidato = { remesa_id: 'rem-1', recibo_id: 'rec-1', importe_centimos: 5500, mensaje_id: 'M1' };
const DEV = { tipo: 'camt.054', resultado: 'DEVUELTA', importeCentimos: 5500 } as const;

test('destino: un recibo y un importe que cuadra', () => {
  assert.deepEqual(resolverDestino([C1], DEV, null), { tipo: 'OK', remesaId: 'rem-1', reciboId: 'rec-1' });
  assert.deepEqual(resolverDestino([], DEV, null), { tipo: 'SIN_RECIBO' });
});
test('destino: dos recibos con el mismo EndToEndId (id recortado a 35) → ambigua, no se toca nada', () => {
  assert.equal(resolverDestino([C1, { ...C1, remesa_id: 'rem-2', recibo_id: 'rec-2' }], DEV, null).tipo, 'AMBIGUA');
});
test('destino: el mismo recibo en dos remesas solo se resuelve si el pain.002 nombra la remesa', () => {
  const dos = [C1, { ...C1, remesa_id: 'rem-2', mensaje_id: 'M2' }];
  assert.equal(resolverDestino(dos, DEV, null).tipo, 'AMBIGUA', 'una devolución camt no dice de qué remesa es');
  const rj = { tipo: 'pain.002', resultado: 'RECHAZADA', importeCentimos: null } as const;
  assert.deepEqual(resolverDestino(dos, rj, 'M2'), { tipo: 'OK', remesaId: 'rem-2', reciboId: 'rec-1' });
  assert.equal(resolverDestino(dos, rj, 'OTRO').tipo, 'AMBIGUA');
});
test('destino: importe distinto o ausente en una devolución → no se aplica', () => {
  assert.equal(resolverDestino([C1], { ...DEV, importeCentimos: 5400 }, null).tipo, 'IMPORTE_INCOMPATIBLE');
  assert.equal(resolverDestino([C1], { ...DEV, importeCentimos: null }, null).tipo, 'SIN_IMPORTE');
  assert.equal(resolverDestino([C1], { tipo: 'pain.002', resultado: 'RECHAZADA', importeCentimos: null }, null).tipo, 'OK');
});
