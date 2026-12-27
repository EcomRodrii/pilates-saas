import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DESTINO_PLAN, enlaceAlPlan, esDestinoPlan, guardarVueltaAlPlan, irAlPlan, recogerVueltaAlPlan } from './vuelta-al-plan.ts';

const almacen = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};

test('el enlace entra por el login del panel, desde cualquiera de las direcciones públicas', () => {
  for (const u of ['https://tentare.app', 'https://www.tentare.app/', 'https://app.tentare.app', 'https://admin.tentare.app']) {
    const e = new URL(enlaceAlPlan(u));
    assert.equal(e.origin, 'https://admin.tentare.app');
    assert.equal(e.pathname, '/login');
    assert.equal(e.searchParams.get('destino'), DESTINO_PLAN);
  }
  // En local y en las previas no se salta a producción.
  assert.equal(new URL(enlaceAlPlan('http://localhost:3000')).origin, 'http://localhost:3000');
});

test('solo vale ese destino: nada de redirección abierta', () => {
  assert.equal(esDestinoPlan(DESTINO_PLAN), true);
  for (const malo of [null, '', '/configuracion', '/configuracion?tab=plan&x=1', '/configuracion?tab=plan/../..', 'https://malo.example',
    '//malo.example', '/\\malo.example', 'https://admin.tentare.app/configuracion?tab=plan', 'javascript:alert(1)']) {
    assert.equal(esDestinoPlan(malo), false, String(malo));
  }
});

test('quien venía al plan va al plan; una cuenta nueva o de otro producto sigue su camino', () => {
  assert.equal(irAlPlan(true, 'entra'), DESTINO_PLAN);
  assert.equal(irAlPlan(true, undefined), DESTINO_PLAN);
  assert.equal(irAlPlan(true, 'cuenta-nueva'), null);
  assert.equal(irAlPlan(true, 'cuenta-de-otro-producto'), null);
  assert.equal(irAlPlan(false, 'entra'), null);
});

test('la vuelta de Google o Apple: un solo uso y caduca', () => {
  const a = almacen();
  assert.equal(recogerVueltaAlPlan(1000, a), false);
  guardarVueltaAlPlan(true, 1000, a);
  assert.equal(recogerVueltaAlPlan(2000, a), true);
  assert.equal(recogerVueltaAlPlan(2000, a), false);
  guardarVueltaAlPlan(true, 1000, a);
  assert.equal(recogerVueltaAlPlan(1000 + 16 * 60_000, a), false);
  guardarVueltaAlPlan(true, 1000, a);
  guardarVueltaAlPlan(false, 1000, a);
  assert.equal(recogerVueltaAlPlan(1000, a), false);
});

test('el login la usa: la recuerda al llegar, la guarda antes de Google y Apple y la cumple al entrar', () => {
  const s = readFileSync(new URL('../../app/login/login-cliente.tsx', import.meta.url), 'utf8');
  assert.match(s, /esDestinoPlan\(destino\)/);
  assert.equal(s.match(/guardarVueltaAlPlan\(veniaAlPlan\.current\)/g)?.length, 2);
  assert.match(s, /irAlPlan\(veniaAlPlan\.current, resultado\?\.tipo\)/);
});
