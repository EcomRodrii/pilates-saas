// Dar de alta y editar clientes desde Tentare Manager, contra la ruta de verdad y una base en memoria. Datos inventados.
import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { arrancarArnes, baseEnMemoria, comoEstudio, reiniciar, usarBase, type BaseMemoria } from '../billing/stripe-mock-arnes.ts';

let Peticion: new (url: string, init?: RequestInit) => unknown;
before(async () => {
  await arrancarArnes();
  Peticion = (await import('next/server.js')).NextRequest as unknown as typeof Peticion;
});

const CENTRO = 'st-centro';
const ID = 'soc-mabc123-1-x9y8z';
const REPETIDO = { code: '23505', message: 'duplicate key value violates unique constraint' };

function preparar(estudio: Record<string, unknown> = {}): BaseMemoria {
  reiniciar();
  const ficha = (id: string, studio_id: string, nombre: string, email: string | null) => ({
    id, studio_id, nombre, apellidos: 'Prueba', email, telefono: null, borrado_en: null, auth_user_id: `cuenta-${id}`,
  });
  const db = baseEnMemoria({
    studios: [{ id: CENTRO, subscription_status: 'active', ...estudio }],
    socios: [ficha('c-1', CENTRO, 'Ada', 'ada@example.com'), ficha('c-2', CENTRO, 'Bea', 'bea@example.com'), ficha('n-1', 'st-norte', 'Nora', 'nora@example.com')],
  });
  usarBase(db);
  comoEstudio({ userId: 'u-1', studioId: CENTRO, rol: 'RECEPCION' });
  return db;
}
async function llamar(cuerpo: Record<string, unknown>) {
  const { POST } = await import('../../app/api/gestion/cliente/route.ts') as unknown as { POST: (req: unknown) => Promise<Response> };
  const res = await POST(new Peticion('http://localhost:3001/api/gestion/cliente', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) }));
  return { status: res.status, json: await res.json() as Record<string, unknown> };
}
const alta = (extra: Record<string, unknown> = {}) => ({ accion: 'crear', id: ID, nombre: 'Clara', apellidos: 'Nueva', email: 'clara@example.com', telefono: '600000000', ...extra });
const socio = (db: BaseMemoria, id: string) => db.tablas.socios.find((s) => s.id === id);

test('un alta crea la ficha en la sede de la sesión, sin plan ni cobro, y queda en la actividad', async () => {
  const db = preparar();
  assert.deepEqual(await llamar(alta({ studio_id: 'st-norte', studioId: 'st-norte', nif: 'X', activo: false })), { status: 200, json: { ok: true } });
  const nueva = socio(db, ID)!;
  assert.deepEqual([nueva.studio_id, nueva.nombre, nueva.email, nueva.activo], [CENTRO, 'Clara', 'clara@example.com', true]);
  assert.equal('nif' in nueva, false, 'solo entran los datos de contacto');
  assert.deepEqual(db.escrituras.map((e) => e.tabla), ['socios', 'actividad_reciente']);
});

test('el instructor no da de alta ni edita', async () => {
  const db = preparar();
  comoEstudio({ userId: 'u-2', studioId: CENTRO, rol: 'INSTRUCTOR' });
  for (const c of [{ accion: 'opciones' }, alta(), { ...alta(), accion: 'editar', id: 'c-1' }]) assert.equal((await llamar(c)).status, 403);
  assert.deepEqual(db.escrituras, []);
});

test('repetir un alta que se cortó no crea otra ni da error; un correo ya usado dice de quién es', async () => {
  const db = preparar();
  await llamar(alta());
  db.fallarSiguienteEscritura('socios', 'insert', REPETIDO);
  assert.deepEqual(await llamar(alta()), { status: 200, json: { ok: true } });
  assert.equal(db.tablas.socios.filter((s) => s.nombre === 'Clara').length, 1);
  // Si antes de repetir se ha corregido algo, vale lo corregido.
  db.fallarSiguienteEscritura('socios', 'insert', REPETIDO);
  assert.equal((await llamar(alta({ email: 'clara.nueva@example.com' }))).status, 200);
  assert.deepEqual([socio(db, ID)!.email, socio(db, ID)!.telefono], ['clara.nueva@example.com', '600000000']);

  // La base en memoria no filtra por correo: se deja solo la que lo tiene (la de la otra sede no puede salir).
  db.tablas.socios = db.tablas.socios.filter((s) => s.id === 'c-2' || s.studio_id !== CENTRO);
  db.fallarSiguienteEscritura('socios', 'insert', REPETIDO);
  const r = await llamar(alta({ id: 'soc-otra-ficha-1', email: 'bea@example.com' }));
  assert.equal(r.status, 409);
  assert.match(String(r.json.error), /Bea Prueba/);
});

test('las reglas del estudio: apellidos salvo alta mínima, correo que lo parezca y mayoría de edad declarada', async () => {
  let db = preparar();
  assert.equal((await llamar(alta({ apellidos: '' }))).status, 400);
  assert.equal((await llamar(alta({ email: 'clara' }))).status, 400);
  assert.deepEqual(db.escrituras, []);
  db = preparar({ politica_alta_minima: true });
  assert.equal((await llamar(alta({ apellidos: '', email: '' }))).status, 200);
  assert.equal(socio(db, ID)!.email, null, 'sin correo es NULL');

  db = preparar({ politica_bloquear_menores: true });
  assert.deepEqual((await llamar({ accion: 'opciones' })).json, { pideApellidos: true, pideMayoriaDeEdad: true });
  assert.equal((await llamar(alta())).status, 400);
  assert.deepEqual(db.escrituras, []);
  assert.equal((await llamar(alta({ mayorDeEdad: true }))).status, 200);
  assert.doesNotMatch(JSON.stringify(socio(db, ID)), /edad/i, 'la declaración no se guarda');
});

test('editar: solo lo que cambia, solo en su sede, y con otro correo se suelta la cuenta de antes', async () => {
  const db = preparar();
  const editar = (id: string, extra: Record<string, unknown>) => llamar({ accion: 'editar', id, nombre: 'Ada', apellidos: 'Prueba', email: 'ada@example.com', ...extra });
  assert.equal((await editar('c-1', {})).status, 200);
  assert.deepEqual(db.escrituras, [], 'sin cambios no se escribe');
  assert.equal((await editar('c-1', { telefono: '611' })).status, 200);
  assert.deepEqual([socio(db, 'c-1')!.telefono, socio(db, 'c-1')!.auth_user_id], ['611', 'cuenta-c-1']);
  assert.equal((await editar('c-1', { telefono: '611', email: 'ada2@example.com' })).status, 200);
  assert.deepEqual([socio(db, 'c-1')!.email, socio(db, 'c-1')!.auth_user_id], ['ada2@example.com', null]);

  assert.equal((await editar('n-1', { nombre: 'Robada' })).status, 404, 'la de otra sede no existe para esta');
  assert.equal(socio(db, 'n-1')!.nombre, 'Nora');
});

test('editar solo el teléfono no toca un correo que ha cambiado entretanto, ni suelta su cuenta', async () => {
  const db = preparar();
  Object.assign(socio(db, 'c-1')!, { email: 'ada.nueva@example.com', auth_user_id: 'cuenta-nueva' });
  assert.equal((await llamar({ accion: 'editar', id: 'c-1', telefono: '611' })).status, 200);
  const { nombre, email, telefono, auth_user_id } = socio(db, 'c-1')!;
  assert.deepEqual({ nombre, email, telefono, auth_user_id }, { nombre: 'Ada', email: 'ada.nueva@example.com', telefono: '611', auth_user_id: 'cuenta-nueva' });
  assert.match(String(db.tablas.actividad_reciente.at(-1)!.texto), /editó los datos de Ada Prueba$/);
  // Vaciarlo a propósito sí se guarda; dejarla sin nombre, no.
  assert.equal((await llamar({ accion: 'editar', id: 'c-1', telefono: '' })).status, 200);
  assert.equal(socio(db, 'c-1')!.telefono, null);
  assert.equal((await llamar({ accion: 'editar', id: 'c-1', nombre: '' })).status, 400);
});

test('repetir un alta con el id de una ficha de otra sede, o de una borrada, no escribe nada', async () => {
  const db = preparar();
  for (const [studio_id, borrado_en, status] of [['st-norte', null, 409], [CENTRO, '2026-01-01T00:00:00Z', 404]] as const) {
    db.tablas.socios = [{ id: ID, studio_id, nombre: 'Nora', apellidos: 'Prueba', email: 'nora@example.com', telefono: null, borrado_en, auth_user_id: 'cuenta-n' }];
    db.fallarSiguienteEscritura('socios', 'insert', REPETIDO);
    assert.equal((await llamar(alta())).status, status);
    assert.deepEqual([socio(db, ID)!.nombre, socio(db, ID)!.auth_user_id], ['Nora', 'cuenta-n']);
  }
});

test('el género se guarda al editar, solo si es uno de los dos o «sin indicar», y no en la ficha de otra sede', async () => {
  const db = preparar();
  assert.equal((await llamar({ accion: 'editar', id: 'c-1', genero: 'HOMBRE' })).status, 200);
  assert.equal(socio(db, 'c-1')!.genero, 'HOMBRE');
  assert.equal((await llamar({ accion: 'editar', id: 'c-1', genero: '' })).status, 200);
  assert.equal(socio(db, 'c-1')!.genero, null);
  assert.equal((await llamar({ accion: 'editar', id: 'c-1', genero: 'OTRO' })).status, 400);
  assert.equal((await llamar({ accion: 'editar', id: 'n-1', genero: 'HOMBRE' })).status, 404);
  assert.equal(socio(db, 'n-1')!.genero, undefined);
});
