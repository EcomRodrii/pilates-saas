import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ciudadesDe, disciplinaDe, filtrar, lugarDe, faltaParaSalir, fraseFalta, type EstudioDescubrir } from './modelo.ts';

const clase = (inicio: string, nombre = 'Reformer') => ({ id: inicio, inicio, nombre, disciplina: disciplinaDe(nombre), libres: 3 });
const estudio = (slug: string, resto: Partial<EstudioDescubrir> = {}): EstudioDescubrir => ({
  slug, nombre: slug, ciudad: 'Madrid', provincia: '28', color: null, foto: null, disciplinas: [], clases: [], ...resto,
});

test('dónde está: por código postal y, sin él, por el nombre de la ciudad', () => {
  assert.deepEqual(lugarDe('08012', 'barcelona'), { ciudad: 'Barcelona', provincia: '08' });
  assert.deepEqual(lugarDe(null, 'Barakaldo, Bizkaia'), { ciudad: 'Barakaldo', provincia: '48' });
  assert.deepEqual(lugarDe('', 'Mallorca'), { ciudad: 'Mallorca', provincia: '07' });
  assert.deepEqual(lugarDe(null, 'SAN SEBASTIÁN DE LOS REYES'), { ciudad: 'San Sebastián de los Reyes', provincia: null });
  assert.deepEqual(lugarDe(null, null), { ciudad: null, provincia: null });
});

test('la disciplina sale del nombre, y «Pilates» a secas no es ninguna', () => {
  assert.equal(disciplinaDe('Pilates prenatal'), 'embarazo');
  assert.equal(disciplinaDe('Reformer iniciación'), 'reformer');
  assert.equal(disciplinaDe('Pilates'), null);
});

test('las ciudades se cuentan sin duplicar por tildes o mayúsculas', () => {
  const r = ciudadesDe([estudio('a', { ciudad: 'Málaga', provincia: '29' }), estudio('b', { ciudad: 'Malaga', provincia: null }), estudio('c')]);
  assert.deepEqual(r.map((l) => [l.nombre, l.estudios]), [['Málaga', 2], ['Madrid', 1]]);
  assert.equal(ciudadesDe([estudio('a', { ciudad: null, provincia: '29' })], 'mal')[0].nombre, 'Málaga');
});

test('sin filtros salen TODOS, y primero los que tienen algo que reservar', () => {
  const ahora = new Date('2026-12-07T10:00:00Z');
  const r = filtrar([estudio('vacio'), estudio('lleno', { clases: [clase('2026-12-09T17:00:00Z')] })], {}, ahora);
  assert.deepEqual(r.map((x) => x.estudio.slug), ['lleno', 'vacio']);
});

test('«hoy» es el día de Madrid y no enseña lo que ya empezó', () => {
  const ahora = new Date('2026-12-07T23:30:00Z'); // en Madrid ya es el día 8
  const e = estudio('a', { clases: [clase('2026-12-07T23:00:00Z'), clase('2026-12-08T08:00:00Z'), clase('2026-12-09T08:00:00Z')] });
  assert.deepEqual(filtrar([e], { cuando: 'hoy' }, ahora)[0].clases.map((c) => c.inicio), ['2026-12-08T08:00:00Z']);
  assert.deepEqual(filtrar([e], { cuando: 'manana' }, ahora)[0].clases.map((c) => c.inicio), ['2026-12-09T08:00:00Z']);
});

test('«cerca de ti» es la provincia, y el texto busca también por nombre de clase', () => {
  const ahora = new Date('2026-12-07T10:00:00Z');
  const lista = [estudio('getafe', { ciudad: 'Getafe' }), estudio('sevilla', { ciudad: 'Sevilla', provincia: '41', clases: [clase('2026-12-08T08:00:00Z', 'Yoga')] })];
  assert.deepEqual(filtrar(lista, { lugar: { nombre: 'Madrid', provincia: '28' } }, ahora).map((x) => x.estudio.slug), ['getafe']);
  assert.deepEqual(filtrar(lista, { texto: 'yoga' }, ahora).map((x) => x.estudio.slug), ['sevilla']);
});

test('⚠️ el discovery nunca enseña estudios de demostración ni con la página oculta, y resta las plazas apartadas', () => {
  const s = readFileSync(join(import.meta.dirname, 'servidor.ts'), 'utf8');
  assert.match(s, /\.not\('es_demo', 'is', true\)/);
  assert.match(s, /\.not\('visible_en_app', 'is', false\)/);
  assert.match(s, /\.not\('pagina_publica_oculta', 'is', true\)/);
  assert.match(s, /plazasLibresParaReservar\(.*apartadas\.get\(s\.id\)/);
  assert.doesNotMatch(s, /select\('\*'\)/);
});

test('lo oculto de cara a fuera no esconde las publicaciones a su propia gente', () => {
  const s = readFileSync(join(import.meta.dirname, 'servidor.ts'), 'utf8');
  // Los de quien pregunta, sin el filtro; los que solo sigue, con él.
  assert.match(s, /select\(COLUMNAS_ESTUDIO\)\.not\('slug', 'is', null\)\.in\('id', suyos\)/);
  assert.match(s, /sinLosOcultos\([^\n]*\)\.in\('id', ajenos\)/);
  assert.match(s, /estudiosConocidos\(ids, miembroDe\)/);
});

test('al buscador solo se sale con dirección, equipo y clases', () => {
  assert.deepEqual(faltaParaSalir({ direccion: 'Calle Mayor 1', conEquipo: true, conClases: true }), []);
  assert.deepEqual(faltaParaSalir({ direccion: '   ', conEquipo: true, conClases: true }), ['la dirección']);
  assert.equal(fraseFalta(faltaParaSalir({ direccion: null, conEquipo: false, conClases: false })),
    'Te falta la dirección, un instructor y clases programadas.');
});

test('busca palabra a palabra, en cualquier orden, juntando nombre, ciudad y clases', () => {
  const indira = estudio('indira', { nombre: 'Indira Herrero', ciudad: 'Elda', clases: [clase('2026-12-09T17:00:00Z', 'Pilates Mat')] });
  const ahora = new Date('2026-12-08T07:00:00Z');
  for (const texto of ['indira', 'herrero indira', 'indira pilates', 'pilates elda', '  Indira   Elda ']) {
    assert.equal(filtrar([indira], { texto }, ahora).length, 1, texto);
  }
  assert.equal(filtrar([indira], { texto: 'indira yoga' }, ahora).length, 0);
});

test('los que pagan Tentare («Recomendado») salen por delante, aunque otro tenga foto y clases', () => {
  const ahora = new Date('2026-12-08T07:00:00Z');
  const r = filtrar([
    estudio('a-con-todo', { foto: 'x.jpg', clases: [clase('2026-12-09T17:00:00Z')] }),
    estudio('b-recomendado', { recomendado: true }),
  ], {}, ahora);
  assert.deepEqual(r.map((x) => x.estudio.slug), ['b-recomendado', 'a-con-todo']);
});
