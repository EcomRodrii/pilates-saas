import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guardarIntencion, intencionDe, leerIntencion, olvidarIntencion, rutaAlta, rutaPago } from './intencion-plan.ts';

function memoria() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } };
}

test('solo Estudio lleva intención, y el intervalo cae en mensual si no es anual', () => {
  assert.deepEqual(intencionDe('ESTUDIO', 'anual'), { plan: 'ESTUDIO', intervalo: 'anual' });
  assert.deepEqual(intencionDe(['ESTUDIO'], undefined), { plan: 'ESTUDIO', intervalo: 'mensual' });
  assert.deepEqual(intencionDe('ESTUDIO', 'semanal'), { plan: 'ESTUDIO', intervalo: 'mensual' });
  for (const plan of ['BASE', 'CADENA', 'estudio', '', null, undefined]) assert.equal(intencionDe(plan, 'anual'), null);
});

test('las rutas conservan la elección; el plan gratis va al alta de siempre', () => {
  assert.equal(rutaAlta('ESTUDIO', 'anual'), '/crear-estudio?plan=ESTUDIO&intervalo=anual');
  assert.equal(rutaAlta('BASE', 'anual'), '/crear-estudio?plan=BASE');
  assert.equal(rutaPago({ plan: 'ESTUDIO', intervalo: 'mensual' }), '/suscripcion?elegir=ESTUDIO&intervalo=mensual');
});

test('se recuerda 7 días y se puede olvidar', () => {
  const d = memoria();
  guardarIntencion({ plan: 'ESTUDIO', intervalo: 'anual' }, 0, d);
  assert.deepEqual(leerIntencion(6 * 86_400_000, d), { plan: 'ESTUDIO', intervalo: 'anual' });
  assert.equal(leerIntencion(8 * 86_400_000, d), null);
  olvidarIntencion(d);
  assert.equal(leerIntencion(0, d), null);
});

test('basura guardada o sin almacenamiento no rompe', () => {
  const d = memoria();
  d.setItem('tentare:alta-intencion-plan', '{no es json');
  assert.equal(leerIntencion(0, d), null);
  assert.equal(leerIntencion(0, null), null);
  assert.doesNotThrow(() => guardarIntencion({ plan: 'ESTUDIO', intervalo: 'mensual' }, 0, null));
});
