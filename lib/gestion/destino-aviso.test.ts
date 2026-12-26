import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { EVENTOS, plantillaDe } from '../notifications/catalog.ts';
import { pantallaDelAviso, rutaDeManagerDelAviso } from './destino-aviso.ts';
import { esRutaDeManager } from './rutas.ts';

test('un aviso abre lo suyo en Manager', () => {
  for (const [enlace, pantalla] of [
    ['/calendario?sesion=ses_1', '/manager/clase/ses_1'],
    ['/calendario', '/manager/agenda'],
    ['/clientas/so-1?rev=c-1', '/manager/clientes/so-1'],
    ['/clientas', '/manager/clientes'],
    ['/cobros?tab=facturas', '/manager/cobros'],
    ['/sustituciones', '/manager/equipo'],
    ['/equipo', '/manager/equipo'],
    ['/rendimiento', '/manager/informes'],
    ['/dashboard?peticion=p-1#decidir-plazas-fijas', '/manager/por-aprobar'],
    ['/dashboard#decidir-series', '/manager/renovar'],
    ['/portal/centro/equipo/agenda', '/manager/agenda'],
    ['/portal/centro/equipo', '/manager/hoy'],
  ]) assert.equal(rutaDeManagerDelAviso(enlace), pantalla, enlace);
});

test('lo que no tiene pantalla en Manager, y lo raro, va a Hoy', () => {
  for (const enlace of [null, '/', '/dashboard', '/dashboard#decidir-canjes', '/suscripcion', '/equipo/verificaciones-network', '/configuracion?tab=conexiones', '/portal/centro/bonos', '/mensajeria']) {
    assert.equal(rutaDeManagerDelAviso(enlace), '/manager/hoy', String(enlace));
  }
  // Un id que no lo es no entra en la ruta.
  assert.equal(rutaDeManagerDelAviso('/calendario?sesion=..%2F..%2Fsuscripcion'), '/manager/agenda');
  assert.equal(rutaDeManagerDelAviso('/clientas/%2e%2e'), '/manager/hoy');
});

test('ningún aviso del equipo saca de Manager', () => {
  const datos = { slug: 'centro', sesionId: 's-1', socioId: 'so-1', vacanteId: 'v-1', solicitudId: 'sol-1', conversacionId: 'c-1' };
  let vistos = 0;
  for (const tipo of Object.values(EVENTOS)) {
    for (const rol of ['PROPIETARIO', 'MANAGER', 'RECEPCION', 'INSTRUCTOR'] as const) {
      const enlace = plantillaDe(tipo, rol)?.deepLink?.(datos);
      if (!enlace) continue;
      vistos++;
      const destino = rutaDeManagerDelAviso(enlace);
      assert.ok(esRutaDeManager(destino), `${tipo}#${rol}: ${destino}`);
      const [, , pantalla, id] = destino.split('/');
      assert.ok(existsSync(new URL(`../../app/manager/(app)/${pantalla}${id ? '/[id]' : ''}/page.tsx`, import.meta.url)), `${tipo}#${rol}: ${destino} no existe`);
    }
  }
  assert.ok(vistos > 40, `solo ${vistos} avisos con enlace`);
});

test('en la campana solo se toca lo que lleva a algún sitio que quien mira puede abrir', () => {
  const recepcion = { equipo: true, negocio: false, personal: false };
  const propietaria = { equipo: true, negocio: true, personal: true };
  assert.equal(pantallaDelAviso('/calendario?sesion=ses_1', recepcion), '/manager/clase/ses_1');
  assert.equal(pantallaDelAviso('/cobros', recepcion), null);
  assert.equal(pantallaDelAviso('/cobros', propietaria), '/manager/cobros');
  assert.equal(pantallaDelAviso('/sustituciones', recepcion), null);
  assert.equal(pantallaDelAviso('/sustituciones', propietaria), '/manager/equipo');
  assert.equal(pantallaDelAviso('/dashboard#decidir-series', recepcion), '/manager/renovar');
  assert.equal(pantallaDelAviso('/dashboard#decidir-series', { equipo: false, negocio: false, personal: false }), null);
  // Sin pantalla propia: se lee entero en la campana, sin un toque que deje en el mismo sitio.
  assert.equal(pantallaDelAviso('/configuracion?tab=conexiones', propietaria), null);
  assert.equal(pantallaDelAviso(null, propietaria), null);
});
