// I-128: el filtro de copias terminadas y la poda, contra PostgREST y Postgres de verdad (job `calidad-rls`).
// R2 es ficticio (no sale nada) y los datos son sintéticos.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clienteAdminLocal, clienteAnonLocal, crearStudioConPropietaria, limpiarFixtures, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';

process.env.R2_ACCOUNT_ID = 'cuenta-ficticia';
process.env.R2_ACCESS_KEY_ID = 'clave-ficticia';
process.env.R2_SECRET_ACCESS_KEY = 'secreto-ficticio';
process.env.R2_BUCKET_UE = 'bucket-ue';
delete process.env.R2_BUCKET;

const { copiasCompletas, COPIA_SUBIENDO } = await import('../../lib/backups/marca-subida.ts');
const { podarBackupsAntiguos } = await import('../../lib/engines/backup-engine.ts');

const admin = clienteAdminLocal();
const fetchReal = globalThis.fetch;
/** Objetos que se ha pedido borrar en el R2 ficticio; lo demás va al Supabase local. */
const borrados: string[] = [];
let A: StudioFixture;

before(async () => {
  A = await crearStudioConPropietaria(admin);
  globalThis.fetch = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = entrada instanceof Request ? entrada.url : String(entrada);
    if (!url.includes('.r2.cloudflarestorage.com/')) return fetchReal(entrada, init);
    borrados.push(url.split('/bucket-ue/')[1]);
    return new Response(null, { status: 204 });
  }) as typeof fetch;
});
after(async () => {
  globalThis.fetch = fetchReal;
  await limpiarFixtures(admin, [A].filter(Boolean));
});

const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const id = (nombre: string) => `${A.studioId}-${nombre}`;
const clave = (nombre: string) => `backups/${A.studioId}/${nombre}.json`;

async function copia(nombre: string, enR2: boolean, datos: unknown, minutos: number) {
  const { error } = await admin.from('backups').insert({
    id: id(nombre), studio_id: A.studioId, tipo: 'DIARIO', storage_key: enR2 ? clave(nombre) : null, datos, creado_en: hace(minutos),
  });
  assert.ifError(error);
}
const quedan = async () => ((await admin.from('backups').select('id').eq('studio_id', A.studioId)).data ?? [])
  .map(f => f.id.slice(A.studioId.length + 1)).sort();
const lista = async (cliente = A.comoPropietaria) => copiasCompletas(cliente, A.studioId, 'id').order('creado_en', { ascending: false });

test('la lista trae copias en tabla, confirmadas y dobles, y deja fuera solo la marca exacta', async () => {
  await copia('en-tabla', false, { socios: [] }, 10);
  await copia('confirmada', true, null, 11);
  await copia('doble', true, { socios: [{ id: 's1' }] }, 3 * 24 * 60);
  await copia('con-clave-marca', true, { ...COPIA_SUBIENDO, socios: [] }, 3 * 24 * 60);
  await copia('subiendo-ahora', true, COPIA_SUBIENDO, 1);
  await copia('cortada', true, COPIA_SUBIENDO, 2 * 24 * 60);

  const r = await lista();
  assert.ifError(r.error);
  assert.deepEqual((r.data as unknown as { id: string }[]).map(f => f.id.slice(A.studioId.length + 1)).sort(),
    ['con-clave-marca', 'confirmada', 'doble', 'en-tabla']);
});

test('si la lectura falla no hay lista y la poda no borra nada', async () => {
  const sinSesion = clienteAnonLocal();
  const r = await lista(sinSesion);
  assert.ok(r.error, 'anon no puede leer backups');
  assert.equal(r.data, null);
  await podarBackupsAntiguos(sinSesion, A.studioId, 'DIARIO', () => {});
  assert.equal(borrados.length, 0);
  assert.equal((await quedan()).length, 6);
});

test('la poda retira solo la cortada y las marcadas no expulsan copias buenas', async () => {
  // Con las 4 de arriba, el tope de diarias (14) justo lleno.
  for (let i = 0; i < 10; i++) await copia(`llena-${i}`, false, { socios: [] }, 20 + i);
  await podarBackupsAntiguos(admin, A.studioId, 'DIARIO', () => {});
  assert.deepEqual(borrados, [clave('cortada')]);
  const despues = await quedan();
  assert.equal(despues.length, 15);
  assert.ok(!despues.includes('cortada') && despues.includes('subiendo-ahora'));
});
