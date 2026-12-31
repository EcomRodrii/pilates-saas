// I-128: ningún objeto de copia puede quedar en R2 sin una fila que lo nombre. R2 y la base son ficticios y
// sintéticos: `fetch` está sustituido y no sale nada a la red.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';

process.env.R2_ACCOUNT_ID = 'cuenta-ficticia';
process.env.R2_ACCESS_KEY_ID = 'clave-ficticia';
process.env.R2_SECRET_ACCESS_KEY = 'secreto-ficticio';
process.env.R2_BUCKET_UE = 'bucket-ue';
delete process.env.R2_BUCKET;

const { guardarBackup, podarBackupsAntiguos, cargarSnapshot, MARGEN_SUBIDA_MS } = await import('../engines/backup-engine.ts');
const { esCopiaSubiendo, COPIA_SUBIENDO, FILTRO_COPIA_COMPLETA } = await import('./marca-subida.ts');
const fetchReal = globalThis.fetch;
after(() => { globalThis.fetch = fetchReal; });

interface Fila { id: string; storage_key: string | null; datos: unknown; creado_en: string; tipo: string }
type Fallos = Partial<Record<'insert' | 'update' | 'delete' | 'marcadas', 'no-entra' | 'sin-respuesta' | 'cae'>>;

/** Tabla `backups` en memoria; el resto de tablas del snapshot, vacías. */
function mundo(fallos: Fallos = {}, r2: { put?: 'ok' | 'corte' | 'rechaza'; borrar?: boolean } = {}) {
  const filas = new Map<string, Fila>();
  const objetos = new Set<string>();
  globalThis.fetch = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = entrada instanceof Request ? entrada.url : String(entrada);
    const metodo = entrada instanceof Request ? entrada.method : init?.method;
    const clave = url.split('/bucket-ue/')[1];
    if (metodo === 'PUT') {
      // La fila ya tiene que estar apuntada cuando el objeto llega a R2.
      assert.ok([...filas.values()].some((f) => f.storage_key === clave), 'se sube sin fila');
      if (r2.put === 'rechaza') return new Response('', { status: 500 });
      objetos.add(clave);
      if (r2.put === 'corte') throw new Error('corte tras el PUT');
      return new Response(null, { status: 200 });
    }
    assert.equal(metodo, 'DELETE');
    if (r2.borrar === false) throw new Error('red');
    objetos.delete(clave);
    return new Response(null, { status: 204 });
  }) as typeof fetch;

  function backups() {
    let op: 'select' | 'insert' | 'update' | 'delete' = 'select';
    let cambio: Partial<Fila> = {};
    const filtros: ((f: Fila) => boolean)[] = [];
    let porMarca = false;
    const ejecutar = () => {
      if (porMarca && fallos.marcadas) return { data: null, error: { message: 'no se leen las marcadas' } };
      const casan = () => [...filas.values()].filter((f) => filtros.every((x) => x(f)));
      const fallo = op === 'select' ? undefined : fallos[op];
      if (fallo === 'cae') throw new Error(`se corta en ${op}`);
      if (fallo === 'no-entra') return { data: null, error: { message: `${op} falla` } };
      const tocadas = op === 'insert' ? [cambio as Fila] : casan();
      for (const f of tocadas) {
        if (op === 'insert') filas.set(f.id, { ...f });
        if (op === 'update') Object.assign(f, cambio);
        if (op === 'delete') filas.delete(f.id);
      }
      if (fallo === 'sin-respuesta') return { data: null, error: { message: `${op} sin respuesta` } };
      return { data: tocadas, error: null };
    };
    const q: Record<string, unknown> = {
      insert: (v: Fila) => { op = 'insert'; cambio = v; return q; },
      update: (v: Partial<Fila>) => { op = 'update'; cambio = v; return q; },
      delete: () => { op = 'delete'; return q; },
      select: () => q,
      order: () => q,
      // El doble solo entiende el filtro de la app; cómo lo interpreta PostgREST se prueba en supabase/tests.
      or: (e: string) => { assert.equal(e, FILTRO_COPIA_COMPLETA); filtros.push((f) => f.datos === null || JSON.stringify(f.datos) !== JSON.stringify(COPIA_SUBIENDO)); return q; },
      eq: (c: keyof Fila, v: unknown) => {
        if (c === 'id' || c === 'tipo') filtros.push((f) => f[c] === v);
        // Igualdad de jsonb, como PostgREST.
        if (c === 'datos') { porMarca = true; filtros.push((f) => JSON.stringify(f.datos) === v); }
        return q;
      },
      in: (_: string, ids: string[]) => { filtros.push((f) => ids.includes(f.id)); return q; },
      then: (bien: (r: unknown) => unknown, mal?: (e: unknown) => unknown) => new Promise((ok) => ok(ejecutar())).then(bien, mal),
    };
    return q;
  }
  const vacia = (): unknown => new Proxy({}, {
    get: (_, p) => p === 'then' ? (bien: (r: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(bien) : () => vacia(),
  });
  const admin = { from: (t: string) => (t === 'backups' ? backups() : vacia()) } as unknown as SupabaseClient;
  return { admin, filas, objetos };
}

const guardar = (admin: SupabaseClient, creadoEn?: string) =>
  guardarBackup(admin, { studioId: 'estudio-x', tipo: 'DIARIO', id: 'bak-1', creadoEn });
const sinHuerfanos = (m: ReturnType<typeof mundo>) => {
  const nombrados = new Set([...m.filas.values()].map((f) => f.storage_key));
  for (const o of m.objetos) assert.ok(nombrados.has(o), `huérfano: ${o}`);
};
const antigua = () => new Date(Date.now() - MARGEN_SUBIDA_MS - 60_000).toISOString();

test('todo bien: objeto y fila confirmada', async () => {
  const m = mundo();
  await guardar(m.admin);
  assert.equal(m.filas.get('bak-1')?.datos, null);
  assert.equal(m.objetos.size, 1);
});

test('el registro no entra: no se sube nada, aunque tampoco se pudiera borrar', async () => {
  const m = mundo({ insert: 'no-entra' }, { borrar: false });
  await assert.rejects(guardar(m.admin));
  assert.equal(m.objetos.size, 0);
  assert.equal(m.filas.size, 0);
});

test('I-128: el objeto llega y fallan la confirmación y el borrado: queda nombrado y la poda lo retira', async () => {
  for (const [fallos, r2] of [[{ update: 'no-entra' }, { borrar: false }], [{}, { put: 'corte', borrar: false }]] as const) {
    const m = mundo(fallos, r2);
    await assert.rejects(guardar(m.admin, antigua()));
    assert.equal(m.objetos.size, 1);
    sinHuerfanos(m);
    assert.notEqual(m.filas.get('bak-1')?.datos, null);
  }
});

test('la poda retira la marcada antigua, deja la reciente y no la cuenta como copia', async () => {
  for (const [creadoEn, queda] of [[antigua(), 0], [new Date().toISOString(), 1]] as const) {
    const m = mundo({ update: 'no-entra' });
    await assert.rejects(guardar(m.admin, creadoEn));
    await podarBackupsAntiguos(m.admin, 'estudio-x', 'DIARIO', () => {});
    assert.equal(m.filas.size, queda);
    assert.equal(m.objetos.size, queda);
  }
});

test('la poda de manuales también retira una diaria cortada', async () => {
  const m = mundo({ update: 'no-entra' });
  await assert.rejects(guardar(m.admin, antigua()));
  await podarBackupsAntiguos(m.admin, 'estudio-x', 'MANUAL', () => {});
  assert.equal(m.objetos.size + m.filas.size, 0);
});

test('la poda con R2 caído no suelta la fila de una marcada', async () => {
  const m = mundo({ update: 'no-entra' }, { borrar: false });
  await assert.rejects(guardar(m.admin, antigua()));
  await podarBackupsAntiguos(m.admin, 'estudio-x', 'DIARIO', () => {});
  assert.equal(m.filas.size, 1);
  sinHuerfanos(m);
});

test('falla la subida: la fila se queda marcada, sin pedir borrado, hasta la poda', async () => {
  for (const put of ['rechaza', 'corte'] as const) {
    const m = mundo({}, { put });
    await assert.rejects(guardar(m.admin, antigua()));
    assert.ok(esCopiaSubiendo(m.filas.get('bak-1')?.datos));
    sinHuerfanos(m);
    await podarBackupsAntiguos(m.admin, 'estudio-x', 'DIARIO', () => {});
    assert.equal(m.objetos.size + m.filas.size, 0);
  }
});

test('la fila entra pero se pierde la respuesta: no se sube nada y la poda la retira', async () => {
  const m = mundo({ insert: 'sin-respuesta' });
  await assert.rejects(guardar(m.admin, antigua()));
  assert.equal(m.objetos.size, 0);
  await podarBackupsAntiguos(m.admin, 'estudio-x', 'DIARIO', () => {});
  assert.equal(m.filas.size, 0);
});

test('la confirmación se cae: la fila sigue marcada y la poda la retira', async () => {
  const m = mundo({ update: 'cae' });
  await assert.rejects(guardar(m.admin, antigua()), /se corta en update/);
  assert.ok(esCopiaSubiendo(m.filas.get('bak-1')?.datos));
  sinHuerfanos(m);
  await podarBackupsAntiguos(m.admin, 'estudio-x', 'DIARIO', () => {});
  assert.equal(m.objetos.size + m.filas.size, 0);
});

test('la confirmación entra pero se pierde la respuesta: es una copia válida y no se retira', async () => {
  const m = mundo({ update: 'sin-respuesta' });
  await assert.rejects(guardar(m.admin, antigua()));
  await podarBackupsAntiguos(m.admin, 'estudio-x', 'DIARIO', () => {});
  assert.equal(m.filas.get('bak-1')?.datos, null);
  assert.equal(m.objetos.size, 1);
});

test('copia doble válida (objeto y snapshot en la fila): no es una subida a medias', async () => {
  // Incluye un snapshot que, además, trae la clave de la marca: solo la marca EXACTA cuenta.
  for (const datos of [{ socios: [{ id: 's1' }] }, { subiendo: true, socios: [] }, {}]) {
    const m = mundo();
    const clave = 'backups/estudio-x/doble.json';
    m.filas.set('doble', { id: 'doble', tipo: 'DIARIO', storage_key: clave, datos, creado_en: antigua() });
    m.objetos.add(clave);
    assert.equal(esCopiaSubiendo(datos), false);
    await podarBackupsAntiguos(m.admin, 'estudio-x', 'DIARIO', () => {});
    assert.equal(m.filas.size, 1);
    assert.equal(m.objetos.size, 1);
  }
});

test('una marcada no se restaura y ni siquiera se pide a R2', async () => {
  globalThis.fetch = (async () => { throw new Error('no debía salir'); }) as typeof fetch;
  await assert.rejects(
    cargarSnapshot({ id: 'bak-1', storage_key: 'backups/estudio-x/bak-1.json', datos: COPIA_SUBIENDO } as never),
    /no terminó de subirse/,
  );
});

test('una marcada no cuenta para la retención: no expulsa ninguna copia de verdad', async () => {
  for (const fallos of [{}, { marcadas: 'no-entra' }] as const) {
    const m = mundo(fallos);
    // El tope de diarias (14) lleno de copias buenas y una marcada reciente, la más nueva.
    for (let i = 0; i < 14; i++) {
      m.filas.set(`b${i}`, { id: `b${i}`, tipo: 'DIARIO', storage_key: null, datos: { socios: [] }, creado_en: new Date(Date.now() - (i + 2) * 60_000).toISOString() });
    }
    m.filas.set('a-medias', { id: 'a-medias', tipo: 'DIARIO', storage_key: 'backups/estudio-x/a-medias.json', datos: { ...COPIA_SUBIENDO }, creado_en: new Date().toISOString() });
    await podarBackupsAntiguos(m.admin, 'estudio-x', 'DIARIO', () => {});
    assert.equal(m.filas.size, 15);
  }
});

// Carrera con la purga de un estudio: las filas se borran con la subida en marcha. Lo que aterriza antes de la segunda
// pasada de R2 lo quita la purga (purga-r2.test.ts); lo que aterriza después lo quita quien lo sube.
test('la fila desaparece mientras sube (estudio borrado): no queda objeto y la copia falla', async () => {
  const m = mundo();
  const conR2 = globalThis.fetch;
  globalThis.fetch = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const res = await conR2(entrada, init);
    if ((entrada instanceof Request ? entrada.method : init?.method) === 'PUT') m.filas.clear();
    return res;
  }) as typeof fetch;
  await assert.rejects(guardar(m.admin), /dejó de estar registrada/);
  assert.equal(m.objetos.size, 0);
  assert.equal(m.filas.size, 0);
});
