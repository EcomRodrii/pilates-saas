// La opinión privada y la reseña pública no se tocan: la nota no decide premios
// ni enlaces, y la reseña se ofrece igual a todos. Google, Apple y Trustpilot
// prohíben pedir reseñas solo a quien va contento.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isEligibleForReviewBoost } from './review-boost.ts';

// Sin comentarios: explican lo que se quitó y nombran justo lo prohibido.
const codigo = (ruta: string) => readFileSync(join(process.cwd(), ruta), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');

const RUTA = codigo('app/api/growth/review-boost/feedback/route.ts');
const MODAL = codigo('components/growth/review-boost-modal.tsx');
const RESENA = codigo('components/ayuda/resena-publica.tsx');
const AYUDA = codigo('components/ayuda/panel-ayuda.tsx');
const CRON = codigo('lib/inngest/review-boost.ts');

test('el servidor no concede nada ni responde distinto según la nota', () => {
  assert.match(RUTA, /from\('review_boost_feedback'\)/);
  assert.doesNotMatch(RUTA, /review_boost_recompensas|stripe|cupon/i);
  // La única comparación permitida es la validación 1-5.
  assert.deepEqual(RUTA.match(/rating\s*[<>]=?\s*\d/g), ['rating < 1', 'rating > 5']);
});

test('el modal privado no enlaza a plataformas, no promete nada y no se bifurca por la nota', () => {
  assert.match(MODAL, /enviarFeedback/);
  assert.doesNotMatch(MODAL, /REVIEW_BOOST_PLATAFORMAS|resena-publica|href=|capterra|getapp|descuento|20\s?%/i);
  assert.doesNotMatch(MODAL, /rating\s*(?:[<>]=?|===)\s*[1-5]/);
});

test('la reseña pública no puede saber quién la mira: sin props, sin estudio, sin premio', () => {
  assert.match(RESENA, /export function ResenaPublica\(\)/);
  assert.doesNotMatch(RESENA, /useCore|useStudio|useRol|rating|descuento|gracias/i);
  assert.match(RESENA, /No damos nada a cambio/);
  // Y se pinta siempre, no detrás de una condición propia.
  assert.match(AYUDA, /\n\s+<ResenaPublica \/>\n/);
});

test('un ticket de soporte no quita a nadie de la pregunta', () => {
  assert.doesNotMatch(CRON, /soporte_solicitudes/);
  assert.equal(isEligibleForReviewBoost({
    diasDeUso: 20, numReservasConfirmadas: 5, numSesiones: 3, numSocios: 4, numPlanesTarifa: 1,
    yaMostrado: false, yaDioFeedback: false, yaRecompensado: false,
  }), true);
});
