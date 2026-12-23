// «Semana completa»: una semana se premia una sola vez y solo con la clave canónica. Base efímera.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';
import { claveSemanaEstudio } from '../../lib/utils.ts';

const admin = clienteAdminLocal();
let a: StudioFixture; let b: StudioFixture; let socia: string; let socia2: string;
const lunes = claveSemanaEstudio(new Date(Date.now() - 7 * 86_400_000));

async function asistirLaSemana(socio: string) {
  const inicio = new Date(`${lunes}T12:00:00Z`);
  const sesion = `ses-${socio}`;
  for (const r of [
    await admin.from('sesiones').insert({ id: sesion, studio_id: a.studioId, inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 3_000_000).toISOString() }),
    await admin.from('reservas').insert({ id: `res-${socio}`, studio_id: a.studioId, sesion_id: sesion, socio_id: socio, estado: 'ASISTIDA' }),
  ]) assert.equal(r.error, null, r.error?.message);
}

const pedirComo = (quien: StudioFixture, studioId: string, socio: string, clave: string) =>
  quien.comoPropietaria.rpc('otorgar_credito_disparador', {
    p_studio_id: studioId, p_socio_id: socio, p_trigger: 'SEMANA_COMPLETA', p_ref_id: `${socio}:${clave}`,
  });

async function saldoDe(socio: string): Promise<number> {
  const r = await admin.from('member_credits').select('saldo').eq('socio_id', socio).maybeSingle();
  assert.equal(r.error, null, r.error?.message);
  return r.data?.saldo ?? 0;
}

before(async () => {
  a = await crearStudioConPropietaria(admin);
  b = await crearStudioConPropietaria(admin);
  socia = await crearSocia(admin, a.studioId);
  socia2 = await crearSocia(admin, a.studioId);
  await asistirLaSemana(socia);
  await asistirLaSemana(socia2);
  const regla = await admin.from('reward_rules').insert({ id: `rr-${socia}`, studio_id: a.studioId, nombre: 'Semana', trigger: 'SEMANA_COMPLETA', creditos: 30, activa: true });
  assert.equal(regla.error, null, regla.error?.message);
});
after(async () => { if (a) await limpiarFixtures(admin, [a, b].filter(Boolean)); });

test('la clave canónica premia una vez; repetirla u otra grafía no suma', async () => {
  const pedir = (clave: string) => pedirComo(a, a.studioId, socia, clave);
  const primera = await pedir(lunes);
  assert.equal(primera.error, null, primera.error?.message);
  assert.equal(primera.data?.[0]?.otorgado, true);
  assert.equal((await pedir(lunes)).data?.[0]?.otorgado, false);
  for (const otra of [lunes.replaceAll('-', ''), ` ${lunes}`, `${lunes} 00:00`]) {
    assert.match((await pedir(otra)).error?.message ?? '', /REF_ID_NO_DERIVADO/, JSON.stringify(otra));
  }
  assert.equal(await saldoDe(socia), 30);
});

test('pedidos simultáneos de la misma semana premian una sola vez', async () => {
  const otras = [lunes.replaceAll('-', ''), ` ${lunes}`, `${lunes} 00:00`];
  const claves = [...Array.from({ length: 6 }, () => lunes), ...otras];
  const respuestas = await Promise.all(claves.map((c) => pedirComo(a, a.studioId, socia2, c)));
  assert.equal(respuestas.filter((r) => r.data?.[0]?.otorgado === true).length, 1);
  assert.equal(await saldoDe(socia2), 30);
});

test('otro estudio no puede premiar la semana de una clienta ajena', async () => {
  const antes = await saldoDe(socia);
  assert.match((await pedirComo(b, a.studioId, socia, lunes)).error?.message ?? '', /STUDIO_MISMATCH/);
  assert.match((await pedirComo(b, b.studioId, socia, lunes)).error?.message ?? '', /SOCIO_NO_PERTENECE_AL_STUDIO/);
  assert.equal(await saldoDe(socia), antes);
});
