import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DIAS_POSPONER, ID_APARCABLE, momentoDelEstudio, sumarDias, tarjetasAplicables, tarjetasVisibles, type Hechos,
} from './motor.ts';

const HOY = '2026-12-23';
const base: Hechos = {
  hoy: HOY, obligatoriosPendientes: 0, paginaOculta: false, puedeReservar: { estado: 'SI' }, numSocios: 0, numReservas: 0,
  numPlanesVendibles: 0, tienePlanPrueba: false, automatizacionesActivas: 0, sinVenir30d: 0, hayCentroDeControl: false, modulosQueEsperan: [], edicion: null,
};
const ids = (h: Partial<Hechos>) => tarjetasAplicables({ ...base, ...h }).map(t => t.id);
const todo = () => true;

test('estudio recién registrado: ninguna tarjeta de apertura ni de captación', () => {
  const h = { obligatoriosPendientes: 4, puedeReservar: { estado: 'NO', motivo: 'SIN_CLASE_FUTURA' } as const, sinVenir30d: null };
  assert.deepEqual(ids(h), []);
  assert.equal(momentoDelEstudio({ ...base, ...h }), 'configurando');
});

test('preparada con la página oculta: se pide publicarla y no compartir', () => {
  assert.deepEqual(ids({ paginaOculta: true, puedeReservar: { estado: 'NO', motivo: 'PAGINA_OCULTA' } }), ['pagina-oculta']);
  assert.equal(momentoDelEstudio({ ...base, paginaOculta: true }), 'lista');
});

test('abierta y sin reservas: conseguir la primera', () => {
  assert.deepEqual(ids({}), ['compartir-enlace']);
  assert.equal(momentoDelEstudio(base), 'abierta');
});

test('sin respuesta del servidor no se afirma que esté abierta', () => {
  assert.deepEqual(ids({ puedeReservar: null }), []);
  assert.deepEqual(ids({ puedeReservar: { estado: 'SIN_COMPROBAR', motivo: 'STRIPE' } }), []);
  assert.equal(momentoDelEstudio({ ...base, puedeReservar: null }), 'en-marcha');
});

test('consolidada sin incidencias: nada que enseñar', () => {
  assert.deepEqual(ids({ numReservas: 4000, numSocios: 3000, automatizacionesActivas: 2, numPlanesVendibles: 5, tienePlanPrueba: true }), []);
});

test('la incidencia se retira sola al resolverse y cambia de id al cambiar la causa', () => {
  const mal = ids({ numReservas: 50, puedeReservar: { estado: 'NO', motivo: 'STRIPE_NO_PUEDE' } });
  assert.deepEqual(mal, ['reserva:STRIPE_NO_PUEDE']);
  assert.deepEqual(ids({ numReservas: 50 }), []);
  assert.deepEqual(ids({ numReservas: 50, puedeReservar: { estado: 'NO', motivo: 'SIN_CLASE_FUTURA' } }), ['reserva:SIN_CLASE_FUTURA']);
});

test('lo que se arregla esperando no es una incidencia', () => {
  const [t] = tarjetasAplicables({ ...base, puedeReservar: { estado: 'NO', motivo: 'APERTURA_SUAVE', abreEl: '2027-01-10T00:00:00Z' } });
  assert.equal(t.seccion, 'oportunidad');
  assert.match(t.titulo, /10 de enero/);
});

test('pospuesta vuelve al pasar la fecha; descartada no', () => {
  const h = { ...base };
  const hasta = sumarDias(HOY, DIAS_POSPONER);
  assert.equal(hasta, '2026-12-30');
  const aparcada = { 'compartir-enlace': { hasta, por: 'u', en: HOY } };
  assert.equal(tarjetasVisibles(h, aparcada, todo).length, 0);
  assert.equal(tarjetasVisibles({ ...h, hoy: '2026-12-31' }, aparcada, todo).length, 1);
  assert.equal(tarjetasVisibles({ ...h, hoy: '2030-01-01' }, { 'compartir-enlace': { hasta: null, por: 'u', en: HOY } }, todo).length, 0);
});

test('el rol sin permiso no recibe la tarjeta', () => {
  const h = { ...base, numPlanesVendibles: 2 };
  const sinProductos = tarjetasVisibles(h, {}, href => href !== '/productos').map(t => t.id);
  assert.deepEqual(sinProductos, ['compartir-enlace']);
});

test('todo id que puede salir se puede guardar como aparcado', () => {
  const casos: Partial<Hechos>[] = [
    { paginaOculta: true },
    { puedeReservar: { estado: 'NO', motivo: 'STRIPE_SIN_CUENTA' } },
    { puedeReservar: { estado: 'NO', motivo: 'CIERRE', abreEl: '2027-01-02T00:00:00Z' } },
    { numPlanesVendibles: 1, sinVenir30d: 9, numSocios: 20, numReservas: 3, edicion: { slug: 'invierno-26', nombre: 'Edición', href: '/x' } },
  ];
  for (const c of casos) for (const id of ids(c)) assert.match(id, ID_APARCABLE, id);
});

test('con el Centro de Control delante no se repite «a quién recuperar»', () => {
  const ids = (hayCentroDeControl: boolean) => tarjetasAplicables({ ...base, numSocios: 20, numReservas: 30, sinVenir30d: 9, hayCentroDeControl }).map(t => t.id);
  assert.ok(ids(false).includes('recuperar-clientas'));
  assert.ok(!ids(true).includes('recuperar-clientas'));
});

test('sin veredicto del servidor no se dice ni «abierta» ni «casi lista»', () => {
  for (const puedeReservar of [null, { estado: 'SIN_COMPROBAR' } as const]) {
    assert.equal(momentoDelEstudio({ numReservas: 0, obligatoriosPendientes: 0, paginaOculta: false, puedeReservar }), 'en-marcha');
  }
});

test('el anuncio de recomendación solo sale con lo que los datos justifican', () => {
  const con = (h: Partial<Hechos>) => tarjetasAplicables({ ...base, ...h }).filter(t => t.sabias).map(t => t.id);
  assert.deepEqual(con({ numReservas: 4000, numPlanesVendibles: 5 }), ['clase-de-prueba']);
  assert.deepEqual(con({ numReservas: 4000, numPlanesVendibles: 5, tienePlanPrueba: true }), []);
  assert.deepEqual(con({ numReservas: 4000, numSocios: 40, automatizacionesActivas: 0 }), ['automatizaciones']);
});

test('los módulos que esperan se ofrecen cuando tocan, y a un estudio de siempre nunca', () => {
  const TODOS = ['/citas', '/informes', '/rendimiento', '/festivos', '/apps'];
  // Montando el estudio: solo lo que falta para abrir.
  assert.deepEqual(ids({ modulosQueEsperan: TODOS, obligatoriosPendientes: 3, puedeReservar: { estado: 'NO', motivo: 'SIN_CLASE_FUTURA' } }), []);
  // Abierto y sin reservas: primero compartir; Informes, que no tendría nada que enseñar, todavía no.
  assert.deepEqual(ids({ modulosQueEsperan: TODOS }), ['compartir-enlace', 'modulos']);
  const enMarcha = { numReservas: 4000, numSocios: 3000, automatizacionesActivas: 2, numPlanesVendibles: 5, tienePlanPrueba: true };
  assert.deepEqual(ids({ ...enMarcha, modulosQueEsperan: TODOS }), ['modulo-informes', 'modulos']);
  // Añadido Informes, deja de ofrecerse; añadidos todos, no se dice nada.
  assert.deepEqual(ids({ ...enMarcha, modulosQueEsperan: ['/citas'] }), ['modulos']);
  assert.deepEqual(ids({ ...enMarcha, modulosQueEsperan: [] }), []);
  const texto = (m: string[]) => tarjetasAplicables({ ...base, ...enMarcha, modulosQueEsperan: m }).find(t => t.id === 'modulos')?.texto;
  assert.match(texto(['/citas'])!, /te espera Citas\./);
  assert.match(texto(['/citas', '/festivos'])!, /te esperan Citas y Festivos\./);
});
