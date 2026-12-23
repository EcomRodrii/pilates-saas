// Una propietaria que además se une al equipo de OTRO estudio: dos estudios de verdad, base de datos y GoTrue
// locales (los del job de RLS). Lo que se prueba es la cerradura real (current_studio_id/current_rol y la RLS),
// no la pantalla. Todo ficticio y sin correos.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
let propio: StudioFixture;
let invitante: StudioFixture;
let ajeno: StudioFixture;
let ficha: string;
const socias: Record<'propio' | 'invitante' | 'ajeno', string> = { propio: '', invitante: '', ajeno: '' };

before(async () => {
  propio = await crearStudioConPropietaria(admin);
  invitante = await crearStudioConPropietaria(admin);
  ajeno = await crearStudioConPropietaria(admin);
  socias.propio = await crearSocia(admin, propio.studioId);
  socias.invitante = await crearSocia(admin, invitante.studioId);
  socias.ajeno = await crearSocia(admin, ajeno.studioId);
  ficha = `instructor-${randomUUID()}`;
});

after(async () => { await limpiarFixtures(admin, [propio, invitante, ajeno]); });

const yo = () => propio.comoPropietaria;
const sede = async () => (await yo().rpc('current_studio_id')).data as string | null;
const rol = async () => (await yo().rpc('current_rol')).data as string | null;
const veo = async () => ((await yo().from('socios').select('id')).data ?? []).map(s => s.id as string).sort();
const elegir = async (studioId: string) => {
  const { error } = await yo().from('sesion_activa').upsert({ auth_user_id: propio.authUserId, studio_id: studioId });
  assert.ifError(error);
};

test('antes de aceptar: elegir el estudio que invita no da nada', async () => {
  await elegir(invitante.studioId);
  assert.equal(await sede(), propio.studioId);
  assert.deepEqual(await veo(), [socias.propio]);
});

test('aceptada: aparecen los dos estudios, cada uno con su rol y solo sus datos', async () => {
  const { error } = await admin.from('instructores').insert({
    id: ficha, studio_id: invitante.studioId, nombre: 'Invitada', rol: 'RECEPCION',
    auth_user_id: propio.authUserId, activo: true,
  });
  assert.ifError(error);

  const { data: estudios, error: errLista } = await yo().rpc('mis_estudios');
  assert.ifError(errLista);
  assert.deepEqual((estudios as { id: string }[]).map(e => e.id).sort(), [propio.studioId, invitante.studioId].sort());

  await elegir(invitante.studioId);
  assert.equal(await sede(), invitante.studioId);
  assert.equal(await rol(), 'RECEPCION');
  assert.deepEqual(await veo(), [socias.invitante]);

  await elegir(propio.studioId);
  assert.equal(await sede(), propio.studioId);
  assert.equal(await rol(), 'PROPIETARIO');
  assert.deepEqual(await veo(), [socias.propio]);
});

test('un tercer estudio no se puede elegir, ni escribir en la sesión de otra cuenta', async () => {
  await elegir(ajeno.studioId);
  assert.notEqual(await sede(), ajeno.studioId);
  assert.ok(!(await veo()).includes(socias.ajeno));
  const { error } = await yo().from('sesion_activa').upsert({ auth_user_id: ajeno.authUserId, studio_id: propio.studioId });
  assert.ok(error, 'la sesión activa de otra cuenta no se toca');
});

test('baja en el estudio que invitó: vuelve al suyo y deja de ver los datos', async () => {
  await elegir(invitante.studioId);
  const { error } = await admin.from('instructores').update({ activo: false }).eq('id', ficha);
  assert.ifError(error);
  assert.equal(await sede(), propio.studioId);
  assert.deepEqual(await veo(), [socias.propio]);
});
