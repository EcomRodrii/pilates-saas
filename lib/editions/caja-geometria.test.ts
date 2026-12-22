import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ANCHO, GIRO_MAX, GIRO_REPOSO, GROSOR, VISTA, _contorno, _enCara, _envolvente, placa, proyectar } from './caja-geometria.ts';

test('en reposo se ven el frente y el canto izquierdo', () => {
  assert.ok(proyectar([0, 0, 1]).z > 0.8, 'el frente mira a quien mira');
  assert.ok(proyectar([-1, 0, 0]).z > 0.3, 'el canto izquierdo se ve');
});

test('la envolvente del canto contiene el frente y la cara de atrás enteros', () => {
  for (const g of [-GIRO_MAX, 0, GIRO_REPOSO, GIRO_MAX]) {
    const pts = _contorno().flatMap((c) => [proyectar(_enCara(c, true), g), proyectar(_enCara(c, false), g)]);
    const casco = _envolvente(pts);
    // Todo punto queda dentro (o sobre) el polígono convexo: mismo lado de cada arista.
    for (const q of pts) {
      for (let i = 0; i < casco.length; i++) {
        const a = casco[i], b = casco[(i + 1) % casco.length];
        assert.ok((b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x) >= -1e-6);
      }
    }
  }
});

test('el canto tiene grosor: la silueta es más ancha que el frente cuando gira', () => {
  const xs = (g: number) => _envolvente(_contorno().flatMap((c) => [proyectar(_enCara(c, true), g), proyectar(_enCara(c, false), g)])).map((q) => q.x);
  const ancho = (g: number) => Math.max(...xs(g)) - Math.min(...xs(g));
  const soloFrente = ANCHO * Math.cos((GIRO_REPOSO * Math.PI) / 180);
  assert.ok(ancho(GIRO_REPOSO) > soloFrente + GROSOR * 0.3);
});

test('el encuadre fijo cabe la placa en cualquier giro', () => {
  for (const g of [-GIRO_MAX, -20, 0, 20, GIRO_MAX]) {
    for (const c of _contorno()) for (const d of [true, false]) {
      const q = proyectar(_enCara(c, d), g);
      assert.ok(q.x >= VISTA.x && q.x <= VISTA.x + VISTA.w && q.y >= VISTA.y && q.y <= VISTA.y + VISTA.h, `giro ${g}`);
    }
  }
  assert.match(placa().matriz, /^matrix\(/);
});
