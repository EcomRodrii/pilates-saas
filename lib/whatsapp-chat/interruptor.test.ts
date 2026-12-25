import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reservasWhatsappAutorizadas, reservasWhatsappEnAlguno } from './interruptor.ts';

test('apagado salvo valor exacto: ni vacío, ni «true», ni una lista vacía encienden nada', () => {
  for (const v of [undefined, '', '0', 'true', 'on', ' 1', 'estudios:', 'estudios: , ']) {
    assert.equal(reservasWhatsappAutorizadas(v, 'est-a'), false, String(v));
    assert.equal(reservasWhatsappEnAlguno(v), false, String(v));
  }
});

test('⚠️ piloto: con `estudios:` solo entran los de la lista', () => {
  const v = 'estudios:est-a, est-b';
  assert.equal(reservasWhatsappAutorizadas(v, 'est-a'), true);
  assert.equal(reservasWhatsappAutorizadas(v, 'est-b'), true);
  assert.equal(reservasWhatsappAutorizadas(v, 'est-c'), false);
  assert.equal(reservasWhatsappAutorizadas(v, 'est'), false, 'un trozo del id no vale');
  assert.equal(reservasWhatsappAutorizadas(v, ''), false);
  assert.equal(reservasWhatsappEnAlguno(v), true);
});

test('`1` autoriza a todos, como hasta ahora', () => {
  assert.equal(reservasWhatsappAutorizadas('1', 'cualquiera'), true);
  assert.equal(reservasWhatsappEnAlguno('1'), true);
});

test('la casilla del estudio no basta: hacen falta las dos condiciones', async () => {
  const { reservasWhatsappActivas } = await import('./reservas-servidor.ts');
  const antes = process.env.WHATSAPP_RESERVAS_ACTIVO;
  try {
    process.env.WHATSAPP_RESERVAS_ACTIVO = 'estudios:est-a';
    assert.equal(reservasWhatsappActivas({ reservasMenu: true }, 'est-a'), true);
    assert.equal(reservasWhatsappActivas({ reservasMenu: false }, 'est-a'), false);
    assert.equal(reservasWhatsappActivas({ reservasMenu: true }, 'est-b'), false, 'marcó la casilla sin estar en el piloto');
  } finally {
    if (antes === undefined) delete process.env.WHATSAPP_RESERVAS_ACTIVO; else process.env.WHATSAPP_RESERVAS_ACTIVO = antes;
  }
});

test('pago y plaza fija: cada uno con su interruptor, apagados de serie', async () => {
  const { controlesWhatsapp } = await import('./interruptor.ts');
  assert.deepEqual(controlesWhatsapp({}, 'e1'), { pago: false, plazaFija: false });
  assert.deepEqual(controlesWhatsapp({ WHATSAPP_RESERVAS_ACTIVO: '1' }, 'e1'), { pago: false, plazaFija: false });
  assert.deepEqual(controlesWhatsapp({ WHATSAPP_PAGOS_ACTIVO: 'estudios:e1' }, 'e1'), { pago: true, plazaFija: false });
  assert.deepEqual(controlesWhatsapp({ WHATSAPP_PAGOS_ACTIVO: 'estudios:e1' }, 'e2'), { pago: false, plazaFija: false });
});
