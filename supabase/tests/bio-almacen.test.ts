// Tentare Bio (migr 20261231140000): a `bio-borrador` solo sube la propietaria o la gerencia de un estudio del piloto,
// en su carpeta; `bio-media` no lo escribe nadie desde el navegador; y la purga de un estudio vacía los dos.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clienteAdminLocal, crearInstructora, crearStudioConPropietaria, limpiarFixtures, limpiarInstructora,
  type InstructoraFixture, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';
import { borrarBioDelEstudio, nombresBio } from '../../lib/bio/archivos.ts';

const admin = clienteAdminLocal();
const PILOTO = 'studio-1';
const nombre = `${crypto.randomUUID()}.png`;
const png = () => new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')], { type: 'image/png' });
let gerencia: InstructoraFixture, recepcion: InstructoraFixture, otro: StudioFixture;

before(async () => {
  // El job de CI no siembra: studio-1 puede no existir.
  const { error } = await admin.from('studios').upsert({ id: PILOTO, nombre: 'Piloto Bio', plan: 'ESTUDIO' }, { onConflict: 'id', ignoreDuplicates: true });
  assert.ok(!error, error?.message);
  gerencia = await crearInstructora(admin, PILOTO, 'MANAGER');
  recepcion = await crearInstructora(admin, PILOTO, 'RECEPCION');
  otro = await crearStudioConPropietaria(admin);
});
after(async () => {
  await borrarBioDelEstudio(admin, PILOTO).catch(() => {});
  await limpiarInstructora(admin, gerencia);
  await limpiarInstructora(admin, recepcion);
  await limpiarFixtures(admin, [otro]);
});

const subir = (quien: InstructoraFixture['comoInstructora'], bucket: string, carpeta: string) =>
  quien.storage.from(bucket).upload(`${carpeta}/${crypto.randomUUID()}.png`, png(), { contentType: 'image/png' });

test('la gerencia del piloto sube a su carpeta; no a la de otro, ni al almacén público', async () => {
  const { error } = await gerencia.comoInstructora.storage.from('bio-borrador').upload(`${PILOTO}/${nombre}`, png(), { contentType: 'image/png' });
  assert.ok(!error, error?.message);
  assert.ok((await subir(gerencia.comoInstructora, 'bio-borrador', otro.studioId)).error, 'subió a la carpeta de otro estudio');
  assert.ok((await subir(gerencia.comoInstructora, 'bio-media', PILOTO)).error, 'subió al almacén público');
});

test('recepción no sube; la propietaria de un estudio fuera del piloto tampoco, ni a su propia carpeta', async () => {
  assert.ok((await subir(recepcion.comoInstructora, 'bio-borrador', PILOTO)).error);
  assert.ok((await subir(otro.comoPropietaria, 'bio-borrador', otro.studioId)).error, 'subió sin estar en el piloto');
  assert.ok((await subir(otro.comoPropietaria, 'bio-borrador', PILOTO)).error);
  assert.ok((await otro.comoPropietaria.storage.from('bio-borrador').download(`${PILOTO}/${nombre}`)).error, 'leyó el borrador ajeno');
});

test('el borrador no tiene URL pública', async () => {
  const { data } = admin.storage.from('bio-borrador').getPublicUrl(`${PILOTO}/${nombre}`);
  assert.ok((await fetch(data.publicUrl)).status >= 400);
});

test('la purga vacía los dos almacenes de ese estudio y no toca el de otro', async () => {
  for (const carpeta of [otro.studioId, PILOTO]) {
    const { error } = await admin.storage.from('bio-borrador').upload(`${carpeta}/purga.png`, png(), { contentType: 'image/png' });
    assert.ok(!error, error?.message);
  }
  const copia = await admin.storage.from('bio-borrador').copy(`${otro.studioId}/purga.png`, `${otro.studioId}/purga.png`, { destinationBucket: 'bio-media' });
  assert.ok(!copia.error, copia.error?.message);

  assert.equal(await borrarBioDelEstudio(admin, otro.studioId), 2);
  assert.deepEqual(await nombresBio(admin, 'bio-borrador', otro.studioId), []);
  assert.deepEqual(await nombresBio(admin, 'bio-media', otro.studioId), []);
  assert.ok((await nombresBio(admin, 'bio-borrador', PILOTO)).includes('purga.png'));
});
