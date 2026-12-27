import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nombreDeEntrada, SCRIPT_ENTRADA } from './entrada-panel.ts';

test('el nombre de la entrada no parte emojis ni lleva tabuladores o saltos', () => {
  assert.equal(nombreDeEntrada('  Luna\tPilates\n '), 'Luna Pilates');
  const largo = nombreDeEntrada(`${'a'.repeat(59)}🧘🧘`);
  assert.ok(largo.endsWith('🧘'), 'el emoji entero');
  assert.equal(Array.from(largo).length, 60);
});

test('la entrada no se pone sobre el alta, el acceso, el pago ni la verificación', () => {
  const m = /!(\/\^.+?\/)\.test/.exec(SCRIPT_ENTRADA);
  assert.ok(m, 'el script sigue mirando la dirección');
  const fuera = new RegExp(m[1].slice(1, -1));
  for (const r of ['/crear-estudio', '/login', '/verificar-acceso', '/suscripcion']) assert.ok(fuera.test(r), r);
  for (const r of ['/dashboard', '/manager/hoy', '/calendario']) assert.ok(!fuera.test(r), r);
});
