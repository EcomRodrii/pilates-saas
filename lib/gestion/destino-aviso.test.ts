import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { EVENTOS, plantillaDe } from '../notifications/catalog.ts';
import { capacidadesDe, type RolGestion } from './actor-reglas.ts';
import { pantallaDelAviso, rutaDeManagerDelAviso } from './destino-aviso.ts';
import { pantallaEnMovil } from './direcciones.ts';
import { esRutaDeManager, INICIO_MANAGER } from './rutas.ts';

const quien = (rol: RolGestion) => ({ rol, capacidades: capacidadesDe(rol) });

test('un aviso abre lo suyo: en Manager si lo tiene; si no, su pantalla del panel', () => {
  for (const [enlace, pantalla] of [
    ['/calendario?sesion=ses_1', '/manager/clase/ses_1'],
    ['/calendario', '/manager/agenda'],
    ['/calendario/plazas-libres', '/calendario/plazas-libres'],
    ['/clientas/so-1?rev=c-1', '/manager/clientes/so-1'],
    ['/clientas/so-1?pestana=pagos', '/clientas/so-1?pestana=pagos'],
    ['/clientas', '/manager/clientes'],
    ['/clientas?vista=interesadas', '/clientas?vista=interesadas'],
    ['/cobros', '/manager/cobros'],
    ['/cobros?tab=facturas', '/cobros?tab=facturas'],
    ['/sustituciones', '/manager/equipo'],
    ['/equipo', '/manager/equipo'],
    ['/equipo/verificaciones-network', '/equipo/verificaciones-network'],
    ['/rendimiento', '/rendimiento'],
    ['/mensajeria', '/mensajeria'],
    ['/configuracion?tab=conexiones', '/configuracion?tab=conexiones'],
    ['/configuracion', '/manager/ajustes'],
    ['/productos', '/manager/membresias'],
    ['/productos?tab=regalo', '/productos?tab=regalo'],
    ['/dashboard?peticion=p-1#decidir-plazas-fijas', '/manager/por-aprobar'],
    ['/dashboard#decidir-series', '/manager/renovar'],
    ['/dashboard#decidir-canjes', '/cobros?decidir=1#decidir-canjes'],
    ['/dashboard#decidir-apertura', '/primeros-pasos#decidir-apertura'],
    ['/portal/centro/equipo/agenda', '/manager/agenda'],
    ['/portal/centro/equipo', '/manager/hoy'],
  ]) assert.equal(rutaDeManagerDelAviso(enlace), pantalla, enlace);
});

test('sin saber a dónde, o de fuera de Tentare, a Hoy', () => {
  for (const enlace of [null, '', '/', '/dashboard', '/dashboard#otra', '/portal/centro/bonos', '//otro.example/x', 'https://otro.example/x', 'javascript:alert(1)']) {
    assert.equal(rutaDeManagerDelAviso(enlace), '/manager/hoy', String(enlace));
  }
  // Un id que no lo es no entra en la ruta de Manager.
  assert.equal(rutaDeManagerDelAviso('/calendario?sesion=..%2F..%2Fsuscripcion'), '/manager/agenda');
});

test('ningún aviso del equipo se queda sin sitio: su pantalla existe y es la que se pinta', () => {
  const datos = { slug: 'centro', sesionId: 's-1', socioId: 'so-1', vacanteId: 'v-1', solicitudId: 'sol-1', conversacionId: 'c-1' };
  let vistos = 0;
  for (const tipo of Object.values(EVENTOS)) {
    for (const rol of ['PROPIETARIO', 'MANAGER', 'RECEPCION', 'INSTRUCTOR'] as const) {
      const enlace = plantillaDe(tipo, rol)?.deepLink?.(datos);
      if (!enlace) continue;
      vistos++;
      const destino = rutaDeManagerDelAviso(enlace);
      const { pathname, searchParams } = new URL(destino, 'https://admin.tentare.app');
      if (!pathname.startsWith('/manager/')) {
        assert.ok(['(dashboard)', '(suscripcion)', '.'].some((g) => existsSync(new URL(`../../app/${g}${pathname}/page.tsx`, import.meta.url)))
          || /^\/(suscripcion|studio|network|equipo)/.test(pathname), `${tipo}#${rol}: ${destino} no existe`);
        assert.equal(pantallaEnMovil(pathname, searchParams), null, `${tipo}#${rol}: ${destino}`);
        continue;
      }
      assert.ok(esRutaDeManager(destino), `${tipo}#${rol}: ${destino}`);
      const [, , pantalla, id] = destino.split('/');
      assert.ok(existsSync(new URL(`../../app/manager/(app)/${pantalla}${id ? '/[id]' : ''}/page.tsx`, import.meta.url)), `${tipo}#${rol}: ${destino} no existe`);
    }
  }
  assert.ok(vistos > 40, `solo ${vistos} avisos con enlace`);
});

test('en la campana solo se toca lo que lleva a algún sitio que quien mira puede abrir', () => {
  const recepcion = quien('RECEPCION');
  const propietaria = quien('PROPIETARIO');
  assert.equal(pantallaDelAviso('/calendario?sesion=ses_1', recepcion), '/manager/clase/ses_1');
  assert.equal(pantallaDelAviso('/cobros', recepcion), null);
  assert.equal(pantallaDelAviso('/cobros?tab=deudas', recepcion), '/cobros?tab=deudas');
  assert.equal(pantallaDelAviso('/cobros', propietaria), '/manager/cobros');
  assert.equal(pantallaDelAviso('/cobros?tab=deudas', quien('MANAGER')), null);
  assert.equal(pantallaDelAviso('/sustituciones', recepcion), null);
  assert.equal(pantallaDelAviso('/sustituciones', propietaria), '/manager/equipo');
  assert.equal(pantallaDelAviso('/dashboard#decidir-series', recepcion), '/manager/renovar');
  // La instructora no tiene panel: solo sus pantallas de Manager.
  assert.equal(pantallaDelAviso('/dashboard#decidir-series', quien('INSTRUCTOR')), null);
  assert.equal(pantallaDelAviso('/mensajeria', quien('INSTRUCTOR')), null);
  assert.equal(pantallaDelAviso('/productos', quien('INSTRUCTOR')), null);
  assert.equal(pantallaDelAviso('/productos', recepcion), '/manager/membresias');
  assert.equal(pantallaDelAviso('/calendario?sesion=ses_1', quien('INSTRUCTOR')), '/manager/clase/ses_1');
  assert.equal(pantallaDelAviso('/suscripcion', propietaria, true), null);
  assert.equal(pantallaDelAviso(null, propietaria), null);
  assert.equal(pantallaDelAviso(INICIO_MANAGER, propietaria), null);
});
