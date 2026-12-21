import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ciudadesDe, disciplinaDe, filtrar, lugarDe, faltaParaSalir, fichaWebVisible, fraseFalta, sinLosOcultos, type EstudioDescubrir } from './modelo.ts';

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
  // Los filtros viven en `sinLosOcultos` (modelo.ts); todas las consultas de estudios de servidor.ts pasan por ella.
  const m = readFileSync(join(import.meta.dirname, 'modelo.ts'), 'utf8');
  assert.match(m, /\.not\('es_demo', 'is', true\)/);
  assert.match(m, /\.not\('visible_en_app', 'is', false\)/);
  assert.match(m, /\.not\('pagina_publica_oculta', 'is', true\)/);
  // Tres consultas públicas (buscador, ficha, ajenos); la cuarta es la de los estudios de quien ya es miembro (`miembroDe`).
  assert.equal((s.match(/sinLosOcultos\(admin\(\)\.from\('studios'\)/g) ?? []).length, 3);
  assert.match(s, /plazasLibresParaReservar\(.*apartadas\.get\(s\.id\)/);
  assert.doesNotMatch(s, /select\('\*'\)/);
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

// Estudios ficticios: ningún dato real. `filtrarComoLaBase` aplica a las filas los `.not(col, 'is', v)` que
// `sinLosOcultos` le pide al constructor de consultas, igual que hace la base.
type FilaFicticia = { id: string; slug: string | null; pagina_publica_oculta: boolean | null; es_demo: boolean | null; visible_en_app: boolean | null; clasesPorDelante: boolean };
const fila = (id: string, resto: Partial<FilaFicticia> = {}): FilaFicticia => ({
  id, slug: id, pagina_publica_oculta: false, es_demo: false, visible_en_app: true, clasesPorDelante: true, ...resto,
});
function filtrarComoLaBase(filas: FilaFicticia[]): FilaFicticia[] {
  let resto = filas;
  const constructor = {
    not(col: string, _op: string, valor: unknown) {
      resto = resto.filter((f) => (f as unknown as Record<string, unknown>)[col] !== valor);
      return constructor;
    },
  };
  sinLosOcultos(constructor);
  return resto;
}
/** Lo que ve cada puerta: la ficha web (`conPausados`) o el buscador y la app. */
function quienSale(filas: FilaFicticia[], pausados: string[], conPausados: boolean): string[] {
  const p = new Set(pausados);
  return filtrarComoLaBase(filas)
    .filter((f) => fichaWebVisible({ id: f.id, conClases: f.clasesPorDelante }, p, conPausados))
    .map((f) => f.id);
}

test('ficha web: un estudio en pausa sin clases por delante se ve (con su aviso); uno activo sin clases, no', () => {
  const filas = [fila('activo'), fila('pausa-con-clases'), fila('pausa-sin-clases', { clasesPorDelante: false }), fila('activo-sin-clases', { clasesPorDelante: false })];
  assert.deepEqual(quienSale(filas, ['pausa-con-clases', 'pausa-sin-clases'], true), ['activo', 'pausa-con-clases', 'pausa-sin-clases']);
});

test('ficha web: oculto, de demostración, quitado de la app o sin dirección web siguen en 404, también en pausa', () => {
  const filas = [
    fila('oculto', { pagina_publica_oculta: true, clasesPorDelante: false }),
    fila('demo', { es_demo: true, clasesPorDelante: false }),
    fila('fuera-de-la-app', { visible_en_app: false, clasesPorDelante: false }),
    fila('sin-slug', { slug: null, clasesPorDelante: false }),
    fila('visible', { clasesPorDelante: false }),
  ];
  const todos = filas.map((f) => f.id);
  assert.deepEqual(quienSale(filas, todos, true), ['visible']);
});

test('buscador y app: el estudio en pausa sigue fuera, tenga o no clases por delante', () => {
  const filas = [fila('activo'), fila('pausa-con-clases'), fila('pausa-sin-clases', { clasesPorDelante: false })];
  assert.deepEqual(quienSale(filas, ['pausa-con-clases', 'pausa-sin-clases'], false), ['activo']);
});

test('solo la ficha web pide la pausa: el buscador, la lista y la API de la app no', () => {
  const lee = (f: string) => readFileSync(join(process.cwd(), f), 'utf8');
  assert.ok(lee('app/estudios/[slug]/page.tsx').includes('{ conPausa: true }'));
  for (const f of ['app/api/public/app/descubrir/[slug]/route.ts', 'app/api/public/app/descubrir/route.ts']) {
    let t = ''; try { t = lee(f); } catch { continue; }
    assert.equal(t.includes('conPausa'), false, f);
  }
  const servidor = lee('lib/descubrir/servidor.ts');
  assert.ok(servidor.includes('opciones.conPausa === true'));
  // El buscador no pasa opciones: `listarEstudios` llama sin el tercer argumento.
  assert.equal(/estudiosPublicos\((?!slug, ahora, opciones)[^)]*true/.test(servidor), false);
});
