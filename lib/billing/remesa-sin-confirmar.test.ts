import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { avisoSinMarcar, prepararRemesa, type IoRemesa } from './remesa-sepa-reglas.ts';

// Si la respuesta del marcado se pierde, la base pudo marcar igualmente: no hay fichero, y no se puede decir que
// «no se pudo, inténtalo de nuevo» como si no hubiera pasado nada.
const io = (marca: Awaited<ReturnType<IoRemesa['marcar']>>, llamadas: string[]): IoRemesa => ({
  marcar: async () => marca,
  generarXml: () => { llamadas.push('xml'); return ''; },
  desmarcar: async (ids) => { llamadas.push('desmarcar'); return { ok: true, idsActualizados: ids }; },
});

test('respuesta perdida: ni fichero ni deshacer a ciegas, y se avisa de que puede haber quedado marcado', async () => {
  const llamadas: string[] = [];
  const r = await prepararRemesa(['r1'], io({ ok: false, sinConfirmar: true }, llamadas));
  assert.deepEqual(r, { paso: 'SIN_MARCAR', sinConfirmar: true });
  assert.deepEqual(llamadas, []);
  assert.match(avisoSinMarcar(true), /No llegó a ir al banco/);
});

test('rechazo de la base: nada marcado, sin fichero, se puede repetir', async () => {
  const llamadas: string[] = [];
  assert.deepEqual(await prepararRemesa(['r1'], io({ ok: false }, llamadas)), { paso: 'SIN_MARCAR' });
  assert.deepEqual(llamadas, []);
  assert.equal(avisoSinMarcar(false), 'No se pudo preparar la remesa. Inténtalo de nuevo.');
});

test('el botón pasa el «sin confirmar» y usa el aviso', () => {
  const f = readFileSync(join(process.cwd(), 'components/cobros/boton-remesa-sepa.tsx'), 'utf8');
  assert.match(f, /: \{ ok: false, sinConfirmar: res\.sinConfirmar \};/);
  assert.match(f, /setAviso\(avisoSinMarcar\(!!r\.sinConfirmar\),/);
});
