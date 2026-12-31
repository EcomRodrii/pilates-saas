// I-128: los lectores excluyen la marca de subida a medias. Datos sintéticos; R2 y
// base ficticios. Cómo filtra PostgREST de verdad se prueba en supabase/tests/copias-subida-marcada.test.ts.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';

process.env.R2_ACCOUNT_ID = 'cuenta-ficticia';
process.env.R2_ACCESS_KEY_ID = 'clave-ficticia';
process.env.R2_SECRET_ACCESS_KEY = 'secreto-ficticio';
process.env.R2_BUCKET_UE = 'bucket-ue';
delete process.env.R2_BUCKET;

const { cargarSnapshot } = await import('../engines/backup-engine.ts');
const { COPIA_SUBIENDO } = await import('./marca-subida.ts');
const { RESTAURACION_DISPONIBLE } = await import('./restauracion.ts');
const fetchReal = globalThis.fetch;
after(() => { globalThis.fetch = fetchReal; });

test('una marcada no se carga para restaurar ni se pide a R2', async () => {
  globalThis.fetch = (async () => { throw new Error('no debía salir'); }) as typeof fetch;
  await assert.rejects(
    cargarSnapshot({ id: 'b', storage_key: 'backups/estudio-x/b.json', datos: COPIA_SUBIENDO } as unknown as Parameters<typeof cargarSnapshot>[0]),
    /no terminó de subirse/,
  );
});

// Un servidor anterior a la marca no la conoce. Lo que hoy impide que la restaure es que la ruta está cerrada: si se
// reabre, tiene que ser con el rechazo de la marcada ya desplegado.
test('la restauración sigue cerrada', () => {
  assert.equal(RESTAURACION_DISPONIBLE, false);
});
