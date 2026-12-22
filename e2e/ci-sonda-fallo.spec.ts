// SONDA TEMPORAL de CI (caso c: fallo aislado). Borrar antes de fusionar.
import { test, expect } from '@playwright/test';

test('sonda: fallo deliberado para probar reintento aislado', () => {
  expect(1).toBe(2);
});
