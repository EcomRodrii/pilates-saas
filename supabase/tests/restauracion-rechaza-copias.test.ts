// Defensa en profundidad de `restaurar_backup` v4 (migración 20261222120000) con DATOS FICTICIOS, contra el
// Postgres local del job `calidad-rls` (nunca contra producción ni contra una copia real).
//
// Qué se comprueba: el RPC rechaza ENTERA una copia sin `_meta.studio_id`, de otro estudio o inconsistente, y
// el estudio destino queda exactamente como estaba, también las tablas en modo `reemplazar` (que la v3 borraba
// y no reponía). El orden «validar antes de bloquear/borrar/insertar» se protege además en
// `lib/backups/restauracion.test.ts` leyendo el SQL (un test de BD no distingue «no escribió» de «escribió y
// revirtió»).
//
// NO reactiva la restauración (`RESTAURACION_DISPONIBLE` sigue en false), no prueba una copia real de R2 y no
// prueba que la migración esté aplicada en producción (no lo está hasta que Marcos lo ordene).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, type StudioFixture } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();

type Fila = Record<string, unknown>;
const sufijo = () => `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const idNuevo = (prefijo: string) => `${prefijo}-${sufijo()}`;

async function leer(tabla: string, studioId: string): Promise<Fila[]> {
  const { data, error } = await admin.from(tabla).select('*').eq('studio_id', studioId).order('id', { ascending: true });
  assert.ok(!error, `no se pudo leer ${tabla}: ${error?.message}`);
  return (data ?? []) as Fila[];
}

async function sembrar(tabla: string, fila: Fila) {
  const { error } = await admin.from(tabla).insert(fila);
  assert.ok(!error, `no se pudo sembrar ${tabla}: ${error?.message}`);
}

/** Llamada cruda al RPC: la copia se pasa tal cual, sin añadir `_meta`. */
async function llamar(studioId: string, copia: unknown) {
  const { data, error } = await admin.rpc('restaurar_backup', { p_studio_id: studioId, p_snapshot: copia });
  return { data, error };
}

function rechazada(r: { error: { message: string; code?: string } | null }, codigo: string, contexto: string) {
  assert.ok(r.error, `${contexto}: debía rechazarse y no dio error`);
  assert.equal(r.error?.message, codigo, `${contexto}: código esperado ${codigo}, llegó ${r.error?.message}`);
}

interface Estudio { fx: StudioFixture; socia: string }

/** Un estudio con una socia, dos notas y un gráfico: las dos últimas tablas van en modo `reemplazar`. */
async function montar(): Promise<Estudio> {
  const fx = await crearStudioConPropietaria(admin);
  const socia = await crearSocia(admin, fx.studioId);
  await sembrar('notas_internas', { id: idNuevo('nota'), studio_id: fx.studioId, texto: 'Nota uno' });
  await sembrar('notas_internas', { id: idNuevo('nota'), studio_id: fx.studioId, texto: 'Nota dos' });
  await sembrar('dashboard_charts', { id: idNuevo('graf'), studio_id: fx.studioId, nombre: 'Gráfico ficticio', metrica: 'ingresos' });
  return { fx, socia };
}

async function estado(studioId: string) {
  return {
    socios: await leer('socios', studioId),
    notas: await leer('notas_internas', studioId),
    graficos: await leer('dashboard_charts', studioId),
  };
}

/** Una copia coherente del estudio, con `socios` alterado para que una escritura previa al rechazo se note. */
async function copiaDe(studioId: string): Promise<Record<string, Fila[]>> {
  const e = await estado(studioId);
  return { socios: e.socios.map(f => ({ ...f, nombre: 'CAMBIADA' })), notas_internas: e.notas, dashboard_charts: e.graficos };
}

test('v4: una copia sin _meta se rechaza y el estudio queda intacto', async () => {
  const a = await montar();
  try {
    const antes = await estado(a.fx.studioId);
    const r = await llamar(a.fx.studioId, await copiaDe(a.fx.studioId));
    rechazada(r, 'COPIA_SIN_METADATOS', 'sin _meta');
    assert.deepEqual(await estado(a.fx.studioId), antes);
  } finally { await limpiarFixtures(admin, [a.fx]); }
});

test('v4: un _meta mal formado se rechaza como «sin metadatos», cada variante sin tocar nada', async () => {
  const a = await montar();
  try {
    const antes = await estado(a.fx.studioId);
    const base = await copiaDe(a.fx.studioId);
    const variantes: unknown[] = ['texto', 7, true, null, [], {}, { studio_id: 123 }, { studio_id: null }, { studio_id: '' }, { studio_id: '   ' }, { studio_id: [a.fx.studioId] }];
    for (const meta of variantes) {
      const r = await llamar(a.fx.studioId, { ...base, _meta: meta });
      rechazada(r, 'COPIA_SIN_METADATOS', `_meta=${JSON.stringify(meta)}`);
    }
    assert.deepEqual(await estado(a.fx.studioId), antes);
  } finally { await limpiarFixtures(admin, [a.fx]); }
});

test('v4: una copia de OTRO estudio no escribe ni BORRA nada del destino (tampoco las tablas en reemplazar)', async () => {
  const a = await montar();
  const b = await montar();
  try {
    const antesA = await estado(a.fx.studioId);
    const antesB = await estado(b.fx.studioId);
    assert.equal(antesA.notas.length, 2);
    assert.equal(antesA.graficos.length, 1);

    // Copia legítima de B, con su `_meta` de B, aplicada por error sobre A.
    const copiaB = { ...(await copiaDe(b.fx.studioId)), _meta: { studio_id: b.fx.studioId } };
    const r = await llamar(a.fx.studioId, copiaB);
    rechazada(r, 'COPIA_DE_OTRO_ESTUDIO', 'copia de B sobre A');
    assert.ok(!JSON.stringify(r.error).includes(b.fx.studioId) && !JSON.stringify(r.error).includes(a.fx.studioId), 'el error no nombra estudios');

    assert.deepEqual(await estado(a.fx.studioId), antesA, 'A queda idéntico: ni notas ni gráficos borrados');
    assert.deepEqual(await estado(b.fx.studioId), antesB, 'B queda idéntico');

    // Control (no pasa por vacío): una copia legítima de A que trae esas tablas vacías SÍ las vacía.
    const control = await llamar(a.fx.studioId, { _meta: { studio_id: a.fx.studioId }, notas_internas: [], dashboard_charts: [] });
    assert.ok(!control.error, control.error?.message);
    const despues = await estado(a.fx.studioId);
    assert.equal(despues.notas.length, 0);
    assert.equal(despues.graficos.length, 0);
  } finally { await limpiarFixtures(admin, [a.fx, b.fx]); }
});

test('v4: un _meta de OTRO estudio con las tablas vacías (sin filas ajenas que lo delaten) se rechaza y no vacía nada', async () => {
  const a = await montar();
  const b = await montar();
  try {
    const antesA = await estado(a.fx.studioId);
    // Única defensa posible aquí: la comparación de `_meta`. Sin ella, estas tablas vacías borrarían las de A.
    for (const meta of [{ studio_id: b.fx.studioId }, { studio_id: `${a.fx.studioId} ` }, { studio_id: a.fx.studioId.toUpperCase() }]) {
      const r = await llamar(a.fx.studioId, { _meta: meta, notas_internas: [], dashboard_charts: [] });
      rechazada(r, 'COPIA_DE_OTRO_ESTUDIO', `_meta=${JSON.stringify(meta)}`);
    }
    assert.deepEqual(await estado(a.fx.studioId), antesA, 'A queda intacto');
  } finally { await limpiarFixtures(admin, [a.fx, b.fx]); }
});

test('v4: una copia que no es un objeto (lista, texto, número, null) se rechaza', async () => {
  const a = await montar();
  try {
    const antes = await estado(a.fx.studioId);
    for (const mala of [[], [{ id: 1 }], 'abc', 5, null]) {
      const r = await llamar(a.fx.studioId, mala);
      assert.ok(r.error, `${JSON.stringify(mala)}: debía rechazarse`);
    }
    assert.deepEqual(await estado(a.fx.studioId), antes);
  } finally { await limpiarFixtures(admin, [a.fx]); }
});

test('v4: con el _meta del destino pero una sola fila ajena en una tabla se rechaza entera y no escribe nada', async () => {
  const a = await montar();
  const b = await montar();
  try {
    const antesA = await estado(a.fx.studioId);
    const antesB = await estado(b.fx.studioId);
    const copia = await copiaDe(a.fx.studioId);
    const notaDeB = antesB.notas[0];
    const r = await llamar(a.fx.studioId, {
      ...copia,
      // `socios` (la primera tabla que se escribiría) está bien; la fila ajena va en una tabla posterior.
      notas_internas: [...copia.notas_internas, notaDeB],
      dashboard_charts: [],
      _meta: { studio_id: a.fx.studioId },
    });
    rechazada(r, 'COPIA_DE_OTRO_ESTUDIO', 'fila ajena mezclada');
    assert.deepEqual(await estado(a.fx.studioId), antesA, 'ni el upsert de socios, ni el vaciado de gráficos, ni el de notas');
    assert.deepEqual(await estado(b.fx.studioId), antesB);
  } finally { await limpiarFixtures(admin, [a.fx, b.fx]); }
});

test('v4: una copia de B con el _meta FALSIFICADO como A se rechaza por sus filas', async () => {
  const a = await montar();
  const b = await montar();
  try {
    const antesA = await estado(a.fx.studioId);
    const antesB = await estado(b.fx.studioId);
    const r = await llamar(a.fx.studioId, { ...(await copiaDe(b.fx.studioId)), _meta: { studio_id: a.fx.studioId } });
    rechazada(r, 'COPIA_DE_OTRO_ESTUDIO', '_meta falsificado');
    assert.deepEqual(await estado(a.fx.studioId), antesA);
    assert.deepEqual(await estado(b.fx.studioId), antesB);
  } finally { await limpiarFixtures(admin, [a.fx, b.fx]); }
});

test('v4: una copia inconsistente (tabla que no es lista, fila rota o sin estudio) se rechaza sin tocar nada', async () => {
  const a = await montar();
  try {
    const antes = await estado(a.fx.studioId);
    const base = await copiaDe(a.fx.studioId);
    const casos: [string, Record<string, unknown>][] = [
      ['tabla null (la v3 la trataba como «vacía» y borraba)', { dashboard_charts: null }],
      ['tabla objeto', { notas_internas: {} }],
      ['tabla texto', { notas_internas: 'x' }],
      ['tabla número', { dashboard_charts: 5 }],
      ['fila null', { notas_internas: [null] }],
      ['fila número', { notas_internas: [1] }],
      ['fila lista', { notas_internas: [[]] }],
      ['fila sin studio_id', { notas_internas: [{ id: idNuevo('x'), texto: 'sin estudio' }] }],
      ['studio_id null', { notas_internas: [{ id: idNuevo('x'), studio_id: null, texto: 'x' }] }],
      ['studio_id numérico', { notas_internas: [{ id: idNuevo('x'), studio_id: 5, texto: 'x' }] }],
    ];
    for (const [nombre, tabla] of casos) {
      const r = await llamar(a.fx.studioId, { ...base, ...tabla, _meta: { studio_id: a.fx.studioId } });
      rechazada(r, 'COPIA_INCONSISTENTE', nombre);
    }
    assert.deepEqual(await estado(a.fx.studioId), antes, 'ninguna copia inconsistente escribió ni borró nada');
  } finally { await limpiarFixtures(admin, [a.fx]); }
});

test('v4: una copia válida solo con _meta (sin tablas) no borra nada', async () => {
  const a = await montar();
  try {
    const antes = await estado(a.fx.studioId);
    const r = await llamar(a.fx.studioId, { _meta: { studio_id: a.fx.studioId } });
    assert.ok(!r.error, r.error?.message);
    const modos = (r.data as { modos: Record<string, string> }).modos;
    assert.ok(Object.values(modos).every(m => m === 'ausente'), 'ninguna tabla se toca');
    assert.deepEqual(await estado(a.fx.studioId), antes);
  } finally { await limpiarFixtures(admin, [a.fx]); }
});
