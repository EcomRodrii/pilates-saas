import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { buscarSecciones, menuDelEquipo, MENU_DE_SERIE, vistasDe, vistasDeLaBarra } from './menu-panel.ts';
import type { RolGestion } from './actor-reglas.ts';
import { ESSENTIAL_HREFS } from '../nav-config.ts';
import { puedeVer } from '../permisos-reglas.ts';

const menu = (rol: RolGestion, enApp = false, estudio = MENU_DE_SERIE) => menuDelEquipo({ rol, estudio, enApp }).flatMap((g) => g.secciones);
const hrefs = (rol: RolGestion, enApp = false) => menu(rol, enApp).flatMap((s) => [s.href, ...s.hijos.map((h) => h.href)]);

test('la propietaria llega desde el móvil a todo lo que tiene en el menú del ordenador', () => {
  const tiene = new Set(hrefs('PROPIETARIO'));
  for (const href of ESSENTIAL_HREFS.filter((h) => !['/dashboard', '/calendario', '/clientas'].includes(h))) {
    const enManager = { '/cobros': '/manager/cobros', '/equipo': '/manager/equipo', '/informes': '/manager/informes' }[href] ?? href;
    assert.ok(tiene.has(enManager), href);
  }
  // Con sus herramientas a un toque, no solo el resumen.
  for (const h of ['/cobros?tab=deudas', '/cobros?tab=facturas', '/equipo/liquidaciones', '/informes?pestana=bonos', '/explorar-funciones']) assert.ok(tiene.has(h), h);
});

test('cada rol ve lo suyo: ni un enlace que el panel le vaya a cerrar', () => {
  for (const rol of ['PROPIETARIO', 'MANAGER', 'RECEPCION'] as const) {
    for (const h of hrefs(rol).filter((x) => !x.startsWith('/manager/'))) assert.ok(puedeVer(rol, h.split('?')[0]), `${rol} ${h}`);
  }
  assert.ok(!hrefs('MANAGER').some((h) => /cobros|informes|cierre/.test(h)));
  assert.ok(hrefs('MANAGER').includes('/manager/equipo'));
  // Recepción cobra en el mostrador: directa a quién debe, sin las cifras del negocio.
  assert.ok(hrefs('RECEPCION').includes('/cobros?tab=deudas'));
  assert.ok(!hrefs('RECEPCION').some((h) => /^\/manager\/(cobros|informes|equipo)/.test(h)));
  assert.deepEqual(menu('INSTRUCTOR'), []);
});

test('el menú es el que el estudio ha elegido en Módulos y en «Tu menú»', () => {
  const elegido = { ocultos: ['/citas'], activados: ['/sustituciones'], orden: ['/mensajeria'] };
  const salen = menu('PROPIETARIO', false, elegido).map((s) => s.href);
  assert.ok(!salen.includes('/citas'));
  assert.ok(salen.includes('/sustituciones'));
  assert.ok(!menu('PROPIETARIO').some((s) => s.href === '/sustituciones'));
});

test('dentro de la app de iOS no se ofrece lo que no se abre en ella', () => {
  const activado = { ocultos: [], activados: ['/network/buscar'], orden: [] };
  assert.ok(!menu('PROPIETARIO', true, activado).some((s) => s.href.startsWith('/network')));
});

test('las otras vistas del calendario y de los clientes cuelgan de su pestaña', () => {
  const v = vistasDeLaBarra('RECEPCION');
  assert.ok(v['/manager/agenda'].some((d) => d.href === '/calendario/plazas-libres'));
  assert.ok(v['/manager/clientes'].some((d) => d.href === '/clientas?vista=interesadas'));
});

test('«Buscar» encuentra una sección por su nombre, por el de antes y por una de sus vistas', () => {
  const g = menuDelEquipo({ rol: 'PROPIETARIO', estudio: MENU_DE_SERIE, enApp: false });
  assert.equal(buscarSecciones(g, 'config')[0]?.href, '/configuracion');
  assert.ok(buscarSecciones(g, 'tarifas').some((d) => d.href.startsWith('/productos')));
  assert.ok(buscarSecciones(g, 'factu').some((d) => d.href === '/cobros?tab=facturas'));
  assert.deepEqual(buscarSecciones(g, 'zzz'), []);
});

test('cada destino del menú es una pantalla que existe', () => {
  const raiz = new URL('../../app/', import.meta.url);
  for (const rol of ['PROPIETARIO', 'MANAGER', 'RECEPCION'] as const) {
    for (const h of [...hrefs(rol), ...Object.values(vistasDeLaBarra(rol)).flat().map((d) => d.href), ...vistasDe('/equipo', rol).map((d) => d.href)]) {
      const ruta = h.split('?')[0].slice(1);
      const carpeta = ruta.startsWith('manager/') ? `manager/(app)/${ruta.slice(8)}` : `(dashboard)/${ruta}`;
      assert.ok(existsSync(new URL(`${carpeta}/page.tsx`, raiz)), `${rol} ${h}`);
    }
  }
});
