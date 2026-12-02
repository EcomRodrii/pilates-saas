import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluarMedidasBanner } from './banner-clase.ts';

test('1600 × 900 vale, y también un 16:9 más grande', () => {
  assert.equal(evaluarMedidasBanner(1600, 900), null);
  assert.equal(evaluarMedidasBanner(1920, 1080), null);
  assert.equal(evaluarMedidasBanner(1599, 900), null);
});
test('una imagen cuadrada o vertical se rechaza diciendo la medida', () => {
  assert.match(evaluarMedidasBanner(1200, 1200)!, /1600 × 900/);
  assert.match(evaluarMedidasBanner(900, 1600)!, /900 × 1600/);
});
test('16:9 pero pequeña se rechaza por borrosa', () => {
  assert.match(evaluarMedidasBanner(800, 450)!, /demasiado pequeño/);
});
test('medidas ilegibles', () => {
  assert.ok(evaluarMedidasBanner(0, 0));
});
