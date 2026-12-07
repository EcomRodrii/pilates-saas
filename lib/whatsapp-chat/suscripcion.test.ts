import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suscribirParaChat } from './suscripcion.ts';

const espia = (resultado: { ok: true } | { ok: false; error: string } = { ok: true }) => {
  const llamadas: string[] = [];
  return { llamadas, fn: async (_t: string, cuenta: string) => { llamadas.push(cuenta); return resultado; } };
};

test('sin el chat encendido no se toca nada en Meta', async () => {
  const e = espia();
  assert.deepEqual(await suscribirParaChat({ cuentaId: '1834617044371755' }, 't', e.fn), { estado: 'sin-chat' });
  assert.deepEqual(await suscribirParaChat(null, 't', e.fn), { estado: 'sin-chat' });
  assert.equal(e.llamadas.length, 0);
});

test('chat encendido y conexión a mano: suscribe la cuenta pegada', async () => {
  const e = espia();
  assert.deepEqual(await suscribirParaChat({ chatReservas: 'true', cuentaId: ' 1834617044371755 ' }, 't', e.fn), { estado: 'suscrita' });
  assert.deepEqual(e.llamadas, ['1834617044371755']);
});

test('con registro de Meta manda su wabaId', async () => {
  const e = espia();
  await suscribirParaChat({ chatReservas: 'true', wabaId: '111111', cuentaId: '222222' }, 't', e.fn);
  assert.deepEqual(e.llamadas, ['111111']);
});

test('sin ID de cuenta lo dice, en vez de dar el chat por listo', async () => {
  const e = espia();
  const r = await suscribirParaChat({ chatReservas: 'true' }, 't', e.fn);
  assert.equal(r.estado, 'aviso');
  assert.equal(e.llamadas.length, 0);
});

test('un ID que no son cifras no llega nunca a la URL de Meta', async () => {
  const e = espia();
  for (const malo of ['../me', '123/subscribed_apps?x=1', 'abc', '12 34', '1']) {
    const r = await suscribirParaChat({ chatReservas: 'true', cuentaId: malo }, 't', e.fn);
    assert.equal(r.estado, 'aviso', malo);
  }
  assert.equal(e.llamadas.length, 0);
});

test('si Meta rechaza la suscripción, el aviso lleva su motivo', async () => {
  const e = espia({ ok: false, error: 'Sin permiso' });
  const r = await suscribirParaChat({ chatReservas: 'true', cuentaId: '1834617044371755' }, 't', e.fn);
  assert.equal(r.estado, 'aviso');
  assert.match((r as { aviso: string }).aviso, /Sin permiso/);
});
