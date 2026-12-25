// El control de deriva solo corre en `main` y a diario: sin esto, un cambio en su lista de pendientes no se probaría en el PR.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { motivoInvalida, PENDIENTES_DE_AUTORIZACION, revisarPendientes, veredicto } from '../scripts/comprobar-deriva-migraciones.mjs';

const SCRIPT = fileURLToPath(new URL('../scripts/comprobar-deriva-migraciones.mjs', import.meta.url));
const P = { nombre: 'nueva', fichero: '20260101000000_nueva.sql', sha256: 'aa', pr: 1, motivo: 'apagada', caduca: '2027-01-31', tablas: ['t_nueva'] };
const HUELLAS = { [P.fichero]: 'aa' };
const SIN_BASE = { sinAplicar: [], sinFichero: [] };
const revisar = (cambios: object = {}) =>
  revisarPendientes([P], { huellas: HUELLAS, migraciones: ['base'], tablas: ['socios'], hoy: '2027-01-30', ...cambios });

test('solo falta la pendiente: no es deriva nueva, pero sigue a la vista', () => {
  const v = veredicto(['base', 'nueva'], ['base'], SIN_BASE, [], ['nueva']);
  assert.deepEqual([v.nuevasSinAplicar, v.nuevasSinFichero, v.pendientesDeAutorizacion], [[], [], ['nueva']]);
});

test('⚠️ cualquier otra diferencia sigue en rojo, en los dos sentidos y con nombres parecidos', () => {
  const v = veredicto(['base', 'nueva', 'nueva_v2', 'otra'], ['base', 'fantasma'], SIN_BASE, [], ['nueva']);
  assert.deepEqual(v.nuevasSinAplicar, ['nueva_v2', 'otra']);
  assert.deepEqual(v.nuevasSinFichero, ['fantasma']);
  assert.deepEqual(veredicto(['base'], ['base', 'nueva'], SIN_BASE, [], ['nueva']).nuevasSinFichero, ['nueva'], 'aplicada y sin fichero');
  assert.deepEqual(veredicto(['base', 'nueva'], ['base'], SIN_BASE).nuevasSinAplicar, ['nueva'], 'sin excepción, falla');
});

test('⚠️ la excepción se anula: plazo, contenido, fichero ausente o duplicado', () => {
  assert.equal(motivoInvalida(P, HUELLAS, '2027-01-30'), null);
  assert.match(motivoInvalida(P, HUELLAS, '2027-01-31')!, /plazo/, 'el mismo día límite ya cuenta');
  assert.match(motivoInvalida(P, { [P.fichero]: 'bb' }, '2027-01-01')!, /contenido/);
  assert.match(motivoInvalida(P, {}, '2027-01-01')!, /ya no está/);
  assert.match(motivoInvalida(P, { ...HUELLAS, '20270101000000_nueva.sql': 'cc' }, '2027-01-01')!, /más de un fichero/);
});

test('el job propio: avisa mientras espera y falla cuando hay que actuar', () => {
  assert.deepEqual([revisar().avisos.length, revisar().errores.length], [1, 0]);
  assert.match(revisar({ hoy: '2027-02-10' }).errores[0], /plazo/);
  assert.match(revisar({ tablas: ['socios', 't_nueva'] }).errores[0], /ya existe t_nueva/);
  const aplicada = revisar({ migraciones: ['base', 'nueva'], tablas: ['t_nueva'], hoy: '2027-02-10' });
  assert.deepEqual(aplicada.errores, []);
  assert.match(aplicada.avisos[0], /Borra su entrada/);
});

test('cada pendiente real apunta a su fichero, con su contenido y sus tablas', () => {
  for (const p of PENDIENTES_DE_AUTORIZACION) {
    const sql = readFileSync(new URL(`../supabase/migrations/${p.fichero}`, import.meta.url), 'utf8');
    assert.equal(createHash('sha256').update(sql).digest('hex'), p.sha256, `${p.fichero} ha cambiado: revisa la excepción`);
    const creadas = [...sql.matchAll(/^create table if not exists public\.(\w+)/gm)].map((m) => m[1]);
    assert.deepEqual([...p.tablas].sort(), creadas.sort());
    assert.match(p.caduca, /^\d{4}-\d{2}-\d{2}$/);
  }
});

test('⚠️ el script entero: una lectura vacía de producción falla, no da «todo bien»', () => {
  const correr = (args: string[], input: string) => spawnSync(process.execPath, [SCRIPT, ...args], { input, encoding: 'utf8', env: { PATH: process.env.PATH } });
  assert.notEqual(correr(['--pendientes'], '').status, 0);
  assert.notEqual(correr(['--pendientes'], 'migracion:base\n').status, 0, 'sin tablas, tampoco se ha leído');
  assert.equal(correr(['--autocomprobacion'], '').status, 0);
});
