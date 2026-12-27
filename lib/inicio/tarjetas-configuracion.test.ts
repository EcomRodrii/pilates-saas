import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rutaPuestaEnMarcha, type DatosRuta } from '../guia/ruta-puesta-en-marcha.ts';
import { columnaDeTarjeta, tarjetasDeConfiguracion, textoTareas } from './tarjetas-configuracion.ts';

const VACIOS: DatosRuta = {
  estudio: false, salas: false, instructoras: false, tipos: false, tarifas: false, cobros: false,
  horario: false, alumnas: false, marca: false, primeraReserva: false,
  cuenta: true, estudioCreado: true, datosBasicos: true,
};

test('las dos reglas son UNA tarjeta con «N de 2 tareas» y las demás, una por paso', () => {
  const t = tarjetasDeConfiguracion(rutaPuestaEnMarcha(VACIOS));
  assert.equal(t.length, 11);
  const reglas = t.filter(x => x.id === 'reglas');
  assert.equal(reglas.length, 1);
  assert.deepEqual(reglas[0].tareas, { hechas: 0, total: 2 });
  assert.equal(textoTareas(reglas[0].tareas!), '0 de 2 tareas completadas');
});

test('las reglas se dan por hechas solo cuando se han revisado las dos', () => {
  const una = tarjetasDeConfiguracion(rutaPuestaEnMarcha({ ...VACIOS, saltados: ['reglas-reserva'] })).find(x => x.id === 'reglas')!;
  assert.equal(una.estado, 'pendiente');
  assert.deepEqual(una.tareas, { hechas: 1, total: 2 });
  const dos = tarjetasDeConfiguracion(rutaPuestaEnMarcha({ ...VACIOS, saltados: ['reglas-reserva', 'reglas-cancelacion'] })).find(x => x.id === 'reglas')!;
  assert.equal(dos.estado, 'hecha');
});

test('el estado sale de los datos: lo hecho es «hecha» y solo un paso es «ahora»', () => {
  const t = tarjetasDeConfiguracion(rutaPuestaEnMarcha({ ...VACIOS, estudio: true, salas: true }));
  assert.equal(t.find(x => x.id === 'salas')!.estado, 'hecha');
  assert.equal(t.filter(x => x.estado === 'ahora').length, 1);
  assert.equal(t.find(x => x.id === 'horario')!.estado, 'bloqueada');
});

test('un paso hecho no se puede saltar y uno que no es saltable tampoco', () => {
  const t = tarjetasDeConfiguracion(rutaPuestaEnMarcha({ ...VACIOS, estudio: true }));
  assert.deepEqual(t.find(x => x.id === 'estudio')!.saltables, []);
  assert.deepEqual(t.find(x => x.id === 'salas')!.saltables, []);
  assert.deepEqual(t.find(x => x.id === 'marca')!.saltables, ['marca']);
});

test('la última fila corta va centrada en la rejilla de 6 columnas', () => {
  // 11 tarjetas: tres filas completas y una última de dos → columnas 2 y 4.
  assert.equal(columnaDeTarjeta(0, 11), null);
  assert.equal(columnaDeTarjeta(8, 11), null);
  assert.equal(columnaDeTarjeta(9, 11), 2);
  assert.equal(columnaDeTarjeta(10, 11), 4);
  // 7 tarjetas (como Shopify): la séptima sola, en la 3.
  assert.equal(columnaDeTarjeta(6, 7), 3);
  assert.equal(columnaDeTarjeta(5, 7), null);
  assert.equal(columnaDeTarjeta(2, 9), null);
});

// ── Las reglas se dan por revisadas con lo guardado en el estudio (2-dic-2026) ──
import { pasosDeReglasTocados } from '../guia/reglas-tocadas.ts';

test('sin tocar nada, 0 de 2: los valores de serie no cuentan como revisados', () => {
  assert.deepEqual(pasosDeReglasTocados({}), []);
  assert.deepEqual(pasosDeReglasTocados(null), []);
  const t = tarjetasDeConfiguracion(rutaPuestaEnMarcha({ ...VACIOS, saltados: pasosDeReglasTocados({}) })).find(x => x.id === 'reglas')!;
  assert.deepEqual(t.tareas, { hechas: 0, total: 2 });
  assert.equal(t.estado, 'pendiente');
});

test('reglas guardadas, otro navegador (sin localStorage) → 2 de 2', () => {
  const estudio = { cancelacionVentanaHoras: 24, reservaVentanaMinimaMinutos: 60 };
  const saltados = pasosDeReglasTocados(estudio);
  assert.deepEqual(saltados, ['reglas-reserva', 'reglas-cancelacion']);
  const t = tarjetasDeConfiguracion(rutaPuestaEnMarcha({ ...VACIOS, saltados })).find(x => x.id === 'reglas')!;
  assert.deepEqual(t.tareas, { hechas: 2, total: 2 });
  assert.equal(t.estado, 'hecha');
});

test('si solo cambió las de cancelación, es 1 de 2', () => {
  const saltados = pasosDeReglasTocados({ penalizacionImporteEur: 5 });
  assert.deepEqual(saltados, ['reglas-cancelacion']);
  const t = tarjetasDeConfiguracion(rutaPuestaEnMarcha({ ...VACIOS, saltados })).find(x => x.id === 'reglas')!;
  assert.deepEqual(t.tareas, { hechas: 1, total: 2 });
});

test('la marca guardada en el estudio (otro dispositivo) también vale, y el texto dice cómo se completa', () => {
  const t = tarjetasDeConfiguracion(rutaPuestaEnMarcha({ ...VACIOS, saltados: ['reglas-reserva', 'reglas-cancelacion'] })).find(x => x.id === 'reglas')!;
  assert.equal(t.estado, 'hecha');
  assert.match(t.texto, /Se marca sola al cambiar alguna regla/);
  assert.match(t.texto, /×/);
});

test('los hitos de arranque cuentan en el progreso pero no son tarjetas del Inicio', () => {
  const ruta = rutaPuestaEnMarcha(VACIOS);
  assert.equal(ruta.hechos, 3);
  const ids = tarjetasDeConfiguracion(ruta).map(x => x.id as string);
  for (const h of ['cuenta', 'estudio-creado', 'datos-basicos']) assert.ok(!ids.includes(h), h);
});

// ── El panel según lo que contestó en el alta (27-dic-2026) ──
import { ordenarPorNecesidades } from './tarjetas-configuracion.ts';

test('sin la dirección (es opcional en el alta) sale su tarjeta, y se puede saltar sin bloquear nada', () => {
  const sin = { ...VACIOS, datosBasicos: false };
  const t = tarjetasDeConfiguracion(rutaPuestaEnMarcha(sin));
  assert.equal(t.length, 12);
  assert.deepEqual(t.find(x => x.id === 'datos-basicos')!.saltables, ['datos-basicos']);
  // No es obligatoria: lo que toca hacer es lo mismo con ella que sin ella.
  assert.notEqual(t.find(x => x.id === 'datos-basicos')!.estado, 'bloqueada');
  const saltada = tarjetasDeConfiguracion(rutaPuestaEnMarcha({ ...sin, saltados: ['datos-basicos'] })).find(x => x.id === 'datos-basicos')!;
  assert.notEqual(saltada.estado, 'pendiente');
});

test('lo que pidió va delante, lo bloqueado detrás, y no se esconde ninguna', () => {
  const t = tarjetasDeConfiguracion(rutaPuestaEnMarcha(VACIOS)).filter(x => x.estado !== 'hecha');
  const o = ordenarPorNecesidades(t, ['Tener mi propia app']);
  assert.equal(o[0].id, 'marca');
  assert.deepEqual(new Set(o.map(x => x.id)), new Set(t.map(x => x.id)));
  const primeraBloqueada = o.findIndex(x => x.estado === 'bloqueada');
  assert.ok(o.slice(primeraBloqueada).every(x => x.estado === 'bloqueada'));
});

test('sin contestar nada, delante lo que toca ahora', () => {
  const t = tarjetasDeConfiguracion(rutaPuestaEnMarcha(VACIOS)).filter(x => x.estado !== 'hecha');
  assert.equal(ordenarPorNecesidades(t, null)[0].estado, 'ahora');
});
