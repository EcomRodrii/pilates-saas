import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codigoDeError, cuentaEnmascarada, diagnosticoPermitido, resumenMetodos } from './diagnostico-wallet.ts';

test('apagado por defecto: sin lista, lista vacía u otro estudio, nadie lo ve', () => {
  assert.equal(diagnosticoPermitido('estudio-a', undefined), false);
  assert.equal(diagnosticoPermitido('estudio-a', ''), false);
  assert.equal(diagnosticoPermitido('estudio-a', 'estudio-2, estudio-a0'), false);
  assert.equal(diagnosticoPermitido('', ''), false);
  // La única excepción fija y temporal: el estudio del fundador.
  assert.equal(diagnosticoPermitido('studio-1', undefined), true);
  assert.equal(diagnosticoPermitido('studio-10', undefined), false);
  assert.equal(diagnosticoPermitido('estudio-a', 'estudio-2, estudio-a'), true);
});

test('nada en bruto: la cuenta enmascarada y los textos, fijos', () => {
  assert.equal(cuentaEnmascarada('acct_1TveW2FJXbvx0C34'), 'acct_…0C34');
  assert.equal(cuentaEnmascarada('acct_123'), 'acct_…');
  assert.equal(cuentaEnmascarada(null), 'ninguna');
  assert.equal(resumenMetodos({ applePay: { available: true }, secreto: 'x' }), 'Apple Pay sí · Google Pay no');
  assert.equal(resumenMetodos(undefined), 'Apple Pay no · Google Pay no');
  assert.doesNotMatch(codigoDeError('No such account: acct_1TveW2'), /acct_/);
  assert.match(codigoDeError('invalid_request_error'), /^E-PETICION/);
});
