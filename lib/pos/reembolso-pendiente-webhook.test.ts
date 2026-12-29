// Un reembolso sin confirmar no se apunta en una venta de Caja, venga por el aviso de Stripe o por la conciliación.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { reembolsosConfirmados } from '../billing/revertir-compra-de-clase.ts';

const leer = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');

test('pendiente o sin terminar no es confirmado; un fallido o anulado no cuenta', () => {
  for (const status of ['pending', 'requires_action']) assert.equal(reembolsosConfirmados([{ status: 'succeeded' }, { status }]), false);
  assert.equal(reembolsosConfirmados([{ status: 'succeeded' }, { status: 'failed' }, { status: 'canceled' }]), true);
  assert.equal(reembolsosConfirmados([]), false);
});

test('toda anotación de una venta de Caja va detrás de la comprobación', () => {
  for (const [f, veces] of [['app/api/stripe/webhook/route.ts', 3], ['lib/inngest/conciliar-reembolsos.ts', 1]] as const) {
    const partes = leer(f).split('await procesarReembolsoVentaPos(admin, {');
    assert.equal(partes.length - 1, veces, f);
    for (const antes of partes.slice(0, -1)) assert.match(antes.slice(-700), /reembolsosDelCargoConfirmados\(stripe, charge\.id/, f);
  }
});

test('un parcial que falla también baja el acumulado', () => {
  assert.match(leer('app/api/stripe/webhook/route.ts'), /if \(\(venta\.devuelta_en \|\| sobra\) && !sigueTotalmenteDevueltoPos\)/);
});

test('si el pendiente falla o se anula, los confirmados se apuntan entonces', () => {
  const f = leer('app/api/stripe/webhook/route.ts');
  const aqui = f.indexOf("(refund.status === 'failed' || refund.status === 'canceled') && piId && chargeId && event.account");
  assert.ok(aqui > f.indexOf('(venta.devuelta_en || sobra)'), 'después de deshacer lo que sobrara');
});
