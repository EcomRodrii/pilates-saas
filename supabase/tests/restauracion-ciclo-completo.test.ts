// Ensayo de restauración AISLADO con el camino real de la copia: se crea y cifra, se sube a R2, se descarga, se
// descifra y se restaura en un Supabase local. Datos sintéticos siempre. Por defecto R2 es de mentira, en memoria (job
// `calidad-rls`); con ENSAYO_R2_REAL=1 es un bucket de ensayo de verdad (.github/workflows/ensayo-restauracion-r2.yml),
// que tiene que estar vacío y cuyo nombre acaba en «-ensayo». No sustituye al ensayo con una copia real.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import {
  clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures,
} from '../../lib/db/rls-test-helpers.ts';

// Solo contra la base local: restaurar borra y reinserta tablas enteras.
assert.match(process.env.SUPABASE_LOCAL_URL ?? '', /^http:\/\/(127\.0\.0\.1|localhost)[:/]/, 'solo Supabase local');

const REAL = process.env.ENSAYO_R2_REAL === '1';
if (REAL) {
  assert.match(process.env.R2_BUCKET_UE ?? '', /^[a-z0-9-]+-ensayo$/, 'el bucket de ensayo tiene que acabar en -ensayo');
} else {
  Object.assign(process.env, {
    R2_ACCOUNT_ID: 'cuenta-ficticia', R2_ACCESS_KEY_ID: 'clave-ficticia', R2_SECRET_ACCESS_KEY: 'secreto-ficticio',
    R2_BUCKET_UE: 'bucket-ensayo',
  });
}
// La clave de cifrado nace y muere con la ejecución: nunca la de producción.
const CLAVE = randomBytes(32).toString('base64');
process.env.BACKUPS_CLAVE_CIFRADO = CLAVE;
delete process.env.R2_BUCKET;
delete process.env.BACKUPS_CLAVE_CIFRADO_ANTERIOR;

const { guardarBackup, cargarSnapshot, restaurarSnapshot, BACKUP_TABLES } = await import('../../lib/engines/backup-engine.ts');
const { inventarioR2, borrarSnapshots } = await import('../../lib/r2.ts');

const huella = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const memoria = new Map<string, Uint8Array<ArrayBuffer>>();
let subido: Uint8Array | undefined;
let bajado: Uint8Array | undefined;
let alterar = false;

/** R2 de mentira: lo justo para PUT, GET, DELETE y el listado. */
function enMemoria(metodo: string, url: URL, cuerpo: Uint8Array<ArrayBuffer> | undefined): Response {
  const clave = url.pathname.split('/').slice(2).join('/');
  if (metodo === 'PUT') { memoria.set(clave, cuerpo!); return new Response(null, { status: 200 }); }
  if (metodo === 'DELETE') { memoria.delete(clave); return new Response(null, { status: 204 }); }
  assert.equal(metodo, 'GET');
  if (url.searchParams.has('list-type')) {
    const claves = [...memoria.keys()].filter(k => k.startsWith(url.searchParams.get('prefix') ?? ''));
    return new Response(`<ListBucketResult>${claves.map(k => `<Key>${k}</Key>`).join('')}</ListBucketResult>`);
  }
  const objeto = memoria.get(clave);
  return objeto ? new Response(objeto.slice(), { status: 200 }) : new Response('<Code>NoSuchKey</Code>', { status: 404 });
}

const fetchReal = globalThis.fetch;
globalThis.fetch = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
  if (!url.hostname.endsWith('.r2.cloudflarestorage.com')) return fetchReal(entrada, init);
  const metodo = init?.method ?? (entrada instanceof Request ? entrada.method : 'GET');
  let cuerpo: Uint8Array<ArrayBuffer> | undefined;
  if (metodo === 'PUT') {
    cuerpo = new Uint8Array(await (init!.body as Blob).arrayBuffer());
    subido = cuerpo;
  }
  const res = REAL ? await fetchReal(entrada, init) : enMemoria(metodo, url, cuerpo);
  if (metodo !== 'GET' || url.searchParams.has('list-type') || !res.ok) return res;
  const bytes = new Uint8Array(await res.arrayBuffer());
  bajado = bytes.slice();
  if (alterar) bytes[bytes.length - 1] ^= 1;
  return new Response(bytes, { status: res.status, headers: res.headers });
}) as typeof fetch;
after(() => { globalThis.fetch = fetchReal; });

const enElBucket = async (prefijo: string) => (await inventarioR2(prefijo)).flatMap(b => b.claves);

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

test('copia cifrada → restauración aislada: recupera lo perdido íntegro y no devuelve lo suprimido', async (t) => {
  // Antes de escribir nada: un bucket con objetos no es el de ensayo.
  assert.equal((await enElBucket('')).length, 0, 'el bucket de ensayo tiene que estar vacío');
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
    assert.ok(subido && !Buffer.from(subido).includes(MARCA), 'el objeto va cifrado');
    const copia = await cargarSnapshot(fila as Parameters<typeof cargarSnapshot>[0]);
    assert.equal(huella(bajado!), huella(subido), 'lo descargado es byte a byte lo subido');
    t.diagnostic(`R2 ${REAL ? 'real' : 'en memoria'} · ${subido.length} bytes · sha256 ${huella(subido)}`);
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

    // Ni un objeto alterado ni otra clave llegan a dar una copia.
    alterar = true;
    await assert.rejects(cargarSnapshot(fila as Parameters<typeof cargarSnapshot>[0]), /no-descifra/, 'objeto alterado');
    alterar = false;
    process.env.BACKUPS_CLAVE_CIFRADO = randomBytes(32).toString('base64');
    await assert.rejects(cargarSnapshot(fila as Parameters<typeof cargarSnapshot>[0]), /clave-desconocida/, 'clave equivocada');
    process.env.BACKUPS_CLAVE_CIFRADO = CLAVE;
  } finally {
    alterar = false;
    try {
      // Solo lo de este estudio ficticio; después el bucket tiene que quedar como estaba: vacío.
      await borrarSnapshots(await enElBucket(`backups/${s.studioId}/`));
      assert.equal((await enElBucket('')).length, 0, 'el bucket de ensayo queda vacío');
    } finally { await limpiarFixtures(admin, [s]); }
  }
});
