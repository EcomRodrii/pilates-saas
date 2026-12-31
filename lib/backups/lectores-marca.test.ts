// I-128, fase 1: los lectores ya excluyen la marca de subida aunque nadie la escriba todavía. Datos sintéticos; R2 y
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

// El servidor anterior no conoce la marca. Lo que hoy impide que la restaure es que la ruta está cerrada: si se
// reabre, tiene que ser con el rechazo de la marcada ya desplegado.
test('la restauración sigue cerrada en esta fase', () => {
  assert.equal(RESTAURACION_DISPONIBLE, false);
});
