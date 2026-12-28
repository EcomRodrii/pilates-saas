// «Editar clase» desde Tentare Manager (tipo, duración y «solo esta» de una serie), contra la ruta de verdad y una base en
// memoria. Datos inventados. Que las funciones de la base escriban y bloqueen de verdad lo prueba `supabase/tests/gestion-clase-puntual`.
import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { arrancarArnes, baseEnMemoria, comoEstudio, reiniciar, usarBase, type BaseMemoria } from '../billing/stripe-mock-arnes.ts';

let Peticion: new (url: string, init?: RequestInit) => unknown;
before(async () => {
  await arrancarArnes();
  Peticion = (await import('next/server.js')).NextRequest as unknown as typeof Peticion;
});

const CENTRO = 'st-centro';
const INICIO = new Date(Math.floor((Date.now() + 3 * 86_400_000) / 86_400_000) * 86_400_000 + 10 * 3_600_000).toISOString();
const FIN = new Date(Date.parse(INICIO) + 55 * 60_000).toISOString();

function preparar(rol: 'PROPIETARIO' | 'INSTRUCTOR' = 'PROPIETARIO', rpcError?: { code: string; message: string }): BaseMemoria {
  reiniciar();
  const rpc = (data: unknown) => () => (rpcError ? { data: null, error: rpcError } : { data, error: null });
  const db = baseEnMemoria({
    studios: [{ id: CENTRO, subscription_status: 'active' }],
    sesiones: [{ id: 'ses-1', studio_id: CENTRO, serie_id: 'serie-1', inicio: INICIO, fin: FIN, cancelada: false }],
  }, {
    cambiar_tipo_clase_gestion: rpc(true),
    mover_clase_gestion: rpc([{ cambio_hora: false, cambio_sala: false, aforo_ajustado: false, nuevo_inicio: INICIO }]),
  });
  usarBase(db);
  comoEstudio({ userId: 'u-1', studioId: CENTRO, rol });
  return db;
}
async function llamar(cuerpo: Record<string, unknown>) {
  const { POST } = await import('../../app/api/gestion/clase/route.ts') as unknown as { POST: (req: unknown) => Promise<Response> };
  const res = await POST(new Peticion('http://localhost:3001/api/gestion/clase', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sesionId: 'ses-1', ...cuerpo }),
  }));
  return { status: res.status, json: await res.json() as Record<string, unknown> };
}
test('el tipo lo decide la función de la base: se le pasa la sede de la sesión y sus códigos se traducen', async () => {
  let db = preparar();
  assert.equal((await llamar({ accion: 'tipo', tipoClaseId: 't-mat', studioId: 'st-norte' })).status, 200);
  assert.deepEqual(db.rpcsLlamadas, [{ nombre: 'cambiar_tipo_clase_gestion', args: { p_studio_id: CENTRO, p_sesion_id: 'ses-1', p_tipo_clase_id: 't-mat' } }]);
  for (const [codigo, status, texto] of [['CON_RESERVAS', 409, /con qué bono se paga/], ['TIPO_NO_ENCONTRADO', 404, /ya no está disponible/]] as const) {
    preparar('PROPIETARIO', { code: 'P0001', message: codigo });
    const r = await llamar({ accion: 'tipo', tipoClaseId: 't-mat' });
    assert.equal(r.status, status, codigo);
    assert.match(String(r.json.error), texto);
  }
  db = preparar('INSTRUCTOR');
  assert.equal((await llamar({ accion: 'tipo', tipoClaseId: 't-mat' })).status, 403);
  assert.deepEqual(db.rpcsLlamadas, []);
});

test('sin la función en la base el tipo NO se cambia de ninguna otra forma', async () => {
  const db = preparar('PROPIETARIO', { code: 'PGRST202', message: 'Could not find the function' });
  const r = await llamar({ accion: 'tipo', tipoClaseId: 't-mat' });
  assert.equal(r.status, 409);
  assert.match(String(r.json.error), /todavía no está disponible/);
  assert.deepEqual(db.escrituras, []);
});

test('la duración conserva el inicio; «solo esta» se le dice a la base solo en las de serie', async () => {
  let db = preparar();
  assert.equal((await llamar({ accion: 'mover', duracionMin: 45, soloEsta: true })).status, 200);
  assert.deepEqual(db.rpcsLlamadas[0].args, {
    p_studio_id: CENTRO, p_sesion_id: 'ses-1', p_inicio: INICIO, p_fin: new Date(Date.parse(INICIO) + 45 * 60_000).toISOString(),
    p_sala_id: null, p_solo_esta: true,
  });
  db = preparar();
  await llamar({ accion: 'mover', salaId: 'sala-2' });
  assert.equal('p_solo_esta' in db.rpcsLlamadas[0].args, false);
});

test('una duración imposible no llega a la base', async () => {
  for (const duracionMin of [0, 4, 45.5, 481]) {
    const db = preparar();
    assert.equal((await llamar({ accion: 'mover', duracionMin })).status, 400, String(duracionMin));
    assert.deepEqual(db.rpcsLlamadas, []);
  }
});

test('sin la función nueva en la base, una clase de serie dice que se haga en el panel', async () => {
  preparar('PROPIETARIO', { code: 'PGRST202', message: 'Could not find the function' });
  const r = await llamar({ accion: 'mover', duracionMin: 45, soloEsta: true });
  assert.equal(r.status, 409);
  assert.match(String(r.json.error), /panel en el ordenador/);
});
