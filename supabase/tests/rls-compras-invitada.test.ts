// `compras_invitada` y `anonimizar_socio_con_pendientes` (migr 20261229210000), contra Postgres de verdad
// (job `calidad-rls`): solo el servidor las toca, y una compra solo está entregada si su recibo tiene ficha.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { clienteAdminLocal, clienteAnonLocal, crearStudioConPropietaria, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();

test('nadie del cliente lee ni escribe compras_invitada ni ejecuta la supresión, ni la propietaria', async () => {
  const a = await crearStudioConPropietaria(admin);
  const id = randomUUID();
  try {
    const { error } = await admin.from('compras_invitada').insert({ id, studio_id: a.studioId, pagador: 'eprueba' });
    assert.ifError(error);
    // 42501 y no «cualquier error»: una columna mal escrita o una función que no existe no acreditan el permiso.
    const denegado = async (op: PromiseLike<{ error: { code?: string } | null }>, que: string) =>
      assert.equal((await op).error?.code, '42501', que);
    for (const [quien, cliente] of [['propietaria', a.comoPropietaria], ['anónimo', clienteAnonLocal()]] as const) {
      await denegado(cliente.from('compras_invitada').select('id'), `${quien}: leer`);
      await denegado(cliente.from('compras_invitada').insert({ id: randomUUID(), studio_id: a.studioId, pagador: 'x' }), `${quien}: crear`);
      await denegado(cliente.from('compras_invitada').update({ pagador: 'y' }).eq('id', id), `${quien}: cambiar`);
      await denegado(cliente.from('compras_invitada').delete().eq('id', id), `${quien}: borrar`);
      await denegado(cliente.rpc('anonimizar_socio_con_pendientes', { p_studio_id: a.studioId, p_socio_id: 'no' }), `${quien}: suprimir`);
    }
    const { data: sigue } = await admin.from('compras_invitada').select('pagador').eq('id', id).single();
    assert.equal(sigue?.pagador, 'eprueba', 'control: la fila sigue igual');
  } finally {
    await admin.from('compras_invitada').delete().eq('studio_id', a.studioId);
    await limpiarFixtures(admin, [a]);
  }
});

test('la supresión señala lo no entregado y el recibo sin ficha, no el entregado ni lo de otra persona', async () => {
  const a = await crearStudioConPropietaria(admin);
  const socio = `soc-inv-${Date.now()}`;
  const email = `${socio}@rls-test.invalid`;
  const pagador = `e${createHash('sha256').update(email).digest('hex').slice(0, 16)}`;
  const ref = (n: string) => `pi_${socio}_${n}`;
  const recibo = (n: string) => `rec-web-${socio}_${n}`;
  try {
    assert.ifError((await admin.from('socios').insert({ id: socio, studio_id: a.studioId, nombre: 'Ficticia', apellidos: 'Prueba', email })).error);
    assert.ifError((await admin.from('compras_invitada').insert([
      ...['entregado', 'retenido', 'sin_recibo'].map((n) => ({ id: randomUUID(), studio_id: a.studioId, pagador, referencia: ref(n), recibo_id: recibo(n) })),
      { id: randomUUID(), studio_id: a.studioId, pagador: 'eotra', referencia: ref('ajeno'), recibo_id: recibo('ajeno') },
      { id: randomUUID(), studio_id: a.studioId, pagador: 'guest', referencia: ref('sin_correo'), recibo_id: recibo('sin_correo') },
    ])).error);
    const fila = { studio_id: a.studioId, concepto: 'Prueba', importe: 1, estado: 'COBRADO', fecha_vencimiento: '2027-01-01' };
    assert.ifError((await admin.from('recibos').insert([
      { ...fila, id: recibo('entregado'), socio_id: socio },
      { ...fila, id: recibo('retenido'), socio_id: null },
    ])).error);

    assert.ifError((await admin.rpc('anonimizar_socio_con_pendientes', { p_studio_id: a.studioId, p_socio_id: socio })).error);
    const { data } = await admin.from('supresiones').select('terceros_pendientes').eq('studio_id', a.studioId).eq('socio_id', socio).single();
    const refs = (data?.terceros_pendientes as { ref: string }[]).map((p) => p.ref);
    assert.ok(refs.includes(`sin-verificar:${ref('retenido')}`));
    assert.ok(refs.includes(`sin-verificar:${ref('sin_recibo')}`));
    assert.ok(refs.includes('sin-verificar:sin-correo'), 'una compra sin correo sin entregar no se puede descartar');
    assert.ok(!refs.some((r) => r.includes('_entregado') || r.includes('_ajeno')));
  } finally {
    await admin.from('compras_invitada').delete().eq('studio_id', a.studioId);
    await admin.from('recibos').delete().eq('studio_id', a.studioId);
    await limpiarFixtures(admin, [a]);
  }
});
