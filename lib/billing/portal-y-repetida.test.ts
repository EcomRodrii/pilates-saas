import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const leer = (r: string) => readFileSync(new URL(`../../${r}`, import.meta.url), 'utf8');

test('el portal de la cadena solo lo abre quien la contrató, antes de crear la sesión de Stripe', () => {
  const s = leer('app/api/billing/portal/route.ts');
  const guarda = s.indexOf('titular && titular !== sesion.userId');
  assert.ok(guarda > 0 && guarda < s.indexOf('billingPortal.sessions.create'));
});

test('al caer una repetida se miran los clientes a nombre del estudio, y la que la sustituye queda identificada', () => {
  const s = leer('app/api/billing/webhook/route.ts');
  assert.match(s, /stripe\.customers\.search\(/);
  const marca = s.indexOf('await stripe.subscriptions.update(otra.id');
  assert.ok(marca > 0 && marca < s.indexOf('await actualizarSuscripcion(admin, stripe, { id: decision.sustituta }'));
});
