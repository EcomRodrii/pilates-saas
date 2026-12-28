import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gruposDeConfiguracion, gruposDelPanel } from './menu-panel.ts';
import { pantallaEnMovil } from './direcciones.ts';
import type { QuienMira } from './destino-aviso.ts';

const equipo = (rol: QuienMira['rol']): QuienMira => ({ rol, capacidades: { equipo: rol !== 'INSTRUCTOR', negocio: rol === 'PROPIETARIO', personal: rol === 'PROPIETARIO' || rol === 'MANAGER' } });
const hrefs = (grupos: Array<{ enlaces: Array<{ href: string }> }>) => grupos.flatMap((g) => g.enlaces.map((e) => e.href));

test('la propietaria llega a tipos de clase, notificaciones, cuotas y cada sección de Configuración', () => {
  const config = hrefs(gruposDeConfiguracion(equipo('PROPIETARIO')));
  for (const h of ['/configuracion?tab=clases&abrir=tipos-de-clase', '/configuracion?tab=comunicacion&abrir=avisos-del-movil',
    '/configuracion?tab=comunicacion', '/configuracion?tab=reservas', '/configuracion?tab=cobros', '/configuracion/usuarios']) {
    assert.ok(config.includes(h), h);
  }
  const panel = hrefs(gruposDelPanel(equipo('PROPIETARIO')));
  for (const h of ['/productos?tab=contratadas', '/cobros?tab=facturas', '/mensajeria', '/sustituciones', '/festivos']) assert.ok(panel.includes(h), h);
});

test('todo lo que se ofrece abre el panel en el teléfono, no una pantalla corta de Manager', () => {
  for (const href of [...hrefs(gruposDeConfiguracion(equipo('PROPIETARIO'))), ...hrefs(gruposDelPanel(equipo('PROPIETARIO')))]) {
    const u = new URL(href, 'https://admin.tentare.app');
    assert.equal(pantallaEnMovil(u.pathname, u.searchParams), null, href);
  }
});

test('cada rol ve solo lo suyo', () => {
  assert.deepEqual(gruposDelPanel(equipo('INSTRUCTOR')), []);
  assert.deepEqual(gruposDeConfiguracion(equipo('INSTRUCTOR')), []);
  const recepcion = hrefs(gruposDeConfiguracion(equipo('RECEPCION')));
  assert.ok(!recepcion.some((h) => h.includes('tab=cobros') || h.includes('usuarios')));
  const gerencia = hrefs(gruposDeConfiguracion(equipo('MANAGER')));
  assert.ok(gerencia.includes('/configuracion?tab=clases&abrir=tipos-de-clase'));
  assert.ok(!gerencia.includes('/configuracion?tab=cobros') && !gerencia.some((h) => h.includes('avisos-del-movil')));
});

test('en la app de iOS no se ofrece lo que allí no se abre', () => {
  assert.ok(!hrefs(gruposDelPanel(equipo('PROPIETARIO'), true)).some((h) => h.startsWith('/network')));
});
