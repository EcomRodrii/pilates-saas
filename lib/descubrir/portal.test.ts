import { test } from 'node:test';
import assert from 'node:assert/strict';
import { categoriasDe, disciplinasQueSeDan, filtrarDirectorio, leerFiltro, tituloResultados, type EstudioPortal } from './portal.ts';

const estudio = (nombre: string, p: Partial<EstudioPortal> = {}): EstudioPortal => ({
  nombre, ciudad: null, provincia: null, direccion: null, clases: [], categorias: [], ...p,
});

test('las disciplinas salen solo de lo que dice el nombre de la clase', () => {
  assert.deepEqual(categoriasDe(['Reformer avanzado', 'Pilates Mat', 'Hatha suave', 'Barre']), ['reformer', 'mat', 'yoga', 'barre']);
  assert.deepEqual(categoriasDe(['Pilates suelo', 'Ashtanga Intro']), ['mat', 'yoga']);
  assert.deepEqual(categoriasDe(['Pilates Matwork']), ['mat']);
});

test('no atribuye una disciplina por parecido', () => {
  assert.deepEqual(categoriasDe(['Suelo pélvico', 'Suelo-pélvico', 'Estiramientos', 'Movilidad', 'Clase matinal', 'Barrel', 'Entrenamiento personal', 'Pilates']), []);
});

const lista = [
  estudio('Uno Estudio', { ciudad: 'Getxo', provincia: '48', categorias: ['reformer'] }),
  estudio('Dos Sala', { ciudad: 'Madrid', provincia: '28', categorias: ['mat', 'yoga'] }),
  estudio('Tres', { ciudad: 'Alcalá', provincia: '28', categorias: ['barre'] }),
];
const nombres = (q: Record<string, string>) => filtrarDirectorio(lista, leerFiltro(q)).map((e) => e.nombre);

test('busca por ciudad, provincia y sus otros nombres, sin tildes', () => {
  assert.deepEqual(nombres({ donde: 'madrid' }), ['Dos Sala', 'Tres']);
  assert.deepEqual(nombres({ donde: 'alcala' }), ['Tres']);
  assert.deepEqual(nombres({ donde: 'Bilbao' }), ['Uno Estudio']);
  assert.deepEqual(nombres({ donde: 'Vigo' }), []);
});

test('busca por disciplina o por nombre, y combina con el lugar', () => {
  assert.deepEqual(nombres({ que: 'pilates' }), ['Uno Estudio', 'Dos Sala']);
  assert.deepEqual(nombres({ que: 'Mat o suelo' }), ['Dos Sala']);
  assert.deepEqual(nombres({ que: 'dos' }), ['Dos Sala']);
  assert.deepEqual(nombres({ disciplina: 'barre', donde: 'Madrid' }), ['Tres']);
  assert.deepEqual(nombres({}), ['Uno Estudio', 'Dos Sala', 'Tres']);
});

test('ignora una disciplina inventada y no repite en el título lo que se escribió', () => {
  assert.equal(leerFiltro({ disciplina: 'zumba' }).disciplina, null);
  assert.equal(tituloResultados(leerFiltro({ donde: '<b>oferta</b>', que: 'algo raro' })), 'Estudios');
  assert.equal(tituloResultados(leerFiltro({ disciplina: 'yoga', donde: 'madrid' })), 'Estudios de Yoga en Madrid');
});

test('busca también por el nombre de las clases y por la dirección', () => {
  const sala = [estudio('Sala Marta', { ciudad: 'Getxo', provincia: '48', direccion: 'Calle Mayor, Algorta', clases: ['Pilates', 'Hipopresivos'] })];
  for (const q of [{ que: 'pilates' }, { que: 'hipopresivos' }, { donde: 'Algorta' }]) {
    assert.equal(filtrarDirectorio(sala, leerFiltro(q)).length, 1, JSON.stringify(q));
  }
});

test('no mezcla sitios ni palabras que solo se parecen', () => {
  const sitios = [
    estudio('Palmeral', { ciudad: 'Las Palmas de Gran Canaria', provincia: '35' }),
    estudio('Mar', { ciudad: 'Palma', provincia: '07' }),
    estudio('Norte', { ciudad: 'San Sebastián de los Reyes', provincia: '28' }),
    estudio('Espacio Barrera', { ciudad: 'San Sebastián de la Gomera', provincia: '38' }),
  ];
  const de = (q: Record<string, string>) => filtrarDirectorio(sitios, leerFiltro(q)).map((e) => e.nombre);
  assert.deepEqual(de({ donde: 'Palma' }), ['Mar']);
  assert.deepEqual(de({ donde: 'Islas Baleares' }), ['Mar']);
  assert.deepEqual(de({ donde: 'San Sebastián' }), []);
  assert.deepEqual(de({ donde: 'San Sebastián de la Gomera' }), ['Espacio Barrera']);
  assert.deepEqual(de({ que: 'barre' }), []);
});

test('aguanta parámetros raros o repetidos', () => {
  for (const donde of ['constructor', '__proto__', 'toString']) {
    assert.deepEqual(filtrarDirectorio(lista, leerFiltro({ donde })), []);
    assert.equal(tituloResultados(leerFiltro({ donde })), 'Estudios');
  }
  assert.equal(leerFiltro({ donde: ['madrid', 'vigo'] }).donde, 'madrid');
});

test('el nombre de la disciplina en «Qué» es la disciplina', () => {
  assert.deepEqual(leerFiltro({ donde: 'madrid', que: 'Yoga' }), { donde: 'madrid', que: '', disciplina: 'yoga', escrita: 'Yoga' });
  for (const que of ['mat o suelo', 'mat', 'Pilates Mat', 'suelo']) assert.equal(leerFiltro({ que }).disciplina, 'mat', que);
});

test('escribir una disciplina no tira de trozos de palabra, y sí encuentra a quien la lleva en el nombre', () => {
  const salas = [
    estudio('Sala Mamá', { clases: ['Pilates Maternidad', 'Clase matinal'], categorias: ['reformer'] }),
    estudio('Yoga Shala', { clases: ['Kundalini'] }),
  ];
  const de = (q: Record<string, string>) => filtrarDirectorio(salas, leerFiltro(q)).map((e) => e.nombre);
  assert.deepEqual(de({ que: 'mat' }), []);
  assert.deepEqual(de({ que: 'pilates mat' }), []);
  assert.deepEqual(de({ que: 'yoga' }), ['Yoga Shala']);
  assert.deepEqual(de({ disciplina: 'yoga' }), []);
});

test('solo se ofrecen las disciplinas que da alguien, en orden fijo', () => {
  const dan = disciplinasQueSeDan([estudio('A', { categorias: ['yoga'] }), estudio('B', { categorias: ['reformer'] })]);
  assert.deepEqual(dan.map((d) => d.id), ['reformer', 'yoga']);
  assert.deepEqual(disciplinasQueSeDan([]), []);
});
