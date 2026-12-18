import test from 'node:test';
import assert from 'node:assert/strict';
import { esMenorParaAlta, IA_DATOS_CLIENTAS_ACTIVA, SALUD_ACTIVA, EDAD_MINIMA_ALTA } from './politica-datos.ts';

test('IA con datos de clientas y salud apagadas por política', () => {
  assert.equal(IA_DATOS_CLIENTAS_ACTIVA, false);
  assert.equal(SALUD_ACTIVA, false);
  assert.equal(EDAD_MINIMA_ALTA, 18);
});

test('menor de 18 en la fecha: bloquea; el día que cumple 18: no', () => {
  assert.equal(esMenorParaAlta('2010-06-15', '2026-12-18'), true);
  assert.equal(esMenorParaAlta('2008-12-19', '2026-12-18'), true);
  assert.equal(esMenorParaAlta('2008-12-18', '2026-12-18'), false);
  assert.equal(esMenorParaAlta('1990-01-01', '2026-12-18'), false);
});

test('sin fecha o fecha rara: no se puede afirmar que sea menor', () => {
  assert.equal(esMenorParaAlta(null, '2026-12-18'), false);
  assert.equal(esMenorParaAlta('basura', '2026-12-18'), false);
});

import { readFileSync } from 'node:fs';

// Contrato: los puntos de entrada de IA y salud siguen cableados a la política.
const leer = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('IA con datos de clientas: guardas cableadas', () => {
  assert.match(leer('lib/billing/billing-guard.ts'), /IA_DATOS_CLIENTAS_ACTIVA/);
  assert.match(leer('lib/decision/db.ts'), /if \(!IA_DATOS_CLIENTAS_ACTIVA\) return false/);
  assert.match(leer('app/api/migracion/analizar/route.ts'), /!IA_DATOS_CLIENTAS_ACTIVA/);
});

test('salud y menores: guardas cableadas', () => {
  for (const f of ['app/api/public/valoracion/route.ts', 'app/api/socios/[id]/consentimiento-salud/route.ts']) {
    assert.match(leer(f), /!SALUD_ACTIVA/);
  }
  assert.match(leer('app/api/public/checkout-embebido/route.ts'), /esMenorParaAlta/);
  assert.match(leer('app/api/socios/import/route.ts'), /esMenorParaAlta/);
  assert.match(leer('supabase/migrations/20261218100000_socios_bloquear_menores.sql'), /interval '18 years'/);
});
