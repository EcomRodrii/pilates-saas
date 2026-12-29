import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gruposDeConfiguracion, gruposDelPanel } from './menu-panel.ts';
import { pantallaEnMovil } from './direcciones.ts';
import { puedeVer } from '../permisos-reglas.ts';
import type { QuienMira } from './destino-aviso.ts';
import type { MenuDelEstudio } from '../modulos/items-del-menu.ts';

const MENU: MenuDelEstudio = { panelNuevo: false, ocultos: new Set(), activados: [], modo: 'avanzado', orden: [] };

const equipo = (rol: QuienMira['rol']): QuienMira => ({ rol, capacidades: { equipo: rol !== 'INSTRUCTOR', negocio: rol === 'PROPIETARIO', personal: rol === 'PROPIETARIO' || rol === 'MANAGER' } });
const hrefs = (grupos: Array<{ enlaces: Array<{ href: string }> }>) => grupos.flatMap((g) => g.enlaces.map((e) => e.href));

test('la propietaria llega a tipos de clase, notificaciones, cuotas y cada sección de Configuración', () => {
  const config = hrefs(gruposDeConfiguracion(equipo('PROPIETARIO')));
  for (const h of ['/configuracion?tab=clases&abrir=tipos-de-clase', '/configuracion?tab=comunicacion&abrir=avisos-del-movil',
    '/configuracion?tab=comunicacion', '/configuracion?tab=reservas', '/configuracion?tab=cobros', '/configuracion/usuarios']) {
    assert.ok(config.includes(h), h);
  }
  const panel = hrefs(gruposDelPanel(equipo('PROPIETARIO'), MENU));
  for (const h of ['/productos?tab=contratadas', '/cobros?tab=facturas', '/mensajeria', '/sustituciones', '/festivos']) assert.ok(panel.includes(h), h);
});

test('todo lo que se ofrece abre el panel en el teléfono, no una pantalla corta de Manager', () => {
  for (const href of [...hrefs(gruposDeConfiguracion(equipo('PROPIETARIO'))), ...hrefs(gruposDelPanel(equipo('PROPIETARIO'), MENU))]) {
    const u = new URL(href, 'https://admin.tentare.app');
    assert.equal(pantallaEnMovil(u.pathname, u.searchParams), null, href);
  }
});

test('cada rol ve solo lo suyo', () => {
  assert.deepEqual(gruposDelPanel(equipo('INSTRUCTOR'), MENU), []);
  assert.deepEqual(gruposDeConfiguracion(equipo('INSTRUCTOR')), []);
  // Recepción tiene Configuración cerrada en el panel.
  assert.deepEqual(gruposDeConfiguracion(equipo('RECEPCION')), []);
  for (const rol of ['MANAGER', 'RECEPCION'] as const) {
    for (const h of hrefs(gruposDelPanel(equipo(rol), MENU))) assert.ok(puedeVer(rol, h.split('?')[0]), `${rol} ${h}`);
  }
  const gerencia = hrefs(gruposDeConfiguracion(equipo('MANAGER')));
  assert.ok(gerencia.includes('/configuracion?tab=clases&abrir=tipos-de-clase'));
  assert.ok(!gerencia.includes('/configuracion?tab=cobros') && !gerencia.some((h) => h.includes('avisos-del-movil')));
});

test('en la app de iOS no se ofrece lo que allí no se abre', () => {
  assert.ok(!hrefs(gruposDelPanel(equipo('PROPIETARIO'), MENU, true)).some((h) => h.startsWith('/network')));
});

test('lo que el estudio ocultó no vuelve a aparecer en el móvil, ni sus vistas; y manda «Módulos» o «Esencial / Todo»', () => {
  const ver = (m: Partial<MenuDelEstudio>) => hrefs(gruposDelPanel(equipo('PROPIETARIO'), { ...MENU, ...m }));
  assert.ok(ver({}).includes('/sustituciones'));
  assert.ok(!ver({ ocultos: new Set(['/cobros']) }).some((h) => h.startsWith('/cobros')));
  assert.ok(!ver({ modo: 'esencial' }).includes('/sustituciones'));
  assert.ok(!ver({ panelNuevo: true }).includes('/sustituciones'));
  assert.ok(ver({ panelNuevo: true, activados: ['/sustituciones'] }).includes('/sustituciones'));
  assert.ok(ver({ panelNuevo: true }).includes('/explorar-funciones'));
});

test('los ajustes de cada día salen a un toque, agrupados por tarea', () => {
  const grupos = gruposDeConfiguracion(equipo('PROPIETARIO'));
  assert.deepEqual(grupos.map((g) => g.titulo), ['Clases y horario', 'Reservas', 'Cobros y bonos', 'Avisos', 'Toda la configuración']);
  assert.ok(hrefs(grupos).includes('/configuracion?tab=reservas#cancelar-y-recuperar'));
  // Gerencia: solo lo de la operación de su sede.
  assert.deepEqual(gruposDeConfiguracion(equipo('MANAGER')).map((g) => g.titulo), ['Clases y horario', 'Toda la configuración']);
});

test('cada ajuste tiene una sola entrada: ni repetido entre grupos ni con la fila de «Tu estudio»', () => {
  const tuEstudio = readFileSync(new URL('../../components/manager/TuEstudio.tsx', import.meta.url), 'utf8');
  const filas = [...tuEstudio.matchAll(/<Fila Icono=\{\w+\} texto="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(filas, ['Datos del estudio', 'Horario', 'Salas', 'Cerrar el centro']);
  for (const rol of ['PROPIETARIO', 'MANAGER'] as const) {
    const textos = [...filas, ...gruposDeConfiguracion(equipo(rol)).flatMap((g) => g.enlaces.map((e) => e.texto))];
    assert.deepEqual(textos.filter((t, i) => textos.indexOf(t) !== i), [], rol);
  }
  // Y nada se pierde: desde cada hoja se llega a su tarjeta del panel.
  for (const tarjeta of ['horario', 'salas', 'cerrar-el-centro']) assert.match(tuEstudio, new RegExp(`<EnElPanel tarjeta="${tarjeta}"`));
});
