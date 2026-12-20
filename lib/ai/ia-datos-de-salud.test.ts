import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { iaDatosDeSaludActiva, bloqueoIaDatosDeSalud, MENSAJE_IA_SALUD_APAGADA } from './ia-datos-de-salud.ts';

test('apagada por defecto y solo se activa con «si»', () => {
  assert.equal(iaDatosDeSaludActiva({}), false);
  for (const v of ['', 'no', 'true', '1', 'activa']) assert.equal(iaDatosDeSaludActiva({ IA_DATOS_SALUD_ACTIVA: v }), false, v);
  for (const v of ['si', 'SI', ' si ']) assert.equal(iaDatosDeSaludActiva({ IA_DATOS_SALUD_ACTIVA: v }), true, v);
});

test('apagada: 503 con mensaje y código; activa: no bloquea', async () => {
  const r = bloqueoIaDatosDeSalud({});
  assert.ok(r);
  assert.equal(r.status, 503);
  assert.deepEqual(await r.json(), { error: MENSAJE_IA_SALUD_APAGADA, codigo: 'IA_SALUD_APAGADA' });
  assert.equal(bloqueoIaDatosDeSalud({ IA_DATOS_SALUD_ACTIVA: 'si' }), null);
});

// Guarda: las tres rutas que mandan salud a Anthropic llaman al interruptor
// ANTES de leer el cuerpo o de tocar el proveedor. Una ruta nueva de IA con
// datos de salud debe añadirse aquí.
for (const ruta of ['ficha-clinica-socio', 'ficha-clinica-clase', 'instructor-note']) {
  test(`/api/ai/${ruta} llama al interruptor antes de usar la IA`, () => {
    const src = readFileSync(`app/api/ai/${ruta}/route.ts`, 'utf8');
    const iBloqueo = src.indexOf('bloqueoIaDatosDeSalud()');
    assert.ok(iBloqueo > 0, 'falta el interruptor');
    const iCuerpo = src.indexOf('await req.json()');
    const iIA = src.search(/messages\.create|\.messages\.stream/);
    assert.ok(iCuerpo === -1 || iBloqueo < iCuerpo, 'el interruptor debe ir antes de leer el cuerpo');
    assert.ok(iIA === -1 || iBloqueo < iIA, 'el interruptor debe ir antes de llamar a la IA');
  });
}
