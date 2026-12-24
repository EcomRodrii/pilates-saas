import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { e2eSinBaseDeDatos } from './e2e-sin-base.ts';

const FALSA = 'https://example.supabase.co';

test('solo con la suite E2E y la dirección de mentira', () => {
  assert.equal(e2eSinBaseDeDatos({ E2E_TEST: '1', NEXT_PUBLIC_SUPABASE_URL: FALSA }), true);
});

test('con una base de datos de verdad se lee el tema, aunque E2E_TEST esté puesto', () => {
  assert.equal(e2eSinBaseDeDatos({ E2E_TEST: '1', NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321' }), false);
  assert.equal(e2eSinBaseDeDatos({ E2E_TEST: '1' }), false);
});

test('en producción nunca', () => {
  assert.equal(e2eSinBaseDeDatos({ NEXT_PUBLIC_SUPABASE_URL: FALSA }), false);
});

test('es la misma dirección que usa Playwright', () => {
  assert.match(readFileSync('playwright.config.ts', 'utf8'), /NEXT_PUBLIC_SUPABASE_URL \?\? 'https:\/\/example\.supabase\.co'/);
});
