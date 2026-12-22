// La opinión privada y la reseña pública no se tocan, y a quién se le pide una reseña depende solo del uso:
// ni la nota, ni los tickets, ni los premios antiguos, ni lo que paga. G2 y Trustpilot prohíben elegir a quién
// se invita según lo contento que esté, y Google y Apple pedir solo a los satisfechos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PLATAFORMAS_RESENA, destinosActivos, enlaceDeEvidencia } from './resenas-plataformas.ts';

// Sin comentarios: explican lo que se quitó y nombran justo lo prohibido.
const codigo = (ruta: string) => readFileSync(join(process.cwd(), ruta), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)(\/\/|--).*$/gm, '$1');

const FEEDBACK = codigo('app/api/growth/review-boost/feedback/route.ts');
const OPINION = codigo('components/ayuda/opinion-privada.tsx');
const PUBLICA = codigo('components/ayuda/resena-publica.tsx');
const INVITACION = codigo('components/growth/invitacion-resena.tsx');
const AYUDA = codigo('components/ayuda/panel-ayuda.tsx');
const RUTA = codigo('app/api/growth/resena/route.ts');
const SERVIDOR = codigo('lib/growth/invitacion-resena-servidor.ts');
const REGLAS = codigo('lib/growth/invitacion-resena.ts');
const CRON = codigo('lib/inngest/review-boost.ts');
const dirMigraciones = 'supabase/migrations';
const MIGRACION = codigo(`${dirMigraciones}/${readdirSync(dirMigraciones).find(f => f.endsWith('_resenas_saas_invitacion.sql'))}`);

const SATISFACCION = /rating|review_boost_|soporte_solicitudes|recompensa|cupon|feedback/i;

test('a quién se invita y qué ve no puede mirar la satisfacción, los premios ni los pagos', () => {
  for (const [nombre, c] of Object.entries({ MIGRACION, RUTA, SERVIDOR, REGLAS })) {
    assert.doesNotMatch(c, SATISFACCION, nombre);
    assert.doesNotMatch(c, /stripe|billing_facturas|plan\b/i, nombre);
  }
  assert.match(CRON, /rpc\('resenas_saas_invitar_elegibles'/);
  assert.doesNotMatch(CRON, /soporte_solicitudes|review_boost_feedback|review_boost_recompensas/);
  // Nadie elige a mano a un estudio desde el panel interno.
  assert.doesNotMatch(codigo('app/api/interno/estudios/[id]/acciones/route.ts'), /review-boost|resenas_saas/);
});

test('el servidor de la opinión privada no concede nada ni responde distinto según la nota', () => {
  assert.match(FEEDBACK, /from\('review_boost_feedback'\)/);
  assert.doesNotMatch(FEEDBACK, /review_boost_recompensas|resenas_saas|stripe|cupon/i);
  assert.deepEqual(FEEDBACK.match(/rating\s*[<>]=?\s*\d/g), ['rating < 1', 'rating > 5']);
});

test('la opinión privada no enlaza a plataformas, no promete nada y no se bifurca por la nota', () => {
  assert.doesNotMatch(OPINION, /resenas-plataformas|href=|capterra|getapp|\bg2\b|descuento|20\s?%/i);
  assert.doesNotMatch(OPINION, /rating\s*(?:[<>]=?|===)\s*[1-5]/);
  // Y ya no sale sola: la abre ella.
  assert.ok(!existsSync('components/growth/review-boost-modal.tsx'));
});

test('las dos peticiones públicas: sin props, sin nota, sin premio, y no dan por publicada ninguna', () => {
  assert.match(PUBLICA, /export function ResenaPublica\(\)/);
  assert.match(INVITACION, /export function InvitacionResena\(\)/);
  for (const c of [PUBLICA, INVITACION]) {
    assert.doesNotMatch(c, /\brating|descuento|gracias|publicad[oa]s? tu/i);
    assert.match(c, /buena o mala/);
    assert.match(c, /damos nada a cambio/);
    assert.match(c, /rel="noopener noreferrer"/);
  }
  assert.doesNotMatch(INVITACION, /Dialog|fixed inset/, 'es una tarjeta, no un modal');
  assert.match(AYUDA, /\n\s+<ResenaPublica \/>\n/);
});

test('el titular sale de la sesión, nunca del cuerpo de la petición', () => {
  assert.match(RUTA, /titularId: sesion\.userId, studioId: sesion\.studioId/);
  assert.doesNotMatch(RUTA, /body\?*\.(titular|studio)/);
});

test('solo se ofrecen sitios con enlace; los demás dicen por qué', () => {
  assert.deepEqual(destinosActivos().map(d => d.id), ['g2', 'capterra', 'getapp']);
  for (const p of PLATAFORMAS_RESENA) {
    assert.equal(p.estado === 'activo', p.url !== null, p.id);
    assert.ok(p.diagnostico.length > 20, p.id);
    const host = p.url && new URL(p.url).hostname;
    if (host) assert.ok(p.dominios.some(d => host === d || host.endsWith(`.${d}`)), p.id);
  }
  // Apagar uno, o todos, lo quita sin tocar el resto.
  assert.deepEqual(destinosActivos(PLATAFORMAS_RESENA.map(p => (p.id === 'g2' ? { ...p, estado: 'oculto' as const } : p))).map(d => d.id), ['capterra', 'getapp']);
  assert.deepEqual(destinosActivos(PLATAFORMAS_RESENA.map(p => ({ ...p, estado: 'oculto' as const }))), []);
});

test('la evidencia de un recuento tiene que ser de esa web', () => {
  assert.ok(enlaceDeEvidencia('capterra', 'https://www.capterra.es/software/1/tentare'));
  assert.ok(enlaceDeEvidencia('trustpilot', 'https://es.trustpilot.com/review/tentare.app'));
  assert.equal(enlaceDeEvidencia('g2', 'HTTPS://www.g2.com/products/tentare/reviews'), 'https://www.g2.com/products/tentare/reviews');
  for (const [id, url] of [
    ['g2', 'http://www.g2.com/tentare'], ['g2', 'https://g2.com.malo.example/tentare'], ['g2', 'https://malog2.com/tentare'], ['g2', 'https://g2.fr/tentare'],
    ['g2', 'https://www.capterra.com/tentare'], ['g2', 'https://g2.com@malo.example/tentare'], ['g2', 'https://www.g2.com/products/otro/reviews'],
    ['google', 'https://google.com/tentare'], ['g2', 'nada'],
  ]) assert.equal(enlaceDeEvidencia(id, url), null, url);
});
