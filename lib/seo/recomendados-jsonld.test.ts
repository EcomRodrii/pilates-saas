import test from 'node:test';
import assert from 'node:assert/strict';
import { directorioJsonLd, eventosJsonLd, llmsDeEstudios, ordenDirectorio } from './recomendados-jsonld.ts';

const B = 'https://www.tentare.app';
const E = [
  { slug: 'zen', nombre: 'Zen', recomendado: false, ciudad: 'Madrid', direccion: null },
  { slug: 'core', nombre: 'Core', recomendado: true, ciudad: 'Madrid', direccion: 'Calle Mayor 1' },
  { slug: 'alma', nombre: 'Alma', recomendado: false, ciudad: null, direccion: null },
];

test('el directorio pone primero a los recomendados y, dentro, por nombre', () => {
  assert.deepEqual(ordenDirectorio(E).map((e) => e.slug), ['core', 'alma', 'zen']);
  const ld = directorioJsonLd(ordenDirectorio(E), B)!;
  assert.equal(ld['@type'], 'ItemList');
  assert.deepEqual((ld.itemListElement as { position: number; url: string }[]).map((x) => [x.position, x.url]),
    [[1, `${B}/estudios/core`], [2, `${B}/estudios/alma`], [3, `${B}/estudios/zen`]]);
  assert.equal(directorioJsonLd([], B), null);
});

const clase = (id: string, inicio: string, libres = 3, extra = {}) => ({ id, inicio, fin: inicio.replace('T10', 'T11'), nombre: 'Reformer', libres, ...extra });
const dia = (iso: string) => iso.slice(0, 10);

test('eventos: solo de los días que enseña el horario, con lugar y plazas; sin precio ni país', () => {
  const ev = eventosJsonLd({
    estudio: { nombre: 'Core', url: `${B}/estudios/core`, direccion: 'Calle Mayor 1', ciudad: 'Madrid', codigoPostal: '28013' },
    clases: [clase('b', '2026-12-22T10:00:00Z', 0, { instructora: 'Ana' }), clase('a', '2026-12-21T10:00:00Z'), clase('c', '2027-01-15T10:00:00Z')],
    diasVisibles: new Set(['2026-12-21', '2026-12-22']), diaDe: dia, reservar: `${B}/reservar/core`,
  });
  assert.deepEqual(ev.map((e) => e.startDate), ['2026-12-21T10:00:00Z', '2026-12-22T10:00:00Z'], 'fuera del horario visible no se marca');
  assert.equal(ev[0].name, 'Reformer en Core');
  assert.deepEqual((ev[0].location as { address: unknown }).address, { '@type': 'PostalAddress', streetAddress: 'Calle Mayor 1', addressLocality: 'Madrid', postalCode: '28013' });
  assert.equal((ev[0].offers as { availability: string }).availability, 'https://schema.org/InStock');
  assert.equal((ev[1].offers as { availability: string }).availability, 'https://schema.org/SoldOut');
  assert.deepEqual(ev[1].performer, { '@type': 'Person', name: 'Ana' });
  const json = JSON.stringify(ev);
  assert.doesNotMatch(json, /"price"|addressCountry/, 'ni precio (no se ve) ni país (no existe)');
});

test('sin dirección ni ciudad no hay eventos (un Event sin lugar no vale)', () => {
  assert.deepEqual(eventosJsonLd({
    estudio: { nombre: 'Alma', url: `${B}/estudios/alma` }, clases: [clase('a', '2026-12-21T10:00:00Z')],
    diasVisibles: new Set(['2026-12-21']), diaDe: dia, reservar: `${B}/reservar/alma`,
  }), []);
});

test('llms.txt de estudios: recomendados en su sección, primero, con ficha y lugar', () => {
  const t = llmsDeEstudios(E, B);
  assert.ok(t.indexOf('## Recomendados') < t.indexOf('## Más estudios'));
  assert.match(t, /## Recomendados\n\n- \[Core\]\(https:\/\/www\.tentare\.app\/estudios\/core\): Calle Mayor 1, Madrid\n/);
  assert.match(t, /- \[Alma\]\(https:\/\/www\.tentare\.app\/estudios\/alma\)\n/);
  assert.doesNotMatch(llmsDeEstudios(E.filter((e) => !e.recomendado), B), /Recomendados|Más estudios/);
});
