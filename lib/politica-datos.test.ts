import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { altaBloqueadaPorMenor, esMenorParaAlta, politicaDeFila, POLITICA_POR_DEFECTO, POLITICA_SI_FALLA_LA_LECTURA } from './politica-datos.ts';

const HOY = '2026-12-18';

test('por defecto no cambia nada para los estudios actuales', () => {
  assert.deepEqual(politicaDeFila(null), POLITICA_POR_DEFECTO);
  assert.deepEqual(politicaDeFila({}), POLITICA_POR_DEFECTO);
  assert.equal(altaBloqueadaPorMenor(POLITICA_POR_DEFECTO, '2015-01-01', HOY), false);
});

test('opt-in: solo el estudio que lo activa bloquea, y solo con fecha de menor', () => {
  const p = politicaDeFila({ politica_bloquear_menores: true });
  assert.equal(altaBloqueadaPorMenor(p, '2010-06-15', HOY), true);
  assert.equal(altaBloqueadaPorMenor(p, '2008-12-19', HOY), true);
  assert.equal(altaBloqueadaPorMenor(p, '2008-12-18', HOY), false);
  assert.equal(altaBloqueadaPorMenor(p, null, HOY), false);       // sin fecha no se afirma nada
  assert.equal(altaBloqueadaPorMenor(p, 'basura', HOY), false);
  assert.equal(esMenorParaAlta('1990-01-01', HOY), false);
});

test('cada ajuste es independiente y solo `true` activa', () => {
  assert.deepEqual(politicaDeFila({ politica_salud_desactivada: true, politica_ia_desactivada: 'true' }),
    { bloquearMenores: false, saludDesactivada: true, iaDesactivada: false });
});

test('si falla la lectura: IA y salud cerradas, las altas no se cortan', () => {
  assert.equal(POLITICA_SI_FALLA_LA_LECTURA.iaDesactivada, true);
  assert.equal(POLITICA_SI_FALLA_LA_LECTURA.saludDesactivada, true);
  assert.equal(POLITICA_SI_FALLA_LA_LECTURA.bloquearMenores, false);
});

// Contrato: los puntos de entrada siguen cableados a la política del estudio.
const leer = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
test('guardas cableadas', () => {
  assert.match(leer('lib/billing/billing-guard.ts'), /leerPoliticaEstudio\(studioId\)\)\.iaDesactivada/);
  assert.match(leer('lib/decision/db.ts'), /politica_ia_desactivada/);
  assert.match(leer('app/api/migracion/analizar/route.ts'), /\.iaDesactivada/);
  assert.match(leer('app/api/public/valoracion/route.ts'), /\.saludDesactivada/);
  assert.match(leer('app/api/socios/[id]/consentimiento-salud/route.ts'), /\.saludDesactivada/);
  assert.match(leer('app/api/public/checkout-embebido/route.ts'), /altaBloqueadaPorMenor/);
  assert.match(leer('app/api/socios/import/route.ts'), /altaBloqueadaPorMenor/);
  const mig = leer('supabase/migrations/20261218100000_politica_datos_estudio.sql');
  assert.match(mig, /politica_bloquear_menores boolean not null default false/);
  assert.match(mig, /s\.politica_bloquear_menores/);
});
