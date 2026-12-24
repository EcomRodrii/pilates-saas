import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pendientesDeGolpe } from './cobro-en-lote.ts';

const r = (id: string, p: Partial<{ estado: string; socioId: string; proximoReintento: string }> = {}) =>
  ({ id, estado: 'PENDIENTE', socioId: 'a', proximoReintento: null as string | null, ...p });

test('el cobro de varios deja fuera lo programado y lo que no está pendiente, y respeta la clienta', () => {
  const lista = [r('1'), r('2', { proximoReintento: '2027-01-01T00:00:00Z' }), r('3', { estado: 'COBRADO' }), r('4', { socioId: 'b' })];
  assert.deepEqual(pendientesDeGolpe(lista).map(x => x.id), ['1', '4']);
  assert.deepEqual(pendientesDeGolpe(lista, 'a').map(x => x.id), ['1']);
  for (const enMarcha of ['checkoutSessionId', 'cobroMostradorPi', 'confirmacionPendienteDesde']) {
    assert.deepEqual(pendientesDeGolpe([{ ...r('5'), [enMarcha]: 'x' }]), [], enMarcha);
  }
});

test('el botón, el diálogo y la acción usan la misma lista, y el servidor ya deja fuera lo programado', () => {
  for (const f of ['../studio-context.tsx', '../../app/(dashboard)/dashboard/page.tsx', '../../components/clientas/ficha-clienta.tsx']) {
    assert.match(readFileSync(new URL(f, import.meta.url), 'utf8'), /pendientesDeGolpe\(/, f);
  }
  const ficha = readFileSync(new URL('../../components/clientas/ficha-clienta.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(ficha, /Cobrar pendientes \(\{pendientes\.length\}\)/);
  assert.match(readFileSync(new URL('../billing/remesa-sepa-reglas.ts', import.meta.url), 'utf8'), /COLUMNAS_COBRO_EN_MARCHA = \[\s*'proximo_reintento'/);
});
