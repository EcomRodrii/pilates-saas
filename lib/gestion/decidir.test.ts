import { test } from 'node:test';
import assert from 'node:assert/strict';
import { construirEstadoEstudio } from '../estado-estudio.ts';
import { destinoDecidir, visibleEnLaApp } from './decidir.ts';

const PROPIETARIA = { negocio: true, personal: true };
const GERENCIA = { negocio: false, personal: true };

test('lo que tiene pantalla en Manager la abre', () => {
  assert.equal(destinoDecidir({ id: 'recibosFallidos' }, PROPIETARIA), '/manager/cobros');
  assert.equal(destinoDecidir({ id: 'sustitucionesPorDecidir' }, GERENCIA), '/manager/equipo');
  // Aprobar una reserva o una clase fija, y renovar una clase, lo hace cualquiera del equipo.
  for (const [id, ruta] of [['reservasPorAprobar', '/manager/por-aprobar'], ['plazasFijasPorDecidir', '/manager/por-aprobar'], ['seriesPorRenovar', '/manager/renovar']] as const) {
    assert.equal(destinoDecidir({ id }, { negocio: false, personal: false }), ruta);
  }
});

test('a quien no puede abrir la pantalla de Manager no se le manda a ella', () => {
  assert.equal(destinoDecidir({ id: 'recibosFallidos' }, GERENCIA), null);
});

test('ninguna línea saca de Manager', () => {
  assert.equal(destinoDecidir({ id: 'festivosPorDecidir' }, PROPIETARIA), null);
  const e = construirEstadoEstudio({
    reservasPorAprobar: 1, clasesSinInstructora: 1, penalizacionesPorAprobar: 1, devolucionesPorRevisar: 1, canjesPorEntregar: 1, bajasPorRevisar: 1,
    festivosPorDecidir: 1, seriesPorRenovar: 1, plazasFijasPorDecidir: 1, reconciliacionesPorRevisar: 1, doblesCobrosPorRevisar: 1, alertasApertura: 1,
    denunciasPorRevisar: 1, recibosFallidos: 1, jornadasPorRevisar: 1, facturasSinNif: 1, margenGratisDias: 3,
  });
  assert.ok(e.decidir.length >= 15);
  for (const l of e.decidir) assert.match(destinoDecidir(l, PROPIETARIA) ?? '/manager/', /^\/manager\//);
});

test('en la app de iOS no se nombra lo que es una compra', () => {
  const [margen] = construirEstadoEstudio({ margenGratisDias: 3 }).decidir;
  assert.equal(visibleEnLaApp(margen), false);
  assert.equal(visibleEnLaApp({ href: '/cobros?tab=deudas' }), true);
  assert.equal(visibleEnLaApp({ href: null }), true);
});
