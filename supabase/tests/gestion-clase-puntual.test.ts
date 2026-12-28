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
//   · Traslado a una sala menor con reservas entrando (`mover_clase_gestion`, migr 20261222130000): carrera real con
//     `reservar_plaza`, y las dos órdenes de llegada con una inserción directa (la del importador) mantenida abierta.
//   · Dos movimientos a la vez: nunca se pierde la clase ni queda a medias.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import {
  clienteAdminLocal, crearInstructora, crearSocia, crearStudioConPropietaria, limpiarFixtures, sqlLocal,
  type InstructoraFixture, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';

process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.SUPABASE_LOCAL_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.SUPABASE_LOCAL_ANON_KEY;
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;

const admin = clienteAdminLocal();
let clase: typeof import('../../app/api/gestion/clase/route.ts');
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

test('«solo esta» de una serie cambia hora, duración y sala de esa clase y deja las demás; queda como excepción', async () => {
  const serieId = `serie-${randomUUID().slice(0, 8)}`;
  const { error } = await admin.from('series').insert({ id: serieId, studio_id: A.studioId, semanas_periodo: 4 });
  assert.equal(error, null, error?.message);
  const esta = await sesionPropia(A.studioId, { serie_id: serieId });
  const otra = await sesionPropia(A.studioId, { serie_id: serieId });
  const antesOtra = (await sesion(otra))!;
  const r = await llamar(tkRec, { accion: 'mover', sesionId: esta, fecha: diaNuevo(), hora: '16:00', duracionMin: 45, salaId: salaA2, soloEsta: true });
  assert.equal(r.status, 200);
  const despues = (await sesion(esta))!;
  assert.equal(Date.parse(despues.fin) - Date.parse(despues.inicio), 45 * 60_000);
  assert.equal(despues.sala_id, salaA2);
  assert.deepEqual(await sesion(otra), antesOtra);
  const { data: marca } = await admin.from('sesiones').select('es_excepcion').eq('id', esta).single();
  assert.equal(marca!.es_excepcion, true);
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

/** Una reserva por el camino REAL del servidor (la misma RPC que usa la app), con una clienta nueva. */
async function reservarPlazaReal(studioId: string, sesionId: string) {
  const socioId = await crearSocia(admin, studioId);
  return admin.rpc('reservar_plaza', {
    p_studio_id: studioId, p_sesion_id: sesionId, p_socio_id: socioId, p_reserva_id: `res-gc-${randomUUID()}`,
    p_permite_lista_espera: true, p_requiere_aprobacion: false, p_spot_id: null,
    p_saltar_gate_impago: true, p_exigir_entitlement: false, p_suscripcion_id: null,
  });
}

async function ocupadas(sesionId: string) {
  const { count } = await admin.from('reservas').select('id', { count: 'exact', head: true })
    .eq('sesion_id', sesionId).in('estado', ['CONFIRMADA', 'ASISTIDA']);
  return count ?? 0;
}

const pausa = (ms: number) => new Promise<'espera'>((ok) => setTimeout(() => ok('espera'), ms));

test('carrera real: un traslado a una sala menor y varias reservas a la vez nunca dejan más plazas ocupadas que aforo', async () => {
  // Cinco rondas con orden de llegada distinto. La clase parte con aforo 8, sala de 10 y 2 reservas; la sala nueva admite 4.
  // Gane quien gane, el estado final tiene que ser coherente: o la clase se movió (sala y aforo nuevos, ≤ 4 plazas ocupadas)
  // o no se movió (sala y aforo de antes). Sin el cerrojo, una reserva colada dejaba 5 ocupadas sobre un aforo de 4.
  for (let ronda = 0; ronda < 5; ronda++) {
    const id = await sesionPropia(A.studioId);
    await reservarConfirmada(A.studioId, id);
    await reservarConfirmada(A.studioId, id);
    const [mover, ...reservas] = await Promise.all([
      llamar(tkProp, { accion: 'mover', sesionId: id, salaId: salaMedia }),
      ...Array.from({ length: 6 }, () => reservarPlazaReal(A.studioId, id)),
    ]);
    for (const r of reservas) assert.equal(r.error, null, r.error?.message);
    assert.ok([200, 409].includes(mover.status), `ronda ${ronda}: ${mover.status}`);
    const fin = (await sesion(id))!;
    const { data: filaAforo } = await admin.from('sesiones').select('aforo_maximo').eq('id', id).maybeSingle();
    const aforo = (filaAforo as { aforo_maximo: number }).aforo_maximo;
    const ocup = await ocupadas(id);
    if (mover.status === 200) {
      assert.equal(fin.sala_id, salaMedia, `ronda ${ronda}: movida`);
      assert.equal(aforo, 4, `ronda ${ronda}: aforo ajustado a la sala nueva`);
    } else {
      assert.equal(fin.sala_id, salaA1, `ronda ${ronda}: sin mover`);
      assert.equal(aforo, 8, `ronda ${ronda}: aforo intacto`);
    }
    assert.ok(ocup <= aforo, `ronda ${ronda}: ${ocup} plazas ocupadas con aforo ${aforo}`);
  }
});

test('el traslado espera a una reserva en vuelo (inserción directa, como el importador) y la cuenta: 409 sin tocar nada', async () => {
  const id = await sesionPropia(A.studioId);
  await reservarConfirmada(A.studioId, id);
  await reservarConfirmada(A.studioId, id);
  const socios = await Promise.all([1, 2, 3].map(() => crearSocia(admin, A.studioId)));
  const sql = sqlLocal();
  let suelta: () => void = () => {};
  try {
    const hastaSoltar = new Promise<void>((ok) => { suelta = ok; });
    let tomado: () => void = () => {};
    const cerrojoTomado = new Promise<void>((ok) => { tomado = ok; });
    // La inserción directa a `reservas` toma `for key share` sobre la clase por la clave foránea: es lo que hace el
    // importador. Se deja abierta (sin commit) para que el traslado llegue mientras tanto.
    const insercion = sql.begin(async (tx) => {
      for (const socioId of socios) {
        await tx`insert into public.reservas (id, studio_id, sesion_id, socio_id, estado) values (${`res-gc-${randomUUID()}`}, ${A.studioId}, ${id}, ${socioId}, 'CONFIRMADA')`;
      }
      tomado();
      await hastaSoltar;
    });
    await Promise.race([cerrojoTomado, insercion]); // el bloqueo YA es suyo (o la inserción falló y se ve aquí)
    const traslado = llamar(tkRec, { accion: 'mover', sesionId: id, salaId: salaMedia });
    assert.equal(await Promise.race([traslado, pausa(1200)]), 'espera', 'el traslado debe esperar al cerrojo de la clase');
    suelta();
    await insercion;
    const r = await traslado;
    assert.equal(r.status, 409, 'al seguir, cuenta las 3 reservas nuevas: 5 > 4');
    const fin = (await sesion(id))!;
    assert.equal(fin.sala_id, salaA1);
    assert.equal(await ocupadas(id), 5);
  } finally {
    suelta(); // nunca deja una transacción abierta si una aserción falla antes
    await sql.end({ timeout: 5 });
  }
});

test('un traslado en curso retiene la clase: una inserción directa espera, no se cuela entre el recuento y la escritura', async () => {
  const id = await sesionPropia(A.studioId);
  await reservarConfirmada(A.studioId, id);
  const socioId = await crearSocia(admin, A.studioId);
  const sqlMover = sqlLocal();
  const sqlInsertar = sqlLocal();
  let suelta: () => void = () => {};
  try {
    const hastaSoltar = new Promise<void>((ok) => { suelta = ok; });
    let tomado: () => void = () => {};
    const cerrojoTomado = new Promise<void>((ok) => { tomado = ok; });
    const traslado = sqlMover.begin(async (tx) => {
      const filas = await tx`select * from public.mover_clase_gestion(${A.studioId}::text, ${id}::text, null::timestamptz, null::timestamptz, ${salaMedia}::text)`;
      assert.equal(filas[0].cambio_sala, true);
      tomado();
      await hastaSoltar; // el traslado sigue sin hacer commit
    });
    await Promise.race([cerrojoTomado, traslado]);
    const insercion = sqlInsertar`insert into public.reservas (id, studio_id, sesion_id, socio_id, estado) values (${`res-gc-${randomUUID()}`}, ${A.studioId}, ${id}, ${socioId}, 'CONFIRMADA')`;
    assert.equal(await Promise.race([insercion, pausa(1200)]), 'espera', 'la inserción debe esperar al traslado');
    suelta();
    await traslado;
    await insercion;
    const fin = (await sesion(id))!;
    assert.equal(fin.sala_id, salaMedia);
    assert.equal(await ocupadas(id), 2, 'la reserva entra DESPUÉS, ya con la sala nueva escrita');
  } finally {
    suelta();
    await sqlMover.end({ timeout: 5 });
    await sqlInsertar.end({ timeout: 5 });
  }
});

test('traslado a una sala menor que aún cabe: se hace y el aforo se ajusta a la sala', async () => {
  const id = await sesionPropia(A.studioId);
  await reservarConfirmada(A.studioId, id);
  const r = await llamar(tkRec, { accion: 'mover', sesionId: id, salaId: salaMedia });
  assert.equal(r.status, 200);
  assert.equal((await sesion(id))!.sala_id, salaMedia);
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

// ── Cambiar el tipo (`cambiar_tipo_clase_gestion`, migr 20261228140000): comparte el cerrojo de la clase con las reservas ──
async function tipoNuevo() {
  const id = `tipo-${randomUUID().slice(0, 8)}`;
  const { error } = await admin.from('tipos_clase').insert({ id, studio_id: A.studioId, nombre: id, duracion_minutos: 55, aforo_por_defecto: 8 });
  assert.equal(error, null, error?.message);
  return id;
}
const tipoDeSesion = async (id: string) => (await admin.from('sesiones').select('tipo_clase_id').eq('id', id).single()).data!.tipo_clase_id as string;

test('tipo: sin reservas cambia; con una viva 409; la anulada no cuenta; el de otra sede 404', async () => {
  const otro = await tipoNuevo();
  const libre = await sesionPropia(A.studioId);
  assert.equal((await llamar(tkRec, { accion: 'tipo', sesionId: libre, tipoClaseId: tipoB })).status, 404);
  assert.equal((await llamar(tkRec, { accion: 'tipo', sesionId: libre, tipoClaseId: otro })).status, 200);
  assert.equal(await tipoDeSesion(libre), otro);
  const ocupada = await sesionPropia(A.studioId);
  await reservarConfirmada(A.studioId, ocupada);
  assert.equal((await llamar(tkRec, { accion: 'tipo', sesionId: ocupada, tipoClaseId: otro })).status, 409);
  assert.equal(await tipoDeSesion(ocupada), tipoA);
  await admin.from('reservas').update({ estado: 'CANCELADA' }).eq('sesion_id', ocupada);
  assert.equal((await llamar(tkRec, { accion: 'tipo', sesionId: ocupada, tipoClaseId: otro })).status, 200);
});

test('tipo: espera a una reserva en vuelo y, al verla, no cambia', async () => {
  const otro = await tipoNuevo();
  const id = await sesionPropia(A.studioId);
  const socioId = await crearSocia(admin, A.studioId);
  const sql = sqlLocal();
  let suelta: () => void = () => {};
  try {
    const hastaSoltar = new Promise<void>((ok) => { suelta = ok; });
    let tomado: () => void = () => {};
    const cerrojoTomado = new Promise<void>((ok) => { tomado = ok; });
    const insercion = sql.begin(async (tx) => {
      await tx`insert into public.reservas (id, studio_id, sesion_id, socio_id, estado) values (${`res-gc-${randomUUID()}`}, ${A.studioId}, ${id}, ${socioId}, 'LISTA_ESPERA')`;
      tomado();
      await hastaSoltar;
    });
    await Promise.race([cerrojoTomado, insercion]);
    const cambio = llamar(tkRec, { accion: 'tipo', sesionId: id, tipoClaseId: otro });
    assert.equal(await Promise.race([cambio, pausa(1200)]), 'espera', 'el cambio de tipo debe esperar al cerrojo de la clase');
    suelta();
    await insercion;
    assert.equal((await cambio).status, 409);
    assert.equal(await tipoDeSesion(id), tipoA);
  } finally {
    suelta();
    await sql.end({ timeout: 5 });
  }
});

test('tipo: mientras se cambia, `reservar_plaza` espera y decide ya con el tipo nuevo', async () => {
  const otro = await tipoNuevo();
  const id = await sesionPropia(A.studioId);
  const sql = sqlLocal();
  let suelta: () => void = () => {};
  try {
    const hastaSoltar = new Promise<void>((ok) => { suelta = ok; });
    let tomado: () => void = () => {};
    const cerrojoTomado = new Promise<void>((ok) => { tomado = ok; });
    const cambio = sql.begin(async (tx) => {
      await tx`select public.cambiar_tipo_clase_gestion(${A.studioId}::text, ${id}::text, ${otro}::text)`;
      tomado();
      await hastaSoltar;
    });
    await Promise.race([cerrojoTomado, cambio]);
    const reserva = Promise.resolve(reservarPlazaReal(A.studioId, id));
    assert.equal(await Promise.race([reserva, pausa(1200)]), 'espera', 'la reserva debe esperar al cambio de tipo');
    suelta();
    await cambio;
    await reserva;
    assert.equal(await tipoDeSesion(id), otro, 'lo que decida la reserva, lo decide con este tipo');
  } finally {
    suelta();
    await sql.end({ timeout: 5 });
  }
});
