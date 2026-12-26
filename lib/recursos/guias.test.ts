import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CATEGORIAS_RECURSOS, DESTACADA, GUIAS, fechaCorta, fechaModificada, mesCorto } from './guias.ts';
import { ARTICULOS_META } from './articulos/meta.ts';
import { AL_LADO_DE_LA_DESTACADA, TARJETAS, recientes, tarjeta, tarjetasDeCategoria } from './tarjetas.ts';
import { PAGINAS } from '../seo/paginas.ts';

// ─────────────────────────────────────────────────────────────────────────────
// El registro de guías de /recursos y el listado que sale de él.
//
// Lo que se protege: que las fechas no vuelvan a escribirse a mano en cada
// página y que el listado enseñe todas las guías. Sus fotos, en imagenes.test.ts.
// ─────────────────────────────────────────────────────────────────────────────

const RAIZ = join(import.meta.dirname, '..', '..');
const ISO = /^\d{4}-\d{2}-\d{2}$/;

test('cada carpeta de app/recursos es una guía registrada, y al revés', () => {
  const enApp = readdirSync(join(RAIZ, 'app', 'recursos'), { withFileTypes: true })
    // `[slug]` es el segmento de los artículos escritos como datos
    // (lib/recursos/articulos), que tienen su propio test de registro.
    .filter((d) => d.isDirectory() && !d.name.startsWith('[') && existsSync(join(RAIZ, 'app', 'recursos', d.name, 'page.tsx')))
    .map((d) => d.name)
    .sort();
  assert.deepEqual(GUIAS.map((g) => g.slug).sort(), enApp);
});

test('ninguna guía escribe sus fechas a mano: salen del registro', () => {
  // Antes cada page.tsx pasaba `datePublished` al JSON-LD y el registro SEO
  // tenía otra copia; así fue como la cabecera decía «jul 2026» en guías de agosto.
  for (const g of GUIAS) {
    const pagina = readFileSync(join(RAIZ, 'app', 'recursos', g.slug, 'page.tsx'), 'utf8');
    assert.doesNotMatch(pagina, /date(Published|Modified)\s*=/, `${g.slug}: fecha escrita a mano en la página`);
    assert.doesNotMatch(pagina, /readTime="\d/, `${g.slug}: minutos escritos a mano en la página`);
    assert.match(pagina, new RegExp(`guia\\('${g.slug}'\\)`), `${g.slug}: la página no lee su entrada del registro`);
  }
});

test('fechas válidas y en orden', () => {
  for (const g of GUIAS) {
    assert.match(g.publicado, ISO, `${g.slug}: publicado`);
    assert.ok(!Number.isNaN(Date.parse(g.publicado)), `${g.slug}: publicado no es una fecha`);
    if (g.actualizado) {
      assert.match(g.actualizado, ISO, `${g.slug}: actualizado`);
      assert.ok(g.actualizado > g.publicado, `${g.slug}: actualizado antes de publicado`);
    }
    assert.ok(Number.isInteger(g.lectura) && g.lectura > 0, `${g.slug}: minutos de lectura`);
  }
});

test('el pie de las tarjetas sale de las mismas fechas', () => {
  assert.equal(mesCorto('2026-08-06'), 'ago 2026');
  assert.equal(fechaCorta('2026-01-31'), '31 ene 2026');
  const f = GUIAS.find((g) => g.slug === 'facturacion-electronica-verifactu')!;
  assert.equal(fechaModificada(f), '2026-09-25');
  assert.equal(tarjeta(f.slug).fecha, '2026-09-25');
});

test('el listado tiene todas las guías y todos los artículos, una vez cada uno', () => {
  assert.deepEqual(TARJETAS.map((t) => t.slug).sort(), [...GUIAS, ...ARTICULOS_META].map((g) => g.slug).sort());
  assert.equal(new Set(TARJETAS.map((t) => t.slug)).size, TARJETAS.length, 'slug repetido');
  // Todas caben en alguna sección, y ninguna sección sale vacía.
  const enSecciones = CATEGORIAS_RECURSOS.flatMap((c) => {
    const de = tarjetasDeCategoria(c.key);
    assert.ok(de.length > 0, `«${c.label}» sin guías`);
    return de.map((t) => t.slug);
  });
  assert.deepEqual(enSecciones.sort(), TARJETAS.map((t) => t.slug).sort());
});

test('la destacada y las dos de su lado existen, y no se repiten entre las recientes', () => {
  const arriba = [DESTACADA, ...AL_LADO_DE_LA_DESTACADA];
  assert.equal(new Set(arriba).size, 3);
  for (const s of arriba) assert.ok(tarjeta(s), s);
  const r = recientes(4, arriba);
  assert.equal(r.length, 4);
  assert.ok(r.every((t) => !arriba.includes(t.slug)));
  assert.deepEqual(r.map((t) => t.fecha), r.map((t) => t.fecha).toSorted().toReversed(), 'las recientes no van por fecha');
});

test('lo que cada guía recomienda existe', () => {
  const rutas = new Set(PAGINAS.map((p) => p.path));
  for (const g of GUIAS) {
    assert.ok(g.relacionadas.length > 0, `${g.slug}: no recomienda nada`);
    for (const r of g.relacionadas) {
      assert.ok(rutas.has(r), `${g.slug} → ${r} no existe`);
      assert.notEqual(r, `/recursos/${g.slug}`, `${g.slug} se recomienda a sí misma`);
    }
  }
});
