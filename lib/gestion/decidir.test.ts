import { test } from 'node:test';
import assert from 'node:assert/strict';
import { construirEstadoEstudio } from '../estado-estudio.ts';
import { destinoDecidir, visibleEnLaApp } from './decidir.ts';

const PROPIETARIA = { negocio: true, personal: true };
const GERENCIA = { negocio: false, personal: true };

test('lo que tiene pantalla en Manager no saca de Manager', () => {
  assert.deepEqual(destinoDecidir({ id: 'recibosFallidos', href: '/cobros?tab=deudas' }, PROPIETARIA), { href: '/manager/cobros', fuera: false });
  assert.deepEqual(destinoDecidir({ id: 'sustitucionesPorDecidir', href: '/sustituciones' }, GERENCIA), { href: '/manager/equipo', fuera: false });
  // Aprobar una reserva lo hace cualquiera del equipo.
  assert.deepEqual(destinoDecidir({ id: 'reservasPorAprobar', href: null }, { negocio: false, personal: false }), { href: '/manager/por-aprobar', fuera: false });
});

test('a quien no puede abrir la pantalla de Manager no se le manda a ella', () => {
  assert.deepEqual(destinoDecidir({ id: 'recibosFallidos', href: '/cobros?tab=deudas' }, GERENCIA), { href: '/cobros?tab=deudas', fuera: true });
});

test('una línea sin enlace va a su tarjeta del panel, y todas llevan a algún sitio', () => {
  assert.deepEqual(destinoDecidir({ id: 'festivosPorDecidir', href: null }, PROPIETARIA), { href: '/calendario#decidir-festivos', fuera: true });
  const e = construirEstadoEstudio({
    reservasPorAprobar: 1, clasesSinInstructora: 1, penalizacionesPorAprobar: 1, devolucionesPorRevisar: 1, canjesPorEntregar: 1, bajasPorRevisar: 1,
    festivosPorDecidir: 1, seriesPorRenovar: 1, plazasFijasPorDecidir: 1, reconciliacionesPorRevisar: 1, doblesCobrosPorRevisar: 1, alertasApertura: 1,
    denunciasPorRevisar: 1, recibosFallidos: 1, jornadasPorRevisar: 1, facturasSinNif: 1, margenGratisDias: 3,
  });
  assert.ok(e.decidir.length >= 15);
  for (const l of e.decidir) assert.match(destinoDecidir(l, PROPIETARIA).href, /^\/[a-z]/);
});

test('en la app de iOS no se nombra lo que es una compra', () => {
  const [margen] = construirEstadoEstudio({ margenGratisDias: 3 }).decidir;
  assert.equal(visibleEnLaApp(margen), false);
  assert.equal(visibleEnLaApp({ href: '/cobros?tab=deudas' }), true);
  assert.equal(visibleEnLaApp({ href: null }), true);
});
