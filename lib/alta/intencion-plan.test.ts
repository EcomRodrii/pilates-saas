import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { guardarIntencion, intencionDe, leerIntencion, olvidarIntencion, rutaAlta, rutaPago, rutaLogin, destinoConIntencion, intencionDelMetadato, guardarParaVolver, recogerAlVolver, metadatoDe } from './intencion-plan.ts';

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

test('pasando por /login el plan sigue: en la URL, en la vuelta de Google y en la cuenta', () => {
  const i = { plan: 'ESTUDIO', intervalo: 'anual' } as const;
  assert.equal(rutaLogin(i), '/login?plan=ESTUDIO&intervalo=anual');
  assert.equal(rutaLogin(null), '/login');
  assert.equal(destinoConIntencion(undefined, i), rutaPago(i));
  assert.equal(destinoConIntencion('/dashboard', i), rutaPago(i));
  assert.equal(destinoConIntencion('/invitacion?token=x', i), '/invitacion?token=x');
  assert.equal(destinoConIntencion(undefined, null), '/dashboard');
  assert.deepEqual(intencionDelMetadato(metadatoDe(i, 1000), 2000), i);
  assert.equal(intencionDelMetadato(metadatoDe(i, 1000), 1000 + 8 * 86_400_000), null);
  assert.equal(intencionDelMetadato({ plan: 'ESTUDIO', intervalo: 'anual' }), null);
  assert.equal(intencionDelMetadato({ plan: 'BASE', guardado: 1000 }, 2000), null);
  assert.equal(intencionDelMetadato(null), null);
});

test('la vuelta de Google es de un solo uso, caduca y entrar sin plan borra la anterior', () => {
  const m = new Map<string, string>();
  const donde = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } };
  const i = { plan: 'ESTUDIO', intervalo: 'mensual' } as const;
  guardarParaVolver(i, 1000, donde);
  assert.deepEqual(recogerAlVolver(2000, donde), i);
  assert.equal(recogerAlVolver(2000, donde), null);
  guardarParaVolver(i, 1000, donde);
  assert.equal(recogerAlVolver(1000 + 16 * 60_000, donde), null);
  guardarParaVolver(i, 1000, donde);
  guardarParaVolver(null, 1000, donde);
  assert.equal(recogerAlVolver(2000, donde), null);
});

test('las dos altas borran el plan de la cuenta al montar el estudio', () => {
  for (const f of ['../../app/crear-estudio/alta-nueva.tsx', '../../app/crear-estudio/alta-estudio.tsx']) {
    const alta = readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.match(alta, /setCurrentStudioId\(estudio\.id\);[\s\S]{0,200}updateUser\(\{ data: \{ \[METADATO_PLAN\]: null \} \}\)/, f);
  }
});
