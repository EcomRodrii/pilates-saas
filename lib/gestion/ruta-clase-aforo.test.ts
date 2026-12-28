// Cambiar las plazas de UNA clase desde Tentare Manager, contra la ruta de verdad y una base en memoria. Datos inventados.
import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { arrancarArnes, baseEnMemoria, comoEstudio, reiniciar, usarBase, type BaseMemoria } from '../billing/stripe-mock-arnes.ts';
import { textoConfirmarAforo, textoTrasAforo } from './clase-reglas.ts';

let Peticion: new (url: string, init?: RequestInit) => unknown;
before(async () => {
  await arrancarArnes();
  Peticion = (await import('next/server.js')).NextRequest as unknown as typeof Peticion;
});

const CENTRO = 'st-centro';
const MANANA = new Date(Date.now() + 86_400_000).toISOString();
const AYER = new Date(Date.now() - 86_400_000).toISOString();

function preparar(rol: 'PROPIETARIO' | 'MANAGER' | 'RECEPCION' | 'INSTRUCTOR' = 'PROPIETARIO'): BaseMemoria {
  reiniciar();
  const clase = (id: string, studio_id: string, extra: Record<string, unknown> = {}) => ({
    id, studio_id, serie_id: 'serie-1', es_excepcion: false, sala_id: 'sala-1', inicio: MANANA, aforo_maximo: 8, cancelada: false, ...extra,
  });
  const reserva = (id: string, estado: string) => ({ id, studio_id: CENTRO, sesion_id: 'ses-1', estado });
  const db = baseEnMemoria({
    studios: [{ id: CENTRO, subscription_status: 'active' }],
    salas: [{ id: 'sala-1', studio_id: CENTRO, capacidad: 10 }],
    sesiones: [
      clase('ses-1', CENTRO), clase('ses-2', CENTRO), clase('ses-pasada', CENTRO, { inicio: AYER }),
      clase('ses-cancelada', CENTRO, { cancelada: true }), clase('ses-norte', 'st-norte'),
    ],
    reservas: [
      reserva('r1', 'CONFIRMADA'), reserva('r2', 'CONFIRMADA'), reserva('r3', 'ASISTIDA'),
      reserva('r4', 'LISTA_ESPERA'), reserva('r5', 'CANCELADA'),
    ],
  });
  usarBase(db);
  comoEstudio({ userId: 'u-1', studioId: CENTRO, rol });
  return db;
}
async function cambiar(cuerpo: Record<string, unknown>) {
  const { POST } = await import('../../app/api/gestion/clase/route.ts') as unknown as { POST: (req: unknown) => Promise<Response> };
  const res = await POST(new Peticion('http://localhost:3001/api/gestion/clase', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ accion: 'aforo', ...cuerpo }),
  }));
  return { status: res.status, json: await res.json() as Record<string, unknown> };
}
const aforos = (db: BaseMemoria) => Object.fromEntries(db.tablas.sesiones.map((s) => [s.id as string, s.aforo_maximo]));
const DE_FABRICA = { 'ses-1': 8, 'ses-2': 8, 'ses-pasada': 8, 'ses-cancelada': 8, 'ses-norte': 8 };

test('propietaria, gerencia y recepción cambian UNA clase de una serie, sin tocar las demás ni las reservas', async () => {
  for (const rol of ['PROPIETARIO', 'MANAGER', 'RECEPCION'] as const) {
    const db = preparar(rol);
    const r = await cambiar({ sesionId: 'ses-1', aforo: 9 });
    assert.equal(r.status, 200, rol);
    assert.deepEqual([r.json.aforo, r.json.anterior, r.json.ocupadas, r.json.enEspera], [9, 8, 3, 1]);
    assert.deepEqual(aforos(db), { ...DE_FABRICA, 'ses-1': 9 });
    assert.deepEqual(db.escrituras.map((e) => e.tabla), ['sesiones']);
    assert.equal(db.tablas.reservas.find((x) => x.id === 'r4')!.estado, 'LISTA_ESPERA');
  }
});

test('el instructor no puede, ni se toca la clase de otro estudio (aunque el body diga otra sede)', async () => {
  let db = preparar('INSTRUCTOR');
  assert.equal((await cambiar({ sesionId: 'ses-1', aforo: 9 })).status, 403);
  assert.deepEqual(db.escrituras, []);
  db = preparar();
  assert.equal((await cambiar({ sesionId: 'ses-norte', aforo: 9, studioId: 'st-norte', studio_id: 'st-norte' })).status, 404);
  assert.deepEqual(aforos(db), DE_FABRICA);
});

test('solo un entero entre 1 y 500; ni pasadas ni canceladas', async () => {
  const db = preparar();
  for (const aforo of [0, -3, 2.5, '9', null, undefined, 501]) assert.equal((await cambiar({ sesionId: 'ses-1', aforo })).status, 400, String(aforo));
  assert.equal((await cambiar({ sesionId: 'ses-pasada', aforo: 9 })).status, 409);
  assert.equal((await cambiar({ sesionId: 'ses-cancelada', aforo: 9 })).status, 409);
  assert.deepEqual(db.escrituras, []);
});

test('bajar de lo reservado o superar la sala pide confirmar; confirmado, guarda sin echar a nadie', async () => {
  const db = preparar();
  const baja = await cambiar({ sesionId: 'ses-1', aforo: 2 });
  assert.equal(baja.status, 409);
  assert.deepEqual(baja.json.requiereConfirmacion, { ocupadas: 3, aforo: 2, capacidadSala: 10 });
  assert.equal((await cambiar({ sesionId: 'ses-1', aforo: 11 })).status, 409);
  assert.deepEqual(db.escrituras, []);
  assert.equal((await cambiar({ sesionId: 'ses-1', aforo: 2, aceptadas: 3 })).status, 200);
  assert.equal(aforos(db)['ses-1'], 2);
  assert.deepEqual(db.tablas.reservas.map((x) => x.estado), ['CONFIRMADA', 'CONFIRMADA', 'ASISTIDA', 'LISTA_ESPERA', 'CANCELADA']);
});

test('guardar lo mismo no escribe', async () => {
  const db = preparar();
  assert.equal((await cambiar({ sesionId: 'ses-1', aforo: 8 })).json.sinCambios, true);
  assert.deepEqual(db.escrituras, []);
});

test('los textos no prometen que la lista de espera entre sola', () => {
  assert.match(textoConfirmarAforo({ ocupadas: 3, aforo: 2, capacidadSala: 10 }), /1 quedará por encima del aforo\. No se cancela/);
  assert.match(textoConfirmarAforo({ ocupadas: 3, aforo: 12, capacidadSala: 10 }), /La sala tiene 10 plazas/);
  assert.match(textoTrasAforo({ aforo: 9, anterior: 8, ocupadas: 8, enEspera: 1, sinCambios: false }), /Nadie pasa solo/);
  assert.doesNotMatch(textoTrasAforo({ aforo: 7, anterior: 8, ocupadas: 6, enEspera: 1, sinCambios: false }), /lista de espera/);
});

/** Una reserva que se confirma justo cuando se escribe el aforo nuevo (la que tenía la fila bloqueada). */
function reservaAlEscribir(db: BaseMemoria, nuevo: number) {
  const fila = db.tablas.sesiones.find((s) => s.id === 'ses-1')!;
  let valor = fila.aforo_maximo;
  let hecha = false;
  Object.defineProperty(fila, 'aforo_maximo', {
    enumerable: true, configurable: true, get: () => valor,
    set: (v) => {
      valor = v;
      if (v === nuevo && !hecha) { hecha = true; db.tablas.reservas.push({ id: 'r9', studio_id: CENTRO, sesion_id: 'ses-1', estado: 'CONFIRMADA' }); }
    },
  });
}

test('si entra una reserva mientras se baja el aforo, se deja como estaba y se pide confirmar', async () => {
  const db = preparar();
  reservaAlEscribir(db, 3);
  const r = await cambiar({ sesionId: 'ses-1', aforo: 3 });
  assert.equal(r.status, 409);
  assert.deepEqual(r.json.requiereConfirmacion, { ocupadas: 4, aforo: 3, capacidadSala: 10 });
  const fila = db.tablas.sesiones.find((s) => s.id === 'ses-1')!;
  assert.deepEqual([fila.aforo_maximo, fila.es_excepcion], [8, false]);
  assert.equal(db.tablas.reservas.find((x) => x.id === 'r9')!.estado, 'CONFIRMADA', 'no se echa a nadie');
  assert.equal((await cambiar({ sesionId: 'ses-1', aforo: 3, aceptadas: 4 })).status, 200);
  assert.equal(fila.aforo_maximo, 3);
});

test('confirmar con 3 reservas a la vista no vale si ya son 4', async () => {
  const db = preparar();
  db.tablas.reservas.push({ id: 'r9', studio_id: CENTRO, sesion_id: 'ses-1', estado: 'CONFIRMADA' });
  assert.equal((await cambiar({ sesionId: 'ses-1', aforo: 2, aceptadas: 3 })).status, 409);
  assert.deepEqual(db.escrituras, []);
});
