import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CARAS, ESQUINAS, VISTA, proyectar, type Cara, type V3 } from './caja-geometria.ts';

// Un punto de la cara en coordenadas locales (u, v), en 3D.
const punto = (c: Cara, u: number, v: number): V3 => [0, 1, 2].map((i) => c.origen[i] + c.u[i] * u + c.v[i] * v) as unknown as V3;
const igual = (a: V3, b: V3) => a.every((n, i) => Math.abs(n - b[i]) < 1e-9);

test('las tres caras visibles miran hacia quien mira', () => {
  for (const [nombre, c] of Object.entries(CARAS)) assert.ok(proyectar(c.normal).z > 0.2, `${nombre} no se ve`);
});

test('las caras comparten sus aristas: el frente con la tapa y con el lado', () => {
  const { frente, lado, tapa } = CARAS;
  // Arista de arriba del frente = arista delantera de la tapa.
  assert.ok(igual(punto(frente, 0, 0), punto(tapa, 0, tapa.alto)));
  assert.ok(igual(punto(frente, frente.ancho, 0), punto(tapa, tapa.ancho, tapa.alto)));
  // Arista derecha del frente = arista delantera del lado.
  assert.ok(igual(punto(frente, frente.ancho, 0), punto(lado, 0, 0)));
  assert.ok(igual(punto(frente, frente.ancho, frente.alto), punto(lado, 0, lado.alto)));
  // Arista de arriba del lado = arista derecha de la tapa.
  assert.ok(igual(punto(lado, lado.ancho, 0), punto(tapa, tapa.ancho, 0)));
});

test('la esquina de dentro, donde se tocan las tres caras, va viva en las tres (sin muesca)', () => {
  assert.equal(CARAS.frente.radios[1], 0);
  assert.equal(CARAS.lado.radios[0], 0);
  assert.equal(CARAS.tapa.radios[2], 0);
});

test('el encuadre contiene la caja entera', () => {
  for (const e of ESQUINAS) {
    const p = proyectar(e);
    assert.ok(p.x >= VISTA.x && p.x <= VISTA.x + VISTA.w && p.y >= VISTA.y && p.y <= VISTA.y + VISTA.h);
  }
});
