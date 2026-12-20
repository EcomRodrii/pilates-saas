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
test('assignPlan de cortesía: la crea el servidor, no crea recibo de cuota, no cobra matrícula ni gasta su promoción', () => {
  const fuente = readFileSync(new URL('../studio-context.tsx', import.meta.url), 'utf8');
  assert.match(fuente, /validarMotivoCortesia\(opciones\.sinCobro\.motivo\)/);
  assert.match(fuente, /const importeCuota = cortesia \? 0 : cicloAlta\?\.importe \?\? 0;/);
  assert.match(fuente, /const primeraVez = !cortesia && \(plan\?\.matricula \?\? 0\) > 0/);
  // La suscripción de cortesía no se inserta desde el navegador: permiso, motivo y auditoría van en el servidor.
  assert.match(fuente, /if \(nueva && \(cortesia \|\| pideExencion\)\) \{\s*const r = cortesia\s*\? await asignarCortesiaServidor\(/);
  assert.match(fuente, /sin cobrarlo \(cortesía: \$\{motivoCortesia\}\)/);
});
