// «Editar clase» desde Tentare Manager (tipo, duración y «solo esta» de una serie), contra la ruta de verdad y una base en
// memoria. Datos inventados. Que la función de la base mueva de verdad lo prueba `supabase/tests/gestion-clase-puntual`.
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

function preparar(reservas: { estado: string }[] = [], rol: 'PROPIETARIO' | 'INSTRUCTOR' = 'PROPIETARIO', rpcError?: { code: string; message: string }): BaseMemoria {
  reiniciar();
  const db = baseEnMemoria({
    studios: [{ id: CENTRO, subscription_status: 'active' }],
    tipos_clase: [
      { id: 't-reformer', studio_id: CENTRO, nombre: 'Reformer', archivado_en: null },
      { id: 't-mat', studio_id: CENTRO, nombre: 'Mat', archivado_en: null },
      { id: 't-viejo', studio_id: CENTRO, nombre: 'Barre', archivado_en: INICIO },
      { id: 't-norte', studio_id: 'st-norte', nombre: 'Yoga', archivado_en: null },
    ],
    sesiones: [{ id: 'ses-1', studio_id: CENTRO, serie_id: 'serie-1', es_excepcion: false, tipo_clase_id: 't-reformer', inicio: INICIO, fin: FIN, cancelada: false }],
    reservas: reservas.map((r, i) => ({ id: `r${i}`, studio_id: CENTRO, sesion_id: 'ses-1', ...r })),
  }, {
    mover_clase_gestion: () => (rpcError
      ? { data: null, error: rpcError }
      : { data: [{ cambio_hora: false, cambio_sala: false, aforo_ajustado: false, nuevo_inicio: INICIO }], error: null }),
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
const tipoDe = (db: BaseMemoria) => db.tablas.sesiones[0].tipo_clase_id;

test('sin nadie apuntado se cambia el tipo; una reserva anulada no cuenta', async () => {
  const db = preparar([{ estado: 'CANCELADA' }]);
  const r = await llamar({ accion: 'tipo', tipoClaseId: 't-mat' });
  assert.equal(r.status, 200);
  assert.equal(r.json.tipo, 'Mat');
  assert.equal(tipoDe(db), 't-mat');
});

test('con alguien apuntado, esperando o por aprobar no se cambia: no se toca ni la clase ni la reserva', async () => {
  for (const estado of ['CONFIRMADA', 'LISTA_ESPERA', 'PENDIENTE_APROBACION', 'ASISTIDA']) {
    const db = preparar([{ estado }]);
    const r = await llamar({ accion: 'tipo', tipoClaseId: 't-mat' });
    assert.equal(r.status, 409, estado);
    assert.match(String(r.json.error), /con qué bono se paga/);
    assert.deepEqual(db.escrituras, [], estado);
  }
});

test('ni un tipo archivado, ni de otro estudio, ni el instructor', async () => {
  for (const tipoClaseId of ['t-viejo', 't-norte', 'no-existe']) {
    const db = preparar();
    assert.equal((await llamar({ accion: 'tipo', tipoClaseId })).status, 404, tipoClaseId);
    assert.deepEqual(db.escrituras, []);
  }
  const db = preparar([], 'INSTRUCTOR');
  assert.equal((await llamar({ accion: 'tipo', tipoClaseId: 't-mat' })).status, 403);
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
  preparar([], 'PROPIETARIO', { code: 'PGRST202', message: 'Could not find the function' });
  const r = await llamar({ accion: 'mover', duracionMin: 45, soloEsta: true });
  assert.equal(r.status, 409);
  assert.match(String(r.json.error), /panel en el ordenador/);
});
