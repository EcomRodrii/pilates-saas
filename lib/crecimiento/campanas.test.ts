import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CAMPANA_AUTOPILOT, desdeDeCampanas, enlaceDeCampana, estadoDeCampana, etiquetaDeCampana, ordenarCampanas,
  resultadosDeCampanas, validarCampana, type CampanaEnlace, type EntradaCampana,
} from './campanas.ts';
import { normalizarOrigen } from '../reservar/origen-llegada.ts';

const campana = (c: Partial<CampanaEnlace>): CampanaEnlace => ({
  id: c.etiqueta ?? 'id', nombre: 'X', canal: 'instagram', etiqueta: 'camp-x', inicio: null, fin: null, gasto: null,
  creadoEn: '2026-12-01T10:00:00Z', ...c,
});

test('etiquetaDeCampana: minúsculas, sin acentos, guiones y dentro de 40', () => {
  assert.equal(etiquetaDeCampana('Tardes de Reformer · martes y jueves', new Set()), 'camp-tardes-de-reformer-martes-y-jueves');
  assert.equal(etiquetaDeCampana('Año nuevo ¡Ñu!', new Set()), 'camp-ano-nuevo-nu');
  assert.equal(etiquetaDeCampana('  ¡¡!!  ', new Set()), 'camp-campana');
  const larga = etiquetaDeCampana('x'.repeat(80), new Set());
  assert.equal(larga.length, 40);
  assert.equal(normalizarOrigen(larga), larga);
  // Sin guion colgando al cortar.
  assert.ok(!etiquetaDeCampana(`${'a'.repeat(34)} b c`, new Set()).endsWith('-'));
});

test('etiquetaDeCampana: no repite una ocupada y sigue cabiendo en 40', () => {
  const ocupadas = new Set(['camp-flyer', 'camp-flyer-2']);
  assert.equal(etiquetaDeCampana('Flyer', ocupadas), 'camp-flyer-3');
  const base = etiquetaDeCampana('x'.repeat(80), new Set());
  const otra = etiquetaDeCampana('x'.repeat(80), new Set([base]));
  assert.notEqual(otra, base);
  assert.ok(otra.length <= 40 && otra.endsWith('-2'));
});

test('enlaceDeCampana: página de reservas con ?ref=', () => {
  assert.equal(enlaceDeCampana('https://tentare.app', '/reservar/mi-estudio', 'camp-flyer'), 'https://tentare.app/reservar/mi-estudio?ref=camp-flyer');
});

test('estadoDeCampana y orden: activas, programadas, finalizadas', () => {
  const hoy = '2026-12-19';
  assert.equal(estadoDeCampana({ inicio: null, fin: null }, hoy), 'activa');
  assert.equal(estadoDeCampana({ inicio: '2026-12-20', fin: null }, hoy), 'programada');
  assert.equal(estadoDeCampana({ inicio: null, fin: '2026-12-18' }, hoy), 'finalizada');
  assert.equal(estadoDeCampana({ inicio: '2026-12-19', fin: '2026-12-19' }, hoy), 'activa');
  const orden = ordenarCampanas([
    campana({ etiqueta: 'camp-fin', fin: '2026-12-01' }),
    campana({ etiqueta: 'camp-prog', inicio: '2027-01-01' }),
    campana({ etiqueta: 'camp-vieja', creadoEn: '2026-11-01T00:00:00Z' }),
    campana({ etiqueta: 'camp-nueva', creadoEn: '2026-12-10T00:00:00Z' }),
  ], hoy).map(c => c.etiqueta);
  assert.deepEqual(orden, ['camp-nueva', 'camp-vieja', 'camp-prog', 'camp-fin']);
});

test('validarCampana: nombre, canal, fechas y gasto', () => {
  const base: EntradaCampana = { nombre: '  Flyer   gimnasio ', canal: 'flyer', inicio: '', fin: '', gasto: '' };
  assert.deepEqual(validarCampana(base), { ok: true, datos: { nombre: 'Flyer gimnasio', canal: 'flyer', inicio: null, fin: null, gasto: null } });
  const gasto = (g: string) => { const r = validarCampana({ ...base, gasto: g }); return r.ok ? r.datos.gasto : r.error; };
  assert.equal(gasto('120'), 120);
  assert.equal(gasto('49,90 €'), 49.9);
  assert.equal(gasto('1.234,50'), 1234.5);
  assert.equal(gasto('12.5'), 12.5);
  assert.match(String(gasto('-3')), /euros/);
  assert.match(String(gasto('doce')), /euros/);
  assert.equal(validarCampana({ ...base, nombre: '' }).ok, false);
  assert.equal(validarCampana({ ...base, nombre: 'x'.repeat(81) }).ok, false);
  assert.equal(validarCampana({ ...base, canal: 'telepatia' }).ok, false);
  assert.equal(validarCampana({ ...base, inicio: '2027-02-01', fin: '2027-01-01' }).ok, false);
  assert.equal(validarCampana({ ...base, inicio: '01/02/2027' }).ok, false);
  // El nombre va al enlace público: ni correos ni teléfonos.
  assert.equal(validarCampana({ ...base, nombre: 'ana@example.com' }).ok, false);
  assert.equal(validarCampana({ ...base, nombre: '+34 612 345 678' }).ok, false);
  assert.equal(validarCampana({ ...base, nombre: 'Flyer Ana 612 345 678' }).ok, false);
  assert.equal(validarCampana({ ...base, nombre: 'Navidad 2026' }).ok, true);
});

test('desdeDeCampanas: el día de la más antigua', () => {
  assert.equal(desdeDeCampanas([]), null);
  assert.equal(desdeDeCampanas([campana({ creadoEn: '2026-12-05T23:30:00Z' }), campana({ creadoEn: '2026-11-30T08:00:00Z' })]), '2026-11-30');
});

test('resultadosDeCampanas: cruza por etiqueta y no inventa ceros', () => {
  const cs = [campana({ etiqueta: 'camp-a', gasto: 60 }), campana({ etiqueta: 'camp-b' })];
  const embudo = [
    { origen: 'camp-a', tipo: 'widget_loaded', n: 100 },
    { origen: 'camp-a', tipo: 'booking_completed', n: 7 },
    { origen: 'web-horario', tipo: 'widget_loaded', n: 50 },
  ];
  const nuevas = [{ origen: 'camp-a', altas: 3, conReserva: 2, conCompra: 1, ingresos30Dias: 45 }];
  const r = resultadosDeCampanas(cs, embudo, nuevas);
  assert.deepEqual(r.get('camp-a'), { visitas: 100, reservas: 7, altas: 3, altasQueReservaron: 2, altasQueCompraron: 1, ingresos30Dias: 45, costePorAlta: 20 });
  assert.deepEqual(r.get('camp-b'), { visitas: 0, reservas: 0, altas: 0, altasQueReservaron: 0, altasQueCompraron: 0, ingresos30Dias: 0, costePorAlta: null });

  // Lectura fallida: null, no cero.
  const sinDatos = resultadosDeCampanas(cs, null, null).get('camp-a');
  assert.deepEqual(sinDatos, { visitas: null, reservas: null, altas: null, altasQueReservaron: null, altasQueCompraron: null, ingresos30Dias: null, costePorAlta: null });

  // Manager: la base oculta el dinero; tampoco se pone 0 a la campaña sin altas.
  const oculto = resultadosDeCampanas(cs, embudo, [{ origen: 'camp-a', altas: 3, conReserva: 2, conCompra: null, ingresos30Dias: null }]);
  assert.equal(oculto.get('camp-a')?.ingresos30Dias, null);
  assert.equal(oculto.get('camp-b')?.ingresos30Dias, null);
  assert.equal(oculto.get('camp-a')?.costePorAlta, 20);
});

test('CAMPANA_AUTOPILOT: su etiqueta es la que generaría el formulario y pasa el CHECK de la tabla', () => {
  assert.equal(CAMPANA_AUTOPILOT.etiqueta, etiquetaDeCampana(CAMPANA_AUTOPILOT.nombre, new Set()));
  assert.match(CAMPANA_AUTOPILOT.etiqueta, /^camp-[a-z0-9-]{1,35}$/);
  assert.equal(normalizarOrigen(CAMPANA_AUTOPILOT.etiqueta), CAMPANA_AUTOPILOT.etiqueta);
});
