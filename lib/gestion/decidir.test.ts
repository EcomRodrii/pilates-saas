import { test } from 'node:test';
import assert from 'node:assert/strict';
import { construirEstadoEstudio } from '../estado-estudio.ts';
import { capacidadesDe, type RolGestion } from './actor-reglas.ts';
import { destinoDecidir, visibleEnLaApp } from './decidir.ts';
import { pantallaEnMovil } from './direcciones.ts';

const quien = (rol: RolGestion) => ({ rol, capacidades: capacidadesDe(rol) });
const TODO = {
  reservasPorAprobar: 1, clasesSinInstructora: 1, penalizacionesPorAprobar: 1, devolucionesPorRevisar: 1, canjesPorEntregar: 1, bajasPorRevisar: 1,
  festivosPorDecidir: 1, seriesPorRenovar: 1, plazasFijasPorDecidir: 1, reconciliacionesPorRevisar: 1, doblesCobrosPorRevisar: 1, alertasApertura: 1,
  denunciasPorRevisar: 1, recibosFallidos: 1, jornadasPorRevisar: 1, facturasSinNif: 1, margenGratisDias: 3, sustitucionesPorDecidir: 1,
  renovacionesSinCobro: 1, automatizacionesEsperando: 1, seguimientosParaHoy: 1, clasesNoDadasPorRevisar: 1, plazasPorDar: 1,
};

test('todo lo que espera a la propietaria se puede decidir desde el móvil, y lleva a donde se decide', () => {
  const lineas = construirEstadoEstudio(TODO).decidir;
  assert.equal(lineas.length, Object.keys(TODO).length);
  for (const l of lineas) {
    const destino = destinoDecidir(l, quien('PROPIETARIO'));
    assert.ok(destino, l.id);
    const url = new URL(destino, 'https://admin.tentare.app');
    if (url.pathname.startsWith('/manager/')) continue;
    // Una pantalla del panel: el servidor no la cambia por la de Manager, que no sabría qué hacer con ella.
    assert.equal(pantallaEnMovil(url.pathname, url.searchParams), null, `${l.id}: ${destino}`);
  }
});

test('lo que se decide en Manager, en Manager; lo demás, en su tarjeta del panel, abierta', () => {
  const de = (id: Parameters<typeof destinoDecidir>[0]['id'], rol: RolGestion = 'PROPIETARIO', href: string | null = null) => destinoDecidir({ id, href }, quien(rol));
  assert.equal(de('sustitucionesPorDecidir', 'MANAGER', '/sustituciones'), '/manager/equipo');
  // Aprobar una reserva o una clase fija, y renovar una clase, lo hace cualquiera del equipo.
  for (const [id, ruta] of [['reservasPorAprobar', '/manager/por-aprobar'], ['plazasFijasPorDecidir', '/manager/por-aprobar'], ['seriesPorRenovar', '/manager/renovar']] as const) {
    assert.equal(de(id, 'RECEPCION'), ruta);
  }
  assert.equal(de('festivosPorDecidir'), '/calendario?decidir=1#decidir-festivos');
  assert.equal(de('canjesPorEntregar', 'RECEPCION'), '/cobros?decidir=1#decidir-canjes');
  assert.equal(de('recibosFallidos', 'PROPIETARIO', '/cobros?tab=deudas'), '/cobros?tab=deudas');
});

test('una plaza por dar abre su clase en Manager, que es donde se ofrece; también en recepción', () => {
  const [linea] = construirEstadoEstudio({ plazasPorDar: 2, plazasPorDarSesionId: 'ses-1' }).decidir;
  for (const rol of ['PROPIETARIO', 'MANAGER', 'RECEPCION'] as const) assert.equal(destinoDecidir(linea, quien(rol)), '/manager/clase/ses-1');
  assert.equal(destinoDecidir({ id: 'plazasPorDar', href: '/calendario' }, quien('PROPIETARIO')), '/manager/agenda');
});

test('a quien no puede abrir la pantalla no se le manda a ella', () => {
  assert.equal(destinoDecidir({ id: 'recibosFallidos', href: '/cobros?tab=deudas' }, quien('MANAGER')), null);
  assert.equal(destinoDecidir({ id: 'sustitucionesPorDecidir', href: '/sustituciones' }, quien('RECEPCION')), null);
});

test('en la app de iOS ni se nombra ni se abre lo que es una compra', () => {
  const [margen] = construirEstadoEstudio({ margenGratisDias: 3 }).decidir;
  assert.equal(visibleEnLaApp(margen), false);
  assert.equal(destinoDecidir(margen, quien('PROPIETARIO'), true), null);
  assert.equal(visibleEnLaApp({ href: '/cobros?tab=deudas' }), true);
  assert.equal(visibleEnLaApp({ href: null }), true);
});
