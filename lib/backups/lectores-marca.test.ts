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
const { COPIA_SUBIENDO, FILTRO_COPIA_COMPLETA, esCopiaSubiendo } = await import('./marca-subida.ts');
process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'http://dummy.invalid';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= 'dummy';
const { fetchDeferredStudioDataCon } = await import('../supabase-data.ts');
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

// El listado del panel: el cargador de verdad con una base falsa que solo filtra `backups`. Que PostgREST entienda ese
// filtro lo prueba supabase/tests/copias-subida-marcada.test.ts.
test('el listado del panel pide solo copias terminadas y no enseña una que está subiendo', async () => {
  const fila = (id: string, datos: unknown) => ({ id, studio_id: 'estudio-x', tipo: 'DIARIO', creado_en: '2026-12-31T03:00:00Z', datos });
  const filas = [fila('confirmada', null), fila('en-tabla', { socios: [] }), fila('subiendo', COPIA_SUBIENDO)];
  const pedidos: string[] = [];
  const consulta = (tabla: string) => {
    let salida: unknown[] = tabla === 'backups' ? filas : [];
    const q: unknown = new Proxy({}, {
      get(_t, k) {
        if (k === 'then') return (ok: (v: unknown) => void) => ok({ data: salida, error: null, count: salida.length });
        return (...a: unknown[]) => {
          if (tabla === 'backups' && k === 'or') {
            pedidos.push(String(a[0]));
            if (a[0] === FILTRO_COPIA_COMPLETA) salida = filas.filter(f => !esCopiaSubiendo(f.datos));
          }
          return q;
        };
      },
    });
    return q;
  };
  const db = { from: consulta, rpc: () => consulta('rpc') };
  const datos = await fetchDeferredStudioDataCon(db as unknown as Parameters<typeof fetchDeferredStudioDataCon>[0], 'estudio-x');
  assert.deepEqual(pedidos, [FILTRO_COPIA_COMPLETA]);
  assert.deepEqual(datos.backups.map(b => b.id), ['confirmada', 'en-tabla']);
});
