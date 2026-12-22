// «Semana completa»: una semana se premia una sola vez y solo con la clave canónica. Base efímera.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';
import { claveSemanaEstudio } from '../../lib/utils.ts';

const admin = clienteAdminLocal();
let a: StudioFixture; let socia: string;
const lunes = claveSemanaEstudio(new Date(Date.now() - 7 * 86_400_000));

before(async () => {
  a = await crearStudioConPropietaria(admin);
  socia = await crearSocia(admin, a.studioId);
  const inicio = new Date(`${lunes}T12:00:00Z`);
  const sesion = `ses-${socia}`;
  for (const r of [
    await admin.from('sesiones').insert({ id: sesion, studio_id: a.studioId, inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 3_000_000).toISOString() }),
    await admin.from('reservas').insert({ id: `res-${socia}`, studio_id: a.studioId, sesion_id: sesion, socio_id: socia, estado: 'ASISTIDA' }),
    await admin.from('reward_rules').insert({ id: `rr-${socia}`, studio_id: a.studioId, nombre: 'Semana', trigger: 'SEMANA_COMPLETA', creditos: 30, activa: true }),
  ]) assert.equal(r.error, null, r.error?.message);
});
after(async () => { if (a) await limpiarFixtures(admin, [a]); });

test('la clave canónica premia una vez; repetirla u otra grafía no suma', async () => {
  const pedir = (clave: string) => a.comoPropietaria.rpc('otorgar_credito_disparador', {
    p_studio_id: a.studioId, p_socio_id: socia, p_trigger: 'SEMANA_COMPLETA', p_ref_id: `${socia}:${clave}`,
  });
  const primera = await pedir(lunes);
  assert.equal(primera.error, null, primera.error?.message);
  assert.equal(primera.data?.[0]?.otorgado, true);
  assert.equal((await pedir(lunes)).data?.[0]?.otorgado, false);
  for (const otra of [lunes.replaceAll('-', ''), ` ${lunes}`, `${lunes} 00:00`]) {
    assert.match((await pedir(otra)).error?.message ?? '', /REF_ID_NO_DERIVADO/, JSON.stringify(otra));
  }
  const saldo = await admin.from('member_credits').select('saldo').eq('socio_id', socia).single();
  assert.equal(saldo.data?.saldo, 30);
});
