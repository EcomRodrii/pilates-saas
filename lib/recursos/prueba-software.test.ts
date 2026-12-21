import test from 'node:test';
import assert from 'node:assert/strict';
import { casosPruebaSoftware, compararUmbralGratis, guionPruebaMarkdown, type DisciplinaPrueba } from './prueba-software.ts';
import { GRATIS_RESERVAS_MES } from '../landing/founding-gratis.ts';

test('el umbral es inclusivo y rechaza vacíos, fracciones, negativos y números inseguros', () => {
  for (const n of [0, GRATIS_RESERVAS_MES - 1, GRATIS_RESERVAS_MES]) assert.equal(compararUmbralGratis(String(n))?.supera, false);
  assert.equal(compararUmbralGratis(String(GRATIS_RESERVAS_MES + 1))?.supera, true);
  for (const invalid of ['', ' ', '-1', '1.5', '1e2', 'NaN', '9007199254740992']) assert.equal(compararUmbralGratis(invalid), null, invalid);
});

test('el guión distingue cuota fija, cuota con límites y bono, en las tres disciplinas', () => {
  for (const disciplina of ['reformer', 'yoga', 'barre'] as DisciplinaPrueba[]) {
    for (const modelo of ['bono', 'cuota'] as const) {
      for (const claseFija of [false, true]) {
        const casos = casosPruebaSoftware({ disciplina, modelo, claseFija });
        assert.equal(casos.length, 5);
        assert.equal(new Set(casos.map(c => c.id)).size, casos.length);
        assert.equal(casos[1].id, modelo === 'bono' ? 'bono' : claseFija ? 'cuota-fija' : 'cuota-limites');
      }
    }
  }
});

test('exporta solo observaciones activas y no presenta pruebas sin hacer como resultados', () => {
  const perfil = { disciplina: 'reformer', modelo: 'cuota', claseFija: true } as const;
  const vacio = guionPruebaMarkdown(perfil, {});
  assert.equal((vacio.match(/Resultado: Sin probar/g) ?? []).length, 5);
  const observado = guionPruebaMarkdown(perfil, { espera: 'No cumple' });
  assert.ok(observado.includes('Resultado: No cumple'));
  const bono = guionPruebaMarkdown({ ...perfil, modelo: 'bono' }, { 'cuota-fija': 'Cumple' });
  assert.ok(!bono.includes('Resultado: Cumple'));
  assert.ok(bono.includes('Clase fija: no'));
});
