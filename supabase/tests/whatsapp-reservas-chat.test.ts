// Reservas por el chat de WhatsApp contra la base de datos real: repetir la confirmación no gasta otra sesión del bono, y un
// enlace «confirma que eres tú» de un estudio no vincula nada en otro.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
let n = 0;
const unico = (p: string) => `${p}-${process.pid}-${Date.now()}-${n++}`;
const alta = async (tabla: string, fila: Record<string, unknown>) => {
  const { error } = await admin.from(tabla).insert(fila);
  assert.equal(error, null, error?.message);
  return fila.id as string;
};

test('cada intento del chat lleva un id nuevo y aun así solo se gasta una sesión', async () => {
  const studio = await crearStudioConPropietaria(admin);
  try {
    const { studioId } = studio;
    const socioId = await crearSocia(admin, studioId);
    const tipo = await alta('tipos_clase', { id: unico('tipo'), studio_id: studioId, nombre: 'Reformer' });
    const inicio = Date.now() + 3 * 86_400_000;
    const sesionId = await alta('sesiones', {
      id: unico('ses'), studio_id: studioId, tipo_clase_id: tipo, aforo_maximo: 5,
      inicio: new Date(inicio).toISOString(), fin: new Date(inicio + 3_000_000).toISOString(),
    });
    const planId = await alta('planes_tarifa', { id: unico('plan'), studio_id: studioId, nombre: 'Bono', precio: 10, tipo: 'BONO', sesiones: 3 });
    const susId = await alta('suscripciones', {
      id: unico('sus'), studio_id: studioId, socio_id: socioId, plan_id: planId, estado: 'ACTIVA',
      fecha_inicio: new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10), sesiones_restantes: 3,
    });
    const reservar = () => admin.rpc('reservar_plaza_con_max_diario', {
      p_studio_id: studioId, p_sesion_id: sesionId, p_socio_id: socioId, p_reserva_id: unico('res-wa'), p_suscripcion_id: susId,
    });
    const saldo = async () => (await admin.from('suscripciones').select('sesiones_restantes').eq('id', susId).single()).data?.sesiones_restantes;

    // Dos pulsaciones a la vez y una tercera después.
    const juntas = await Promise.all([reservar(), reservar()]);
    assert.equal(juntas.filter((r) => !r.error).length, 1, juntas.map((r) => r.error?.message).join(' | '));
    assert.match(juntas.find((r) => r.error)!.error!.message, /YA_RESERVADA/);
    assert.match((await reservar()).error!.message, /YA_RESERVADA/);
    assert.equal(await saldo(), 2);
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
});

test('el enlace de vinculación de un estudio no sirve en otro', async () => {
  const a = await crearStudioConPropietaria(admin);
  const b = await crearStudioConPropietaria(admin);
  try {
    const [deA, deB] = [await crearSocia(admin, a.studioId), await crearSocia(admin, b.studioId)];
    const hash = unico('hash');
    const id = await alta('whatsapp_vinculaciones', {
      id: unico('vinc'), studio_id: a.studioId, contacto_ref: unico('bsuid:x'), token_hash: hash,
      expira_en: new Date(Date.now() + 600_000).toISOString(),
    });
    for (const [studioId, socioId] of [[b.studioId, deB], [a.studioId, deB], [b.studioId, deA]]) {
      const r = await admin.rpc('consumir_vinculacion_whatsapp', { p_token_hash: hash, p_studio_id: studioId, p_socio_id: socioId });
      assert.equal(r.data, 'FICHA_OTRO_ESTUDIO', r.error?.message);
    }
    const { data } = await admin.from('whatsapp_vinculaciones').select('usada_en').eq('id', id).single();
    assert.equal(data?.usada_en, null);
    const { count } = await admin.from('whatsapp_identidades').select('*', { count: 'exact', head: true }).in('studio_id', [a.studioId, b.studioId]);
    assert.equal(count, 0);
  } finally {
    await limpiarFixtures(admin, [a, b]);
  }
});
