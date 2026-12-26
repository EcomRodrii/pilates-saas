import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { ANCHOS_ENTERA, ENTERAS, PORTADAS, SOLUCIONES, portadaDe, rutaEntera } from '../../components/funcionalidades/portadas.ts';
import { PAGINAS } from '../seo/paginas.ts';

const SLUGS = PAGINAS.filter((p) => p.path.startsWith('/funcionalidades/')).map((p) => p.path.split('/')[2]);

const SLUGS_SOLUCIONES = PAGINAS.filter((p) => p.path.startsWith('/soluciones/')).map((p) => p.path.split('/')[2]);

test('cada página de función y de solución tiene su portada, y no sobra ninguna', () => {
  assert.deepEqual(Object.keys(PORTADAS).sort(), [...SLUGS].sort());
  assert.deepEqual(Object.keys(SOLUCIONES).sort(), [...SLUGS_SOLUCIONES].sort());
  assert.equal(portadaDe('/precios'), undefined);
});

test('las imágenes de las portadas existen y ninguna se repite', () => {
  const vistas = new Set<string>();
  for (const [slug, { imagen }] of [...Object.entries(PORTADAS), ...Object.entries(SOLUCIONES)]) {
    if (!imagen) continue;
    const ficheros = imagen.tipo === 'objeto' ? [imagen.src] : [480, 900].flatMap((w) => ['avif', 'webp'].map((e) => `/producto/portadas/${imagen.archivo}-${w}.${e}`));
    if (imagen.tipo === 'foto' && imagen.archivo in ENTERAS) ficheros.push(...ANCHOS_ENTERA.flatMap((w) => (['avif', 'webp'] as const).map((e) => rutaEntera(imagen.archivo, w, e))));
    for (const f of ficheros) {
      assert.ok(existsSync(`public${f}`), `${slug}: falta ${f}`);
      assert.ok(!vistas.has(f), `${slug}: ${f} ya abre otra página`);
      vistas.add(f);
    }
    assert.ok(imagen.alt.length > 10, `${slug}: la imagen no se describe`);
    // La misma foto en JPG, para la miniatura al compartir (scripts/miniaturas-compartir.mjs → lib/og-image.tsx).
    const jpg = imagen.tipo === 'foto' ? imagen.archivo : imagen.src.split('/').pop()!.replace('.webp', '');
    assert.ok(existsSync(`public/compartir/${jpg}.jpg`), `${slug}: falta la miniatura ${jpg}.jpg`);
  }
  // Y al revés: ningún fichero que nadie enseñe.
  for (const f of readdirSync('public/producto/portadas')) assert.ok(vistas.has(`/producto/portadas/${f}`), `sobra ${f}`);
});

test('las sumas de las piezas cuadran', () => {
  const eur = (v: string) => Number(v.replace('−', '-').replace(/\./g, '').replace(',', '.').replace(/[^\d.-]/g, ''));
  for (const slug of ['tpv-y-caja', 'facturacion', 'cierre-de-ano', 'informes-y-rentabilidad']) {
    const { filas = [], total } = PORTADAS[slug].pieza;
    const suma = filas.reduce((a, f) => a + eur(f.valor ?? ''), 0);
    assert.equal(suma.toFixed(2), eur(total!.valor).toFixed(2), slug);
  }
});

test('las 22 páginas pasan su path al cierre, que es de donde sale su foto', () => {
  for (const slug of SLUGS) assert.match(readFileSync(`app/funcionalidades/${slug}/page.tsx`, 'utf8'), /<CierreCta\s+path=\{PATH\}/, slug);
});

test('cada función y cada solución tiene su miniatura para compartir, con su foto', () => {
  for (const path of [...SLUGS.map((s) => `/funcionalidades/${s}`), ...SLUGS_SOLUCIONES.map((s) => `/soluciones/${s}`)]) {
    assert.ok(readFileSync(`app${path}/opengraph-image.tsx`, 'utf8').includes(`'${path}'`), path);
  }
});
