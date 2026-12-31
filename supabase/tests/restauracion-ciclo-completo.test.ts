// Ensayo de restauración AISLADO con el camino real de la copia (job `calidad-rls`, Supabase local): se crea y cifra,
// se «sube» a un R2 en memoria, se descarga, se descifra y se restaura. Datos sintéticos; nada sale a la red. Lo que
// hace `restaurar_backup` tabla a tabla está en restauracion-backup.test.ts. No sustituye al ensayo con una copia real.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures,
} from '../../lib/db/rls-test-helpers.ts';

// Solo contra la base local: restaurar borra y reinserta tablas enteras.
assert.match(process.env.SUPABASE_LOCAL_URL ?? '', /^http:\/\/(127\.0\.0\.1|localhost)[:/]/, 'solo Supabase local');

Object.assign(process.env, {
  R2_ACCOUNT_ID: 'cuenta-ficticia', R2_ACCESS_KEY_ID: 'clave-ficticia', R2_SECRET_ACCESS_KEY: 'secreto-ficticio',
  R2_BUCKET_UE: 'bucket-ue', BACKUPS_CLAVE_CIFRADO: Buffer.alloc(32, 7).toString('base64'),
});
delete process.env.R2_BUCKET;
delete process.env.BACKUPS_CLAVE_CIFRADO_ANTERIOR;

const { guardarBackup, cargarSnapshot, restaurarSnapshot, BACKUP_TABLES } = await import('../../lib/engines/backup-engine.ts');

const objetos = new Map<string, Uint8Array<ArrayBuffer>>();
const fetchReal = globalThis.fetch;
globalThis.fetch = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
  const url = entrada instanceof Request ? entrada.url : String(entrada);
  if (!url.includes('.r2.cloudflarestorage.com/')) return fetchReal(entrada, init);
  const req = entrada instanceof Request ? entrada : new Request(entrada, init);
  const clave = new URL(url).pathname.split('/').slice(2).join('/');
  if (req.method === 'PUT') {
    objetos.set(clave, new Uint8Array(await req.arrayBuffer()));
    return new Response(null, { status: 200 });
  }
  assert.equal(req.method, 'GET');
  const cuerpo = objetos.get(clave);
  return cuerpo ? new Response(cuerpo.slice(), { status: 200 }) : new Response('<Code>NoSuchKey</Code>', { status: 404 });
}) as typeof fetch;
after(() => { globalThis.fetch = fetchReal; });

const admin = clienteAdminLocal();
type Fila = Record<string, unknown>;
const TABLAS_CON_DATOS = ['notas_internas', 'notas_progreso', 'preferencias_socio'] as const;

async function filas(tabla: string, studioId: string, socioId?: string): Promise<Fila[]> {
  let q = admin.from(tabla).select('*').eq('studio_id', studioId);
  if (socioId) q = q.eq(tabla === 'socios' ? 'id' : 'socio_id', socioId);
  const { data, error } = await q;
  assert.ok(!error, `no se pudo leer ${tabla}: ${error?.message}`);
  return (data ?? []) as Fila[];
}
const deClienta = async (studioId: string, socioId: string) => Object.fromEntries(await Promise.all(
  ['socios', ...TABLAS_CON_DATOS].map(async t => [t, await filas(t, studioId, socioId)] as const)));

async function sembrar(studioId: string, socioId: string, marca: string) {
  const altas: [string, Fila][] = [
    ['notas_internas', { id: `ni-${socioId}`, studio_id: studioId, socio_id: socioId, texto: `${marca} interna` }],
    ['notas_progreso', { id: `np-${socioId}`, studio_id: studioId, socio_id: socioId, texto_libre: `${marca} progreso` }],
    ['preferencias_socio', { studio_id: studioId, socio_id: socioId, nivel: `${marca} nivel` }],
  ];
  for (const [tabla, fila] of altas) {
    const { error } = await admin.from(tabla).insert(fila);
    assert.ok(!error, `no se pudo sembrar ${tabla}: ${error?.message}`);
  }
}

test('copia cifrada → restauración aislada: recupera lo perdido íntegro y no devuelve lo suprimido', async () => {
  const s = await crearStudioConPropietaria(admin);
  try {
    const suprimida = await crearSocia(admin, s.studioId);
    const otra = await crearSocia(admin, s.studioId);
    const MARCA = `SUPRIMIR-${suprimida}`;
    await sembrar(s.studioId, suprimida, MARCA);
    await sembrar(s.studioId, otra, `CONSERVAR-${otra}`);
    const antes = await deClienta(s.studioId, otra);

    const { id, cifrada } = await guardarBackup(admin, { studioId: s.studioId, tipo: 'MANUAL' });
    assert.equal(cifrada, true);
    const { data: fila, error } = await admin.from('backups').select('id, studio_id, storage_key, datos').eq('id', id).single();
    assert.ok(!error, error?.message);
    const bytes = objetos.get(fila!.storage_key as string)!;
    assert.ok(bytes && !Buffer.from(bytes).includes(MARCA), 'el objeto va cifrado');
    const copia = await cargarSnapshot(fila as Parameters<typeof cargarSnapshot>[0]);
    assert.ok(JSON.stringify(copia).includes(MARCA), 'precondición: la copia SÍ lleva lo que luego se suprime');

    // Después de la copia: una supresión y una pérdida de datos de otra clienta.
    const sup = await admin.rpc('anonimizar_socio', { p_studio_id: s.studioId, p_socio_id: suprimida });
    assert.ok(!sup.error, sup.error?.message);
    for (const tabla of TABLAS_CON_DATOS) {
      const borrado = await admin.from(tabla).delete().eq('studio_id', s.studioId).eq('socio_id', otra);
      assert.ok(!borrado.error, borrado.error?.message);
      assert.equal((await filas(tabla, s.studioId, otra)).length, 0);
    }

    const r = await restaurarSnapshot(admin, s.studioId, copia, fila!.studio_id as string) as unknown as { reanonimizadas: number };
    assert.ok(r.reanonimizadas >= 1);

    // Integridad: lo de la otra clienta vuelve igual, campo por campo.
    assert.deepEqual(await deClienta(s.studioId, otra), antes);
    // Supresión: ni sus notas ni sus preferencias, y su marca no está en ninguna tabla de la copia.
    const [ficha] = await filas('socios', s.studioId, suprimida);
    assert.equal(ficha.nombre, 'Socia', 'la ficha sigue anonimizada');
    assert.match(String(ficha.email), /@anon\.invalid$/);
    assert.ok(ficha.borrado_en, 'sigue suprimida');
    for (const tabla of TABLAS_CON_DATOS) assert.deepEqual(await filas(tabla, s.studioId, suprimida), [], tabla);
    for (const tabla of BACKUP_TABLES) {
      const todo = JSON.stringify(await filas(tabla, s.studioId));
      assert.ok(!todo.includes(MARCA) && !todo.includes(`${suprimida}@rls-test.invalid`), `reaparece en ${tabla}`);
    }

    // Un objeto alterado no se llega a restaurar.
    bytes[bytes.length - 1] ^= 1;
    await assert.rejects(cargarSnapshot(fila as Parameters<typeof cargarSnapshot>[0]));
  } finally { await limpiarFixtures(admin, [s]); }
});
