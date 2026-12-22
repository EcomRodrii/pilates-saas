import test from 'node:test';
import assert from 'node:assert/strict';
import { planLimpiezaHuerfanas } from './carpetas-huerfanas-r2.ts';

const k = (estudio: string, ms: number) => `backups/${estudio}/bak-${ms}-abc.json`;

test('solo marca las carpetas de estudios que ya no existen', () => {
  const r = planLimpiezaHuerfanas(
    [k('vivo', 1785553223433), k('vivo', 1788231607446), k('muerto', 1785553223433), k('muerto', 1788231607446), k('otro', 1788231607446)],
    ['vivo'],
  );
  assert.deepEqual(r.huerfanas.map(h => [h.estudio, h.prefijo, h.objetos]), [['muerto', 'backups/muerto/', 2], ['otro', 'backups/otro/', 1]]);
  assert.equal(r.conservadas, 1);
  assert.equal(r.huerfanas[0].masAntigua, '2026-08-01T03:00:23.433Z');
});

test('un estudio vivo cuyo id es prefijo de otro no arrastra a la huérfana ni al revés', () => {
  const r = planLimpiezaHuerfanas([k('studio-1', 1788231607446), k('studio-12', 1788231607446)], ['studio-1']);
  assert.deepEqual(r.huerfanas.map(h => h.prefijo), ['backups/studio-12/']);
});

test('no toca claves fuera de backups/ ni con forma rara', () => {
  const r = planLimpiezaHuerfanas(['temas/x/a.css', 'backups/solo.json', 'backups/a/b/c.json', 'backups//x.json', 'backups/../x.json'], ['vivo']);
  assert.equal(r.huerfanas.length, 0);
  assert.equal(r.claveRara, 4);
});

test('--excluir deja fuera una carpeta huérfana', () => {
  const r = planLimpiezaHuerfanas([k('demo', 1788231607446), k('muerto', 1788231607446)], ['vivo'], ['demo']);
  assert.deepEqual(r.huerfanas.map(h => h.estudio), ['muerto']);
  assert.deepEqual(r.excluidas, ['demo']);
});

test('sin lista de estudios vivos se niega a decidir (evita borrarlo todo)', () => {
  assert.throws(() => planLimpiezaHuerfanas([k('a', 1788231607446)], []), /vacía/);
});
