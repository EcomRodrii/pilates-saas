import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esFotoQueNoEsta } from './foto-no-esta.ts';

test('solo el «no existe» se trata como «sin foto»; lo demás sigue siendo una avería', () => {
  assert.equal(esFotoQueNoEsta({ message: 'Object not found', statusCode: '404' }), true);
  assert.equal(esFotoQueNoEsta({ message: 'Object not found' }), true);
  assert.equal(esFotoQueNoEsta({ message: 'Internal Server Error', statusCode: '500' }), false);
  assert.equal(esFotoQueNoEsta({ message: 'new row violates row-level security policy', statusCode: '403' }), false);
});
