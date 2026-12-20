import test from 'node:test';
import assert from 'node:assert/strict';
import { conciliarCopiasR2, fechaDeClaveBackup } from './conciliacion-r2.ts';

const k = (estudio: string, ms: number) => `backups/${estudio}/bak-${ms}-abc.json`;

test('todo cuadra: sin huérfanas ni filas sin fichero', () => {
  const claves = [k('s1', 1785553223433), k('s1', 1788231607446)];
  const r = conciliarCopiasR2(claves, claves);
  assert.deepEqual([r.huerfanas, r.filasSinFichero, r.otrosObjetos, r.huerfanaMasAntigua], [[], [], 0, null]);
  assert.equal(r.totalEnR2, 2);
});

test('detecta una huérfana y su fecha', () => {
  const viva = k('s1', 1796007603703), vieja = k('s1', 1785553223433);
  const r = conciliarCopiasR2([viva, vieja], [viva]);
  assert.deepEqual(r.huerfanas, [vieja]);
  assert.equal(r.huerfanaMasAntigua, '2026-08-01T03:00:23.433Z');
});

test('detecta una fila cuyo fichero no está en R2', () => {
  const a = k('s1', 1796007603703), b = k('s2', 1796094003966);
  assert.deepEqual(conciliarCopiasR2([a], [a, b]).filasSinFichero, [b]);
});

test('los objetos fuera de backups/ no cuentan como copias ni como huérfanos', () => {
  const r = conciliarCopiasR2(['temas/x/index.html', 'temas/x/app.css', k('s1', 1796007603703)], [k('s1', 1796007603703)]);
  assert.equal(r.otrosObjetos, 2);
  assert.deepEqual(r.huerfanas, []);
});

test('la fecha se lee del identificador y una clave rara no da fecha', () => {
  assert.equal(fechaDeClaveBackup(k('s1', 1785553223433)), '2026-08-01T03:00:23.433Z');
  assert.equal(fechaDeClaveBackup('backups/s1/otra-cosa.json'), null);
});
