import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validarMotivoCortesia } from './cortesia.ts';

test('el motivo es obligatorio y se normaliza', () => {
  assert.deepEqual(validarMotivoCortesia('  compensación   por clase cancelada '), { ok: true, motivo: 'compensación por clase cancelada' });
  for (const malo of [undefined, null, 42, '', '  ', 'ab', 'x'.repeat(201)]) {
    assert.equal(validarMotivoCortesia(malo).ok, false, String(malo));
  }
});

// `assignPlan` vive en un contexto de React: lo que no puede cambiar sin decidirlo se fija en el código.
test('assignPlan: todo el alta la hace el servidor (cortesía sin recibo ni matrícula; sin escrituras sueltas desde el navegador)', () => {
  const fuente = readFileSync(new URL('../studio-context.tsx', import.meta.url), 'utf8');
  const ini = fuente.indexOf('async function assignPlan(');
  const fin = fuente.indexOf('async function cambiarAlRenovar(');
  const cuerpo = fuente.slice(ini, fin);
  assert.match(cuerpo, /validarMotivoCortesia\(opciones\.sinCobro\.motivo\)/);
  assert.match(cuerpo, /const importeCuota = cortesia \? 0 : cicloAlta\.importe;/);
  assert.match(cuerpo, /modo: cortesia \? 'CORTESIA' : pideExencion \? 'EXIMIR' : 'NORMAL'/);
  assert.match(cuerpo, /await asignarPlanServidor\(\{/);
  for (const suelta of ['dbInsertSuscripcion(', 'dbInsertRecibo(', 'dbReservarMatricula(', 'dbUpdateSuscripcion(']) {
    assert.ok(!cuerpo.includes(suelta), `assignPlan no escribe por su cuenta: ${suelta}`);
  }
  assert.match(cuerpo, /sin cobrarlo \(cortesía: \$\{motivoCortesia\}\)/);
});
