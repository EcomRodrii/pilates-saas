// Flujos de salud y de datos privados con sesión real (`authenticated`), de extremo a extremo. Sus funciones se
// apoyan en otras que solo ejecuta el dueño (migr 20261222220000): si ese permiso hiciera falta a la sesión,
// esto fallaría con 42501. Dos estudios ficticios, base efímera de CI.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clienteAdminLocal, crearInstructora, crearSesion, crearSocia, crearStudioConPropietaria, limpiarFixtures,
  limpiarInstructora, type InstructoraFixture, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
let a: StudioFixture; let b: StudioFixture;
let recepcion: InstructoraFixture; let gerencia: InstructoraFixture;
let suInstructora: InstructoraFixture; let otraInstructora: InstructoraFixture;
let socia: string; let sesion: string;

const ok = <T extends { error: { message: string } | null }>(r: T): T => {
  assert.equal(r.error, null, r.error?.message);
  return r;
};

before(async () => {
  a = await crearStudioConPropietaria(admin);
  b = await crearStudioConPropietaria(admin);
  recepcion = await crearInstructora(admin, a.studioId, 'RECEPCION');
  gerencia = await crearInstructora(admin, a.studioId, 'MANAGER');
  suInstructora = await crearInstructora(admin, a.studioId);
  otraInstructora = await crearInstructora(admin, a.studioId);
  socia = await crearSocia(admin, a.studioId);
  sesion = await crearSesion(admin, a.studioId, { instructorId: suInstructora.instructorId });
  ok(await admin.from('reservas').insert({ id: `res-${socia}`, studio_id: a.studioId, sesion_id: sesion, socio_id: socia, estado: 'CONFIRMADA' }));
  ok(await admin.from('socios').update({ consentimiento_salud_fecha: new Date().toISOString() }).eq('id', socia));
  ok(await admin.from('condiciones_salud').insert({
    id: `cond-${socia}`, studio_id: a.studioId, socio_id: socia, categoria: 'OTRO', etiqueta: 'prueba', inicio: '2026-01-01',
  }));
});

after(async () => {
  for (const i of [recepcion, gerencia, suInstructora, otraInstructora]) if (i) await limpiarInstructora(admin, i);
  await limpiarFixtures(admin, [a, b].filter(Boolean));
});

test('semáforo de salud: equipo del estudio sí, la instructora solo de quien atiende, otro estudio no', async () => {
  const ve = async (c: StudioFixture['comoPropietaria']) =>
    ok(await c.rpc('semaforo_salud_estudio', { p_studio_id: a.studioId })).data?.map((f: { socio_id: string }) => f.socio_id);
  assert.deepEqual(await ve(a.comoPropietaria), [socia]);
  assert.deepEqual(await ve(recepcion.comoInstructora), [socia]);
  assert.deepEqual(await ve(suInstructora.comoInstructora), [socia]);
  assert.deepEqual(await ve(otraInstructora.comoInstructora), []);
  assert.ok((await b.comoPropietaria.rpc('semaforo_salud_estudio', { p_studio_id: a.studioId })).error);
});

test('datos privados: recepción los escribe y los lee; gerencia no; otro estudio no ve nada', async () => {
  ok(await recepcion.comoInstructora.from('socios').update({ nif: '00000000T' }).eq('id', socia));
  const leidos = ok(await recepcion.comoInstructora.rpc('socios_datos_privados')).data as { id: string; nif: string | null }[];
  assert.equal(leidos.find(f => f.id === socia)?.nif, '00000000T');
  const negado = await gerencia.comoInstructora.from('socios').update({ nif: '11111111H' }).eq('id', socia);
  assert.match(negado.error?.message ?? '', /socios_guarda_datos_privados/);
  ok(await gerencia.comoInstructora.from('socios').update({ nombre: 'Otro' }).eq('id', socia));
  assert.deepEqual(ok(await gerencia.comoInstructora.rpc('socios_datos_privados')).data, []);
  assert.deepEqual(ok(await b.comoPropietaria.rpc('socios_datos_privados')).data, []);
});
