import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ESPERAN_EN_MODULOS, MENU_INICIAL_DESDE, cuandoAnadirlo, empiezaConMenuCorto, enumerar, moduloQueEspera, ocultosDeInicio,
} from './menu-inicial.ts';
import { activoEnModulos } from './menu.ts';
import { ESSENTIAL_HREFS, NO_OCULTABLES, MODULOS, bottomNavItems } from '../nav-config.ts';

const NUEVO = { creadoEn: MENU_INICIAL_DESDE, cadenaId: null };

test('un estudio nuevo empieza con lo justo para abrir', () => {
  const ocultos = ocultosDeInicio(NUEVO);
  assert.deepEqual(
    ESSENTIAL_HREFS.filter((h) => activoEnModulos(h, { ocultos, activados: [] })),
    ['/dashboard', '/calendario', '/clientas', '/mensajeria', '/equipo', '/cobros', '/productos', '/configuracion', '/migracion'],
  );
  assert.equal(activoEnModulos('/explorar-funciones', { ocultos, activados: [] }), true, 'Módulos, donde está lo demás');
});

test('a un estudio de siempre, a una sede de cadena o sin fecha legible no se le toca el menú', () => {
  for (const e of [
    { creadoEn: '2026-12-26T22:59:59.000Z', cadenaId: null },
    { creadoEn: '2026-03-01T10:00:00Z' },
    { creadoEn: '2027-02-01T10:00:00Z', cadenaId: 'cadena-1' },
    { creadoEn: 'ayer' }, { creadoEn: null }, {}, null, undefined,
  ]) {
    assert.equal(empiezaConMenuCorto(e), false, JSON.stringify(e));
    assert.deepEqual(ocultosDeInicio(e), []);
  }
  assert.equal(empiezaConMenuCorto({ creadoEn: '2027-02-01T10:00:00+01:00', cadenaId: null }), true);
});

test('lo que espera existe, se puede ocultar y no deja coja la barra del móvil', () => {
  for (const m of ESPERAN_EN_MODULOS) {
    assert.ok(ESSENTIAL_HREFS.includes(m.href), `${m.href}: solo se listan los que el menú enseñaría de serie`);
    assert.ok(!NO_OCULTABLES.includes(m.href), m.href);
    assert.ok(!bottomNavItems.some((i) => i.href === m.href), m.href);
    assert.equal(m.nombre, MODULOS.find((i) => i.href === m.href)?.label, 'se llama como en el menú');
  }
});

test('«Añádelo cuando…»: cada frase encaja detrás y acaba en punto', () => {
  for (const href of [...ESPERAN_EN_MODULOS.map((m) => m.href), '/sustituciones', '/pos', '/cierre']) {
    assert.match(cuandoAnadirlo(href) ?? '', /^cuando .+\.$/, href);
  }
  assert.equal(cuandoAnadirlo('/calendario'), null);
});

test('la pantalla de un módulo que espera, también sus subpáginas', () => {
  assert.equal(moduloQueEspera('/apps/integraciones')?.href, '/apps');
  assert.equal(moduloQueEspera('/informes')?.nombre, 'Informes');
  assert.equal(moduloQueEspera('/calendario'), null);
  assert.equal(moduloQueEspera('/informes-raros'), null);
});

test('enumerar', () => {
  assert.equal(enumerar([]), '');
  assert.equal(enumerar(['Citas']), 'Citas');
  assert.equal(enumerar(['Citas', 'Informes', 'Festivos']), 'Citas, Informes y Festivos');
});

test('el menú se lee y se guarda siempre a través del de partida: guardar otra cosa no lo hace crecer', () => {
  const src = readFileSync(new URL('../layout-data.ts', import.meta.url), 'utf8');
  assert.equal(src.match(/leerConfig\(/g)?.length, 2, 'solo su definición y `leerLayout`');
  assert.match(src, /select\('cadena_id, creado_en'\)/);
  assert.match(readFileSync(new URL('../../components/layout/sidebar.tsx', import.meta.url), 'utf8'), /ocultosDeInicio\(/);
});
