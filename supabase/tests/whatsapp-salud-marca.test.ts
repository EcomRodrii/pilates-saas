// I118: el filtro «sin desconectar» de la salud de WhatsApp contra la API real de la base local (no un doble): marca ausente y
// marca vacía anotan el envío bueno; con motivo de desconexión, no. Dos estudios ficticios, sin Meta.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { clienteAdminLocal, crearStudioConPropietaria } from '../../lib/db/rls-test-helpers.ts';
import { registrarSaludIntegracion } from '../../lib/integraciones/registrar-salud.ts';

test('salud de un envío bueno: marca ausente o vacía sí, desconectada no, y solo la del estudio', async () => {
  const admin = clienteAdminLocal();
  const casos: [Record<string, string>, boolean][] = [[{}, true], [{ desconectadoMeta: '' }, true], [{ desconectadoMeta: 'PARTNER_REMOVED' }, false]];
  const estudios: string[] = [];
  for (const [config] of casos) {
    const { studioId } = await crearStudioConPropietaria(admin);
    estudios.push(studioId);
    const { error } = await admin.from('integraciones').insert({ id: `intg-${randomUUID()}`, studio_id: studioId, tipo: 'WHATSAPP', activo: true, config });
    assert.ifError(error);
  }
  const anotado = async (studioId: string) => {
    const { data, error } = await admin.from('integraciones').select('ultimo_ok_en').eq('studio_id', studioId).eq('tipo', 'WHATSAPP').single();
    assert.ifError(error);
    return data!.ultimo_ok_en !== null;
  };

  for (const [i, [, esperado]] of casos.entries()) {
    await registrarSaludIntegracion(admin, estudios[i], 'WHATSAPP', { ok: true });
    assert.equal(await anotado(estudios[i]), esperado, `caso ${i}`);
    if (i + 1 < casos.length) assert.equal(await anotado(estudios[i + 1]), false, 'no toca a otro estudio');
  }
});
