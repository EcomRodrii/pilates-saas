// Tentare Manager, Fase 3a-1: crear una clase PUNTUAL y mover su hora o sala, desde la entrada real
// (`/api/gestion/clase`) contra el Supabase LOCAL del job `calidad-rls`. Datos ficticios.
//
// Qué se demuestra:
//   · Recepción y propietaria crean una clase suelta (sin serie, sin precio) en SU sede; la instructora no entra (403).
//   · Un tipo, una sala o una instructora de OTRA sede responde 404 y no crea nada.
//   · Una hora pasada responde 400; un choque de sala o de instructora lo decide la base de datos (409) y no crea nada.
//   · Mover cambia hora y/o sala conservando la duración; una clase de otra sede (404), de una serie, cancelada o ya
//     empezada (409) no se toca; una sala más pequeña que las reservas vivas se rechaza (409) sin tocar nada.
//   · Repetir el mismo movimiento (reintento tras perder la respuesta) responde «sin cambios» y no avisa otra vez.
//   · Traslado a una sala menor mientras entran reservas: si ya no caben se deshace (la clase queda como estaba).
//   · Dos movimientos a la vez: nunca se pierde la clase ni queda a medias.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import {
  clienteAdminLocal, crearInstructora, crearSocia, crearStudioConPropietaria, limpiarFixtures,
  type InstructoraFixture, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';

process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.SUPABASE_LOCAL_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.SUPABASE_LOCAL_ANON_KEY;
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;

const admin = clienteAdminLocal();
let clase: typeof import('../../app/api/gestion/clase/route.ts');
let servidor: typeof import('../../lib/gestion/clase-servidor.ts');
let A: StudioFixture;
let B: StudioFixture;
let recepcionA: InstructoraFixture;
let instructoraA: InstructoraFixture;
let profeA: string;
let profeB: string;
let tkRec = '';
let tkProp = '';
let tkInstr = '';
const tipoA = `tipo-${randomUUID().slice(0, 8)}`;
const tipoB = `tipo-${randomUUID().slice(0, 8)}`;
const salaA1 = `sala-${randomUUID().slice(0, 8)}`;
const salaA2 = `sala-${randomUUID().slice(0, 8)}`;
const salaChica = `sala-${randomUUID().slice(0, 8)}`;
const salaMedia = `sala-${randomUUID().slice(0, 8)}`;
const salaB = `sala-${randomUUID().slice(0, 8)}`;

const req = (token: string, json: unknown) => new NextRequest('http://localhost/api/gestion/clase', {
  method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(json),
});
const llamar = (token: string, json: unknown) => clase.POST(req(token, json));

/** YYYY-MM-DD dentro de `dias` días (UTC; las horas elegidas van lejos de la medianoche). */
const dentroDe = (dias: number) => new Date(Date.now() + dias * 86_400_000).toISOString().slice(0, 10);
// Cada test usa su propio día para que ninguna clase choque con las de los demás.
let diaLibre = 20;
const diaNuevo = () => dentroDe(diaLibre++);

async function sesion(id: string) {
  const { data } = await admin.from('sesiones').select('id, studio_id, inicio, fin, sala_id, instructor_id, serie_id, precio_puntual, cancelada').eq('id', id).maybeSingle();
  return data as { id: string; studio_id: string; inicio: string; fin: string; sala_id: string; instructor_id: string; serie_id: string | null; precio_puntual: number | null; cancelada: boolean } | null;
}
async function cuantas(studioId: string) {
  const { count } = await admin.from('sesiones').select('id', { count: 'exact', head: true }).eq('studio_id', studioId);
  return count ?? 0;
}
async function sesionPropia(studioId: string, over: Record<string, unknown> = {}) {
  const id = `ses-gc-${randomUUID()}`;
  const dia = diaNuevo();
  const { error } = await admin.from('sesiones').insert({
    id, studio_id: studioId, tipo_clase_id: studioId === A.studioId ? tipoA : tipoB, sala_id: studioId === A.studioId ? salaA1 : salaB,
    instructor_id: studioId === A.studioId ? profeA : profeB,
    inicio: `${dia}T09:00:00Z`, fin: `${dia}T10:00:00Z`, aforo_maximo: 8, cancelada: false, ...over,
  });
  assert.equal(error, null, error?.message);
  return id;
}

before(async () => {
  clase = await import('../../app/api/gestion/clase/route.ts');
  servidor = await import('../../lib/gestion/clase-servidor.ts');
  A = await crearStudioConPropietaria(admin);
  B = await crearStudioConPropietaria(admin);
  recepcionA = await crearInstructora(admin, A.studioId, 'RECEPCION');
  instructoraA = await crearInstructora(admin, A.studioId);
  profeA = instructoraA.instructorId;
  profeB = (await crearInstructora(admin, B.studioId)).instructorId;
  for (const [id, studio, nombre] of [[tipoA, A.studioId, 'Reformer A'], [tipoB, B.studioId, 'Reformer B']] as const) {
    const { error } = await admin.from('tipos_clase').insert({ id, studio_id: studio, nombre, duracion_minutos: 60, aforo_por_defecto: 8 });
    assert.equal(error, null, error?.message);
  }
  for (const [id, studio, capacidad] of [[salaA1, A.studioId, 10], [salaA2, A.studioId, 10], [salaChica, A.studioId, 1], [salaMedia, A.studioId, 4], [salaB, B.studioId, 10]] as const) {
    const { error } = await admin.from('salas').insert({ id, studio_id: studio, nombre: `Sala ${id}`, capacidad });
    assert.equal(error, null, error?.message);
  }
  tkRec = (await recepcionA.comoInstructora.auth.getSession()).data.session!.access_token;
  tkInstr = (await instructoraA.comoInstructora.auth.getSession()).data.session!.access_token;
  tkProp = (await A.comoPropietaria.auth.getSession()).data.session!.access_token;
});

after(async () => {
  await limpiarFixtures(admin, [A, B].filter(Boolean));
  for (const i of [recepcionA, instructoraA]) if (i) await admin.auth.admin.deleteUser(i.authUserId).catch(() => {});
});

test('recepción crea una clase puntual en su sede: suelta, sin precio, con la duración del tipo', async () => {
  const fecha = diaNuevo();
  const r = await llamar(tkRec, { accion: 'crear', tipoClaseId: tipoA, salaId: salaA1, instructorId: profeA, fecha, hora: '11:00' });
  assert.equal(r.status, 200);
  const { sesionId } = await r.json() as { sesionId: string };
  const s = await sesion(sesionId);
  assert.ok(s);
  assert.deepEqual({ studio: s.studio_id, serie: s.serie_id, precio: s.precio_puntual, sala: s.sala_id, profe: s.instructor_id, cancelada: s.cancelada },
    { studio: A.studioId, serie: null, precio: null, sala: salaA1, profe: profeA, cancelada: false });
  assert.equal(Date.parse(s.fin) - Date.parse(s.inicio), 60 * 60_000, 'dura lo que dura el tipo');
});

test('la propietaria también; la instructora no entra por aquí', async () => {
  const antes = await cuantas(A.studioId);
  const ok = await llamar(tkProp, { accion: 'crear', tipoClaseId: tipoA, salaId: salaA2, instructorId: profeA, fecha: diaNuevo(), hora: '12:00' });
  assert.equal(ok.status, 200);
  const no = await llamar(tkInstr, { accion: 'crear', tipoClaseId: tipoA, salaId: salaA2, instructorId: profeA, fecha: diaNuevo(), hora: '12:00' });
  assert.equal(no.status, 403);
  const opciones = await llamar(tkInstr, { accion: 'opciones' });
  assert.equal(opciones.status, 403);
  assert.equal(await cuantas(A.studioId), antes + 1, 'solo la de la propietaria');
});

test('tipo, sala o instructora de OTRA sede: 404 y no se crea nada', async () => {
  const antes = await cuantas(A.studioId);
  const base = { accion: 'crear', tipoClaseId: tipoA, salaId: salaA1, instructorId: profeA, fecha: diaNuevo(), hora: '13:00' };
  for (const cambio of [{ tipoClaseId: tipoB }, { salaId: salaB }, { instructorId: profeB }]) {
    const r = await llamar(tkRec, { ...base, ...cambio });
    assert.equal(r.status, 404, JSON.stringify(cambio));
  }
  assert.equal(await cuantas(A.studioId), antes);
  assert.equal(await cuantas(B.studioId), 0, 'y la otra sede sigue vacía');
});

test('hora pasada: 400; choque de sala o de instructora: 409; ninguna crea nada', async () => {
  const fecha = diaNuevo();
  const primera = await llamar(tkRec, { accion: 'crear', tipoClaseId: tipoA, salaId: salaA1, instructorId: profeA, fecha, hora: '10:00' });
  assert.equal(primera.status, 200);
  const antes = await cuantas(A.studioId);
  const pasada = await llamar(tkRec, { accion: 'crear', tipoClaseId: tipoA, salaId: salaA2, instructorId: profeA, fecha: dentroDe(-2), hora: '10:00' });
  assert.equal(pasada.status, 400);
  const mismaSala = await llamar(tkRec, { accion: 'crear', tipoClaseId: tipoA, salaId: salaA1, instructorId: `${profeA}`, fecha, hora: '10:30' });
  assert.equal(mismaSala.status, 409);
  assert.equal(await cuantas(A.studioId), antes);
});

test('mover: cambia hora y sala conservando la duración', async () => {
  const id = await sesionPropia(A.studioId);
  const antes = (await sesion(id))!;
  const fecha = diaNuevo();
  const r = await llamar(tkRec, { accion: 'mover', sesionId: id, fecha, hora: '15:00', salaId: salaA2 });
  assert.equal(r.status, 200);
  const despues = (await sesion(id))!;
  assert.equal(despues.sala_id, salaA2);
  assert.notEqual(despues.inicio, antes.inicio);
  assert.equal(Date.parse(despues.fin) - Date.parse(despues.inicio), 60 * 60_000);
  assert.equal(despues.studio_id, A.studioId);
});

test('mover: repetir el mismo cambio (se perdió la respuesta) no cambia nada ni vuelve a avisar', async () => {
  const id = await sesionPropia(A.studioId);
  const fecha = diaNuevo();
  const cuerpo = { accion: 'mover', sesionId: id, fecha, hora: '16:00', salaId: salaA2 };
  const primera = await llamar(tkRec, cuerpo);
  assert.equal(primera.status, 200);
  const tras = (await sesion(id))!;
  const segunda = await llamar(tkRec, cuerpo);
  assert.equal(segunda.status, 200);
  const d = await segunda.json() as { sinCambios?: boolean; porCorreo?: number; enApp?: number; avisoFallido?: boolean };
  assert.equal(d.sinCambios, true, 'el reintento dice que no había nada que cambiar');
  assert.equal(d.porCorreo, 0);
  assert.equal(d.enApp, 0);
  assert.notEqual(d.avisoFallido, true);
  const final = (await sesion(id))!;
  assert.equal(final.inicio, tras.inicio);
  assert.equal(final.fin, tras.fin);
  assert.equal(final.sala_id, tras.sala_id);
});

test('mover: otra sede 404; serie, cancelada o empezada 409; nada cambia', async () => {
  const enB = await sesionPropia(B.studioId);
  const serieId = `serie-${randomUUID().slice(0, 8)}`;
  const { error } = await admin.from('series').insert({ id: serieId, studio_id: A.studioId, semanas_periodo: 4 });
  assert.equal(error, null, error?.message);
  const deSerie = await sesionPropia(A.studioId, { serie_id: serieId });
  const cancelada = await sesionPropia(A.studioId, { cancelada: true });
  const empezada = await sesionPropia(A.studioId, { inicio: new Date(Date.now() - 30 * 60_000).toISOString(), fin: new Date(Date.now() + 30 * 60_000).toISOString() });
  const nueva = { fecha: diaNuevo(), hora: '16:00' };
  const esperado: Array<[string, number]> = [[enB, 404], [deSerie, 409], [cancelada, 409], [empezada, 409]];
  for (const [id, status] of esperado) {
    const antes = (await sesion(id))!;
    const r = await llamar(tkRec, { accion: 'mover', sesionId: id, ...nueva });
    assert.equal(r.status, status, id);
    const despues = (await sesion(id))!;
    assert.deepEqual({ i: despues.inicio, f: despues.fin, s: despues.sala_id }, { i: antes.inicio, f: antes.fin, s: antes.sala_id });
  }
});

test('mover a una sala más pequeña que las reservas vivas: 409 y la clase se queda como estaba', async () => {
  const id = await sesionPropia(A.studioId);
  for (let i = 0; i < 2; i++) {
    const socioId = await crearSocia(admin, A.studioId);
    const { error } = await admin.from('reservas').insert({ id: `res-gc-${randomUUID()}`, studio_id: A.studioId, sesion_id: id, socio_id: socioId, estado: 'CONFIRMADA' });
    assert.equal(error, null, error?.message);
  }
  const r = await llamar(tkRec, { accion: 'mover', sesionId: id, salaId: salaChica });
  assert.equal(r.status, 409);
  assert.equal((await sesion(id))!.sala_id, salaA1);
});

async function reservarConfirmada(studioId: string, sesionId: string) {
  const socioId = await crearSocia(admin, studioId);
  const { error } = await admin.from('reservas').insert({ id: `res-gc-${randomUUID()}`, studio_id: studioId, sesion_id: sesionId, socio_id: socioId, estado: 'CONFIRMADA' });
  assert.equal(error, null, error?.message);
}

test('traslado a una sala menor con reservas que entran entre la lectura y la escritura: se deshace y la clase queda como estaba', async () => {
  const id = await sesionPropia(A.studioId); // aforo 8, sala de 10
  await reservarConfirmada(A.studioId, id);
  await reservarConfirmada(A.studioId, id);
  const antes = (await sesion(id))!;
  // La sala nueva admite 4: con 2 reservas cabe al LEER, pero entran 3 más antes de escribir (5 > 4).
  const r = await servidor.moverClaseGestion({ studioId: A.studioId, sesionId: id, salaId: salaMedia }, Date.now(), async () => {
    for (let i = 0; i < 3; i++) await reservarConfirmada(A.studioId, id);
  });
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.equal(r.status, 409);
    assert.match(r.error, /Mientras se movía entró una reserva/, 'lo rechaza la relectura, no el pre-chequeo ni el compare-and-set');
  }
  const { count: vivasFinal } = await admin.from('reservas').select('id', { count: 'exact', head: true }).eq('sesion_id', id).eq('estado', 'CONFIRMADA');
  assert.equal(vivasFinal, 5, 'ninguna reserva se pierde');
  const despues = (await sesion(id))!;
  assert.equal(despues.sala_id, salaA1, 'vuelve a la sala de antes');
  assert.equal(despues.inicio, antes.inicio);
  assert.equal(despues.fin, antes.fin);
  const { data: aforo } = await admin.from('sesiones').select('aforo_maximo').eq('id', id).maybeSingle();
  assert.equal((aforo as { aforo_maximo: number }).aforo_maximo, 8, 'el aforo no se queda recortado');
});

test('control: si la reserva que entra aún cabe en la sala nueva, el traslado se hace y el aforo se ajusta', async () => {
  const id = await sesionPropia(A.studioId);
  await reservarConfirmada(A.studioId, id);
  const r = await servidor.moverClaseGestion({ studioId: A.studioId, sesionId: id, salaId: salaMedia }, Date.now(), async () => {
    await reservarConfirmada(A.studioId, id); // 2 ≤ 4
  });
  assert.equal(r.ok, true);
  const despues = (await sesion(id))!;
  assert.equal(despues.sala_id, salaMedia);
  const { data: aforo } = await admin.from('sesiones').select('aforo_maximo').eq('id', id).maybeSingle();
  assert.equal((aforo as { aforo_maximo: number }).aforo_maximo, 4);
});

test('dos movimientos a la vez: la clase acaba entera en una de las dos horas', async () => {
  const id = await sesionPropia(A.studioId);
  const f1 = diaNuevo();
  const f2 = diaNuevo();
  const [r1, r2] = await Promise.all([
    llamar(tkRec, { accion: 'mover', sesionId: id, fecha: f1, hora: '17:00' }),
    llamar(tkProp, { accion: 'mover', sesionId: id, fecha: f2, hora: '18:00' }),
  ]);
  assert.ok([r1.status, r2.status].every((s) => s === 200 || s === 409), `${r1.status}/${r2.status}`);
  assert.ok([r1.status, r2.status].includes(200), 'al menos una gana');
  const s = (await sesion(id))!;
  assert.equal(Date.parse(s.fin) - Date.parse(s.inicio), 60 * 60_000, 'duración intacta');
  assert.ok(s.inicio.startsWith(f1) || s.inicio.startsWith(f2));
});
