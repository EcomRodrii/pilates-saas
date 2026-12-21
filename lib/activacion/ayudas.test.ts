import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AYUDAS, ayudaDeRuta, ayudaQueToca } from './ayudas.ts';
import { FORMATO_CLAVE } from './eventos.ts';

const base = { pathname: '/calendario', tab: null, rol: 'PROPIETARIO' as const, aprendido: [], uso: {} };

test('cada ayuda es completa, con clave válida y única, y textos que caben', () => {
  const claves = new Set<string>();
  for (const a of AYUDAS) {
    assert.ok(FORMATO_CLAVE.test(a.clave), a.clave);
    assert.ok(!claves.has(a.clave)); claves.add(a.clave);
    assert.ok(a.paraQue.length <= 130 && a.problema.length <= 110 && a.resultado.length <= 110, a.clave);
    assert.ok(a.comoEmpezar.length >= 2 && a.comoEmpezar.length <= 3, a.clave);
    if (a.accion) assert.ok(a.accion.href.startsWith('/'), a.clave);
  }
});

test('la primera vez sale entera; vista o cerrada, solo la puerta para volver a abrirla', () => {
  assert.equal(ayudaQueToca(base)?.estado, 'nueva');
  assert.equal(ayudaQueToca({ ...base, aprendido: [{ clave: 'calendario.clase-recurrente', estado: 'cerrada', hasta: null }] })?.estado, 'cerrada');
  assert.equal(ayudaQueToca({ ...base, aprendido: [{ clave: 'calendario.clase-recurrente', estado: 'vista', hasta: null }] })?.estado, 'cerrada');
});

test('sin saber qué ha cerrado (aún no contesta el servidor), no sale: no se repite lo ya cerrado', () => {
  assert.equal(ayudaQueToca({ ...base, aprendido: null }), null);
});

test('según el rol: el instructor no ve lo de gestión', () => {
  assert.equal(ayudaQueToca({ ...base, pathname: '/productos', rol: 'INSTRUCTOR' }), null);
  assert.equal(ayudaQueToca({ ...base, pathname: '/productos', rol: 'MANAGER' })?.ayuda.clave, 'productos.bonos');
  assert.ok(ayudaQueToca({ ...base, rol: 'INSTRUCTOR' }));
});

test('«Contratadas» tiene su ayuda, solo para quien ve finanzas', () => {
  const en = { ...base, pathname: '/productos', tab: 'contratadas' };
  assert.equal(ayudaQueToca({ ...en, rol: 'PROPIETARIO' })?.ayuda.clave, 'productos.contratadas');
  assert.equal(ayudaQueToca({ ...en, rol: 'RECEPCION' })?.ayuda.clave, 'productos.contratadas');
  assert.equal(ayudaQueToca({ ...en, rol: 'MANAGER' }), null);
  assert.equal(ayudaQueToca({ ...en, rol: 'INSTRUCTOR' }), null);
  // El catálogo sigue con la suya.
  assert.equal(ayudaQueToca({ ...base, pathname: '/productos', tab: 'planes' })?.ayuda.clave, 'productos.bonos');
});

test('no se enseña lo que ya se usa bien', () => {
  assert.equal(ayudaQueToca({ ...base, uso: { clases: true } }), null);
  assert.ok(ayudaQueToca({ ...base, uso: { paquetes: true } }));
});

test('configuración tiene ayuda solo en sus pestañas del registro', () => {
  assert.equal(ayudaDeRuta('/configuracion', null), null);
  assert.equal(ayudaDeRuta('/configuracion', 'cobros'), null);
  assert.equal(ayudaDeRuta('/configuracion', 'reservas')?.clave, 'configuracion.reservas');
  assert.equal(ayudaDeRuta('/configuracion', 'marca')?.clave, 'configuracion.app-estudio');
  assert.equal(ayudaDeRuta('/calendario/importar', null)?.clave, 'calendario.clase-recurrente');
  assert.equal(ayudaDeRuta('/clientas', null), null);
});
