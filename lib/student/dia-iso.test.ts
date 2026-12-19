import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDias, hoyISO } from './formato.ts';

test('el día sale YYYY-MM-DD aunque el aparato formatee en-CA de otra manera', () => {
  const desc = Object.getOwnPropertyDescriptor(Intl.DateTimeFormat.prototype, 'format')!;
  Object.defineProperty(Intl.DateTimeFormat.prototype, 'format', { configurable: true, get: () => () => '12/16/2026' });
  try {
    assert.equal(hoyISO(new Date('2026-12-16T16:39:00Z')), '2026-12-16');
    assert.equal(addDias('2026-12-16', 16), '2027-01-01');
  } finally {
    Object.defineProperty(Intl.DateTimeFormat.prototype, 'format', desc);
  }
});

test('el día es el de Madrid, también de madrugada', () => {
  assert.equal(hoyISO(new Date('2026-12-15T23:30:00Z')), '2026-12-16');
});
