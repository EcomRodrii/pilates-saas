import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COLORES, desbloqueado, nivelDe, progresoDe, siguientePremioNivel } from './nivel.ts';

test('niveles de la tabla del documento', () => {
  assert.equal(nivelDe(0), 1);
  assert.equal(nivelDe(3), 5);
  assert.equal(nivelDe(16), 10);
  assert.equal(nivelDe(180), 31);
  assert.equal(nivelDe(10_000), 50);
});

test('XP y progreso al siguiente', () => {
  const p = progresoDe(16);
  assert.equal(p.xp, 160);
  assert.ok(p.xpSiguiente! > p.xp && p.pct >= 0 && p.pct < 1);
  assert.equal(progresoDe(10_000).xpSiguiente, null);
});

test('no se puede equipar lo que no se ha desbloqueado', () => {
  assert.equal(desbloqueado(COLORES, 'gold', 29), null);
  assert.equal(desbloqueado(COLORES, 'gold', 30)?.nombre, 'Oro');
  assert.equal(desbloqueado(COLORES, 'no-existe', 50), null);
});

test('el estudio solo lee la identidad global con permiso de rol y de la alumna', async () => {
  const { readFileSync } = await import('node:fs');
  const ruta = readFileSync(new URL('../../app/api/socios/[id]/perfil-global/route.ts', import.meta.url), 'utf8');
  assert.match(ruta, /puedeGestionarClientas\(sesion\.rol\)/);
  assert.match(ruta, /if \(!p\?\.visible_estudios\) return oculto\(\);/);
  assert.match(ruta, /\.eq\('studio_id', sesion\.studioId\)/);
});

test('dice exactamente cuánto falta para el siguiente premio', () => {
  assert.deepEqual(siguientePremioNivel(0), { faltan: 1, nivel: 3, premios: ['título First Move'] });
  assert.equal(siguientePremioNivel(15)?.faltan, 1);
  assert.equal(siguientePremioNivel(10_000), null);
});

test('`clases_extra` suma al nivel y ninguna ruta lo escribe (solo se pone desde la base de datos)', async () => {
  const { readFileSync } = await import('node:fs');
  const alumna = readFileSync(new URL('../../app/api/public/perfil-global/route.ts', import.meta.url), 'utf8');
  const staff = readFileSync(new URL('../../app/api/socios/[id]/perfil-global/route.ts', import.meta.url), 'utf8');
  assert.match(alumna, /dias\.length \+ \(p\?\.clases_extra \?\? 0\)/);
  assert.match(staff, /\.length \+ \(p\.clases_extra \?\? 0\)/);
  // El POST de la alumna solo copia color, marco, título y visible: nunca el ajuste.
  assert.doesNotMatch(alumna, /cambios\.clases_extra|cambios\[['"]clases_extra/);
  assert.equal(nivelDe(5 + 475), 50);
});
