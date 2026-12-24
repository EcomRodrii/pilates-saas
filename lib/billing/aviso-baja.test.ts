import { test } from 'node:test';
import assert from 'node:assert/strict';
import { avisarBajaProgramada, tocaLaBaja, type DependenciasAviso, type SubConBaja } from './aviso-baja.ts';

function mundo(sub: SubConBaja, fallos = 0) {
  const enviados: string[] = [];
  let pendientes = fallos;
  const deps: DependenciasAviso<SubConBaja> = {
    leer: async () => sub,
    destino: async () => ({ to: 'a@b.es', estudioNombre: 'Estudio', cadena: false }),
    enviar: async (_s, _d, clave) => {
      if (pendientes-- > 0) throw new Error('Resend caído');
      enviados.push(clave);
      return 'enviado';
    },
    // Como Stripe: tocar la suscripción puede mover `canceled_at`.
    marcar: async (_id, avisada) => {
      sub.metadata = { ...sub.metadata, bajaAvisada: avisada ? 'si' : '' };
      if (sub.canceled_at) sub.canceled_at += 1;
    },
  };
  return { deps, enviados };
}
const conBaja = (): SubConBaja => ({ id: 'sub_1', status: 'active', cancel_at_period_end: true, canceled_at: 100 });

test('una baja, un correo: la ruta y el webhook no lo repiten', async () => {
  const m = mundo(conBaja());
  assert.equal(await avisarBajaProgramada(m.deps, 'sub_1'), 'enviado');
  assert.equal(await avisarBajaProgramada(m.deps, 'sub_1'), 'ya');
  assert.deepEqual(m.enviados, ['baja-sub_1-100']);
});

test('si el envío falla no queda marcada y el reintento lo saca', async () => {
  const m = mundo(conBaja(), 1);
  await assert.rejects(avisarBajaProgramada(m.deps, 'sub_1'));
  assert.equal(await avisarBajaProgramada(m.deps, 'sub_1'), 'enviado');
  assert.equal(m.enviados.length, 1);
});

test('reactivar y volver a cancelar avisa otra vez; sin baja o ya cancelada, nada', async () => {
  const sub = conBaja();
  const m = mundo(sub);
  await avisarBajaProgramada(m.deps, 'sub_1');
  sub.cancel_at_period_end = false;
  assert.equal(await avisarBajaProgramada(m.deps, 'sub_1'), 'sin-baja');
  sub.cancel_at = 999; sub.canceled_at = 200;
  assert.equal(await avisarBajaProgramada(m.deps, 'sub_1'), 'enviado');
  sub.status = 'canceled';
  assert.equal(await avisarBajaProgramada(m.deps, 'sub_1'), 'sin-baja');
  assert.deepEqual(m.enviados, ['baja-sub_1-100', 'baja-sub_1-200']);
});

test('solo los cambios de baja disparan el aviso', () => {
  assert.equal(tocaLaBaja({ cancel_at_period_end: false }), true);
  assert.equal(tocaLaBaja({ cancel_at: null, canceled_at: null }), true);
  assert.equal(tocaLaBaja({ metadata: {} }), false);
  assert.equal(tocaLaBaja(undefined), false);
});
