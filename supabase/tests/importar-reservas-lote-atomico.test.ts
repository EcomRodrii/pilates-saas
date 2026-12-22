// Importador de reservas: cada lote revalida el aforo EN LA TRANSACCIÓN, bajo el cerrojo de clase de `reservar_plaza`
// (`importar_reservas_lote`, migr 20261222131000), contra el Supabase LOCAL del job `calidad-rls`. Datos ficticios.
//
// El hueco que cierra: el importador lee aforo y ocupación al empezar, pide confirmar si alguna clase no cabe y después
// inserta. Si entre medias una clase se traslada a una sala menor (`mover_clase_gestion`), el insert esperaba al traslado
// pero seguía con los datos viejos y dejaba la clase por encima de su aforo sin que nadie lo hubiera confirmado.
//
//   · RUTA REAL `/api/reservas/import`: con un traslado a sala menor en vuelo (transacción abierta), el importador lee
//     el aforo viejo, su insert espera, y al soltarse el traslado se RECHAZA (409 `necesitaConfirmacion: 'aforo'`) sin
//     escribir nada: ni reservas ni aforo.
//   · El mismo lote con la clase confirmada para ampliar SÍ se escribe y el aforo sube a lo necesario.
//   · La plaza del mapa: lo importado nace SIEMPRE con `spot_id` nulo aunque el cliente envíe uno; no hay mapa de la sala
//     anterior que arrastrar.
//   · Orden contrario: un lote del importador en vuelo hace esperar al traslado, que lo cuenta (409 si ya no cabe).
//   · Atómico: si una clase del lote ya no cabe, no se escribe NI las reservas de las otras clases del lote.
//   · Otra sede: la clase de otro estudio responde SESION_NO_ENCONTRADA y no escribe nada.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import {
  clienteAdminLocal, crearInstructora, crearSocia, crearStudioConPropietaria, limpiarFixtures, sqlLocal,
  type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';
import { horaParedAInstante } from '../../lib/citas/slots.ts';
import { TZ_ESTUDIO } from '../../lib/utils.ts';

process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.SUPABASE_LOCAL_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.SUPABASE_LOCAL_ANON_KEY;
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;

const admin = clienteAdminLocal();
let importar: typeof import('../../app/api/reservas/import/route.ts');
let A: StudioFixture;
let B: StudioFixture;
let profeA = '';
let profeB = '';
let tkProp = '';
const NOMBRE_TIPO = `Reformer ${randomUUID().slice(0, 6)}`;
const tipoA = `tipo-${randomUUID().slice(0, 8)}`;
const tipoB = `tipo-${randomUUID().slice(0, 8)}`;
const salaGrande = `sala-${randomUUID().slice(0, 8)}`;
const salaCuatro = `sala-${randomUUID().slice(0, 8)}`;
// Sala con una máquina averiada ABIERTA: solo la usan los casos de avería (cualquier otra clase quedaría afectada).
const salaAveria = `sala-${randomUUID().slice(0, 8)}`;
const salaB = `sala-${randomUUID().slice(0, 8)}`;
const pausa = (ms: number) => new Promise<'espera'>((ok) => setTimeout(() => ok('espera'), ms));

let diaLibre = 40;
let diaPasado = 5;
const dentroDe = (dias: number) => new Date(Date.now() + dias * 86_400_000).toISOString().slice(0, 10);

/** Una clase de A (aforo y sala a elegir) a las 10:00 hora del estudio, y el día en que cae. */
async function clase(studioId: string, over: Record<string, unknown> = {}, pasada = false) {
  const id = `ses-ir-${randomUUID()}`;
  const dia = pasada ? dentroDe(-(diaPasado++)) : dentroDe(diaLibre++);
  const inicio = horaParedAInstante(dia, '10:00', TZ_ESTUDIO);
  const fin = new Date(inicio.getTime() + 3_600_000);
  const propia = studioId === A.studioId;
  const { error } = await admin.from('sesiones').insert({
    id, studio_id: studioId, tipo_clase_id: propia ? tipoA : tipoB, sala_id: propia ? salaGrande : salaB,
    instructor_id: propia ? profeA : profeB, inicio: inicio.toISOString(), fin: fin.toISOString(), aforo_maximo: 8, cancelada: false, ...over,
  });
  assert.equal(error, null, error?.message);
  return { id, dia };
}
async function confirmadas(sesionId: string, n: number, studioId = A.studioId) {
  for (let i = 0; i < n; i++) {
    const socioId = await crearSocia(admin, studioId);
    const { error } = await admin.from('reservas').insert({ id: `res-ir-${randomUUID()}`, studio_id: studioId, sesion_id: sesionId, socio_id: socioId, estado: 'CONFIRMADA' });
    assert.equal(error, null, error?.message);
  }
}
async function ocupan(sesionId: string) {
  const { count } = await admin.from('reservas').select('id', { count: 'exact', head: true }).eq('sesion_id', sesionId).in('estado', ['CONFIRMADA', 'ASISTIDA']);
  return count ?? 0;
}
async function aforoDe(sesionId: string) {
  const { data } = await admin.from('sesiones').select('aforo_maximo, sala_id').eq('id', sesionId).maybeSingle();
  return data as { aforo_maximo: number; sala_id: string };
}
/** Una fila de CSV para una socia nueva en esa clase. */
async function filaCsv(dia: string, studioId = A.studioId) {
  const socioId = await crearSocia(admin, studioId);
  return { email: `${socioId}@rls-test.invalid`, clase: NOMBRE_TIPO, fecha: dia, horaInicio: '10:00', estado: 'CONFIRMADA' };
}
const importarReq = (rows: unknown[], extra: Record<string, unknown> = {}) => importar.POST(new NextRequest('http://localhost/api/reservas/import', {
  method: 'POST', headers: { Authorization: `Bearer ${tkProp}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ rows, ...extra }),
}));

before(async () => {
  importar = await import('../../app/api/reservas/import/route.ts');
  A = await crearStudioConPropietaria(admin);
  B = await crearStudioConPropietaria(admin);
  profeA = (await crearInstructora(admin, A.studioId)).instructorId;
  profeB = (await crearInstructora(admin, B.studioId)).instructorId;
  for (const [id, studio] of [[tipoA, A.studioId], [tipoB, B.studioId]] as const) {
    const { error } = await admin.from('tipos_clase').insert({ id, studio_id: studio, nombre: NOMBRE_TIPO, duracion_minutos: 60, aforo_por_defecto: 8 });
    assert.equal(error, null, error?.message);
  }
  for (const [id, studio, capacidad] of [[salaGrande, A.studioId, 10], [salaCuatro, A.studioId, 4], [salaAveria, A.studioId, 10], [salaB, B.studioId, 10]] as const) {
    const { error } = await admin.from('salas').insert({ id, studio_id: studio, nombre: `Sala ${id}`, capacidad });
    assert.equal(error, null, error?.message);
  }
  const { error: eAv } = await admin.from('bloqueos_maquina').insert({
    id: `blq-ir-${randomUUID().slice(0, 8)}`, studio_id: A.studioId, sala_id: salaAveria, desde: new Date(Date.now() - 400 * 86_400_000).toISOString(), hasta: null, motivo: 'Avería ficticia',
  });
  assert.equal(eAv, null, eAv?.message);
  tkProp = (await A.comoPropietaria.auth.getSession()).data.session!.access_token;
});

after(async () => {
  if (A) await admin.from('bloqueos_maquina').delete().eq('studio_id', A.studioId);
  await limpiarFixtures(admin, [A, B].filter(Boolean));
});

test('RUTA REAL: la clase pasa a una sala menor mientras el importador espera → 409, no se importa nada ni se toca el aforo', async () => {
  const { id, dia } = await clase(A.studioId); // aforo 8, sala de 10
  await confirmadas(id, 4); // 4 de 8: el importador, con datos viejos, ve sitio para 1 más
  const fila = await filaCsv(dia);
  const sql = sqlLocal();
  let suelta: () => void = () => {};
  try {
    const hastaSoltar = new Promise<void>((ok) => { suelta = ok; });
    let tomado: () => void = () => {};
    const cerrojoTomado = new Promise<void>((ok) => { tomado = ok; });
    // El traslado (4 reservas caben en 4 plazas) queda SIN commit: tiene el cerrojo de la clase.
    const traslado = sql.begin(async (tx) => {
      const filas = await tx`select * from public.mover_clase_gestion(${A.studioId}::text, ${id}::text, null::timestamptz, null::timestamptz, ${salaCuatro}::text)`;
      assert.equal(filas[0].cambio_sala, true);
      tomado();
      await hastaSoltar;
    });
    await Promise.race([cerrojoTomado, traslado]); // el cerrojo YA es suyo (o el traslado falló y se ve aquí)
    const importacion = importarReq([fila]);
    assert.equal(await Promise.race([importacion, pausa(1500)]), 'espera', 'el lote debe esperar al traslado');
    suelta();
    await traslado;
    const r = await importacion;
    const cuerpo = await r.json();
    assert.equal(r.status, 409, JSON.stringify(cuerpo));
    // Lo propio de AFORO_CAMBIO (no el 409 de «confirma el aforo» de antes de escribir, que daría la misma cifra de estado):
    assert.equal(cuerpo.aforoCambiado, true, JSON.stringify(cuerpo));
    assert.equal(cuerpo.importadas, 0);
    assert.match(cuerpo.error, /ha cambiado mientras se importaba/);
    assert.equal(await ocupan(id), 4, 'no se ha escrito la reserva');
    assert.deepEqual(await aforoDe(id), { aforo_maximo: 4, sala_id: salaCuatro }, 'el aforo es el del traslado, sin ampliar por detrás');
  } finally {
    suelta();
    await sql.end({ timeout: 5 });
  }
});

test('RUTA REAL: sin traslado, lo que cabe se importa, con spot nulo y sin rastrear; y un lote que no cabe pide confirmar y solo con el OK amplía', async () => {
  const { id, dia } = await clase(A.studioId, { aforo_maximo: 4 });
  await confirmadas(id, 3);
  const cabe = await importarReq([await filaCsv(dia)]);
  assert.equal(cabe.status, 200, JSON.stringify(await cabe.clone().json()));
  assert.equal(await ocupan(id), 4);
  const { data: nueva } = await admin.from('reservas').select('spot_id, bono_consumo_rastreado').eq('sesion_id', id).order('creado_en', { ascending: false }).limit(1);
  assert.equal(nueva![0].spot_id, null);
  assert.equal(nueva![0].bono_consumo_rastreado, false);

  const filaMas = await filaCsv(dia);
  const sinOk = await importarReq([filaMas]);
  assert.equal(sinOk.status, 409);
  assert.equal(await ocupan(id), 4, 'sin OK no se escribe');
  const conOk = await importarReq([filaMas], { aforo: 'ampliar' });
  const cuerpo = await conOk.json();
  assert.equal(conOk.status, 200, JSON.stringify(cuerpo));
  assert.equal(cuerpo.aforoAmpliado, 1);
  assert.equal(await ocupan(id), 5);
  assert.equal((await aforoDe(id)).aforo_maximo, 5);
});

test('RPC: una plaza del mapa que envíe el cliente se ignora (spot_id nulo); otra sede responde SESION_NO_ENCONTRADA y no escribe', async () => {
  const { id } = await clase(A.studioId);
  const socioId = await crearSocia(admin, A.studioId);
  const filaId = `res-ir-${randomUUID()}`;
  const ok = await admin.rpc('importar_reservas_lote', {
    p_studio_id: A.studioId, p_ampliaciones: {},
    p_filas: [{ id: filaId, sesion_id: id, socio_id: socioId, estado: 'CONFIRMADA', spot_id: 'spot-de-la-sala-anterior' }],
  });
  assert.equal(ok.error, null, ok.error?.message);
  const { data } = await admin.from('reservas').select('spot_id').eq('id', filaId).maybeSingle();
  assert.equal((data as { spot_id: string | null }).spot_id, null);

  const { id: idB } = await clase(B.studioId);
  const ajena = await admin.rpc('importar_reservas_lote', {
    p_studio_id: A.studioId, p_ampliaciones: {},
    p_filas: [{ id: `res-ir-${randomUUID()}`, sesion_id: idB, socio_id: socioId, estado: 'CONFIRMADA' }],
  });
  assert.match(ajena.error?.message ?? '', /SESION_NO_ENCONTRADA/);
  assert.equal(await ocupan(idB), 0);
});

test('RPC: lote atómico — si una clase ya no cabe, no se escribe ni la reserva de la otra clase del lote', async () => {
  const llena = await clase(A.studioId, { aforo_maximo: 2 });
  const libre = await clase(A.studioId);
  await confirmadas(llena.id, 2);
  const socioId = await crearSocia(admin, A.studioId);
  const socioId2 = await crearSocia(admin, A.studioId);
  const r = await admin.rpc('importar_reservas_lote', {
    p_studio_id: A.studioId, p_ampliaciones: {},
    p_filas: [
      { id: `res-ir-${randomUUID()}`, sesion_id: libre.id, socio_id: socioId, estado: 'CONFIRMADA' },
      { id: `res-ir-${randomUUID()}`, sesion_id: llena.id, socio_id: socioId2, estado: 'CONFIRMADA' },
    ],
  });
  assert.match(r.error?.message ?? '', new RegExp(`AFORO_CAMBIO:${llena.id}`));
  assert.equal(await ocupan(libre.id), 0, 'la otra clase del lote tampoco se escribe');
  assert.equal(await ocupan(llena.id), 2);
});

test('orden contrario: un lote del importador en vuelo hace esperar al traslado, que lo cuenta y lo rechaza si ya no cabe', async () => {
  const { id } = await clase(A.studioId); // aforo 8, sala de 10
  await confirmadas(id, 2);
  const socios = await Promise.all([1, 2, 3].map(() => crearSocia(admin, A.studioId)));
  const filas = socios.map((socioId) => ({ id: `res-ir-${randomUUID()}`, sesion_id: id, socio_id: socioId, estado: 'CONFIRMADA' }));
  const sql = sqlLocal();
  let suelta: () => void = () => {};
  try {
    const hastaSoltar = new Promise<void>((ok) => { suelta = ok; });
    let tomado: () => void = () => {};
    const cerrojoTomado = new Promise<void>((ok) => { tomado = ok; });
    const lote = sql.begin(async (tx) => {
      await tx`select * from public.importar_reservas_lote(${A.studioId}::text, ${tx.json(filas)}::jsonb, '{}'::jsonb)`;
      tomado();
      await hastaSoltar; // el lote sigue sin commit: tiene la clase
    });
    await Promise.race([cerrojoTomado, lote]);
    // `Promise.resolve`: el builder de postgrest-js lanza una petición en CADA `.then`; sin esto la espera se mediría
    // en una petición y el resultado en otra.
    const traslado = Promise.resolve(admin.rpc('mover_clase_gestion', { p_studio_id: A.studioId, p_sesion_id: id, p_inicio: null, p_fin: null, p_sala_id: salaCuatro }));
    assert.equal(await Promise.race([traslado, pausa(1500)]), 'espera', 'el traslado debe esperar al lote');
    suelta();
    await lote;
    const r = await traslado;
    assert.match(r.error?.message ?? '', /SALA_MENOR:4:5/, 'cuenta las 3 reservas del lote: 5 > 4');
    assert.deepEqual(await aforoDe(id), { aforo_maximo: 8, sala_id: salaGrande });
    assert.equal(await ocupan(id), 5);
  } finally {
    suelta();
    await sql.end({ timeout: 5 });
  }
});

test('RPC: la ampliación confirmada vale para el aforo que se vio; si la clase bajó de aforo (traslado) o hace falta más, AFORO_CAMBIO', async () => {
  const { id } = await clase(A.studioId, { aforo_maximo: 8 }); // sala de 10
  await confirmadas(id, 8);
  const socioId = await crearSocia(admin, A.studioId);
  const fila = () => ({ id: `res-ir-${randomUUID()}`, sesion_id: id, socio_id: socioId, estado: 'CONFIRMADA' });
  // Se confirmó subir de 8 a 9; ahora hacen falta 10 (otra reserva entró): más de lo confirmado → no se escribe.
  const masDeLoConfirmado = await admin.rpc('importar_reservas_lote', {
    p_studio_id: A.studioId, p_filas: [fila(), fila()], p_ampliaciones: { [id]: { desde: 8, a: 9 } },
  });
  assert.match(masDeLoConfirmado.error?.message ?? '', /AFORO_CAMBIO/);
  assert.equal(await ocupan(id), 8);
  // Se vio un aforo de 12 y la clase está en 8: bajó desde entonces (traslado a otra sala) → no se amplía a ciegas.
  const aforoBajado = await admin.rpc('importar_reservas_lote', {
    p_studio_id: A.studioId, p_filas: [fila()], p_ampliaciones: { [id]: { desde: 12, a: 9 } },
  });
  assert.match(aforoBajado.error?.message ?? '', /AFORO_CAMBIO/);
  assert.equal((await aforoDe(id)).aforo_maximo, 8);
  // Lo confirmado, tal cual se vio: se amplía a lo justo.
  const ok = await admin.rpc('importar_reservas_lote', {
    p_studio_id: A.studioId, p_filas: [fila()], p_ampliaciones: { [id]: { desde: 8, a: 9 } },
  });
  assert.equal(ok.error, null, ok.error?.message);
  assert.equal((await aforoDe(id)).aforo_maximo, 9);
});

test('RUTA REAL, avería abierta: una clase FUTURA se compara con sus plazas útiles (pide confirmar) y el aforo sube sumando la avería', async () => {
  const { id, dia } = await clase(A.studioId, { aforo_maximo: 4, sala_id: salaAveria }); // 4 nominales, 1 máquina averiada = 3 útiles
  await confirmadas(id, 3);
  const fila = await filaCsv(dia);
  const sinOk = await importarReq([fila]);
  const cuerpo = await sinOk.json();
  assert.equal(sinOk.status, 409, JSON.stringify(cuerpo));
  assert.equal(cuerpo.necesitaConfirmacion, 'aforo', 'con datos de ahora, sin avisar: 4 reservas para 3 plazas útiles');
  assert.equal(await ocupan(id), 3, 'sin OK no se escribe');
  const conOk = await importarReq([fila], { aforo: 'ampliar' });
  assert.equal(conOk.status, 200, JSON.stringify(await conOk.clone().json()));
  assert.equal(await ocupan(id), 4);
  assert.equal((await aforoDe(id)).aforo_maximo, 5, '4 reservas + 1 máquina averiada');
});

test('RUTA REAL, avería abierta: una clase PASADA (historial) se compara con el aforo nominal y se importa sin pedir confirmación', async () => {
  const { id, dia } = await clase(A.studioId, { aforo_maximo: 4, sala_id: salaAveria }, true);
  await confirmadas(id, 3);
  const r = await importarReq([await filaCsv(dia)]);
  assert.equal(r.status, 200, JSON.stringify(await r.clone().json()));
  assert.equal(await ocupan(id), 4);
  assert.equal((await aforoDe(id)).aforo_maximo, 4);
});

test('RPC: una clase futura con avería rechaza el lote que ya no cabe aunque quepa en el aforo nominal', async () => {
  const { id } = await clase(A.studioId, { aforo_maximo: 4, sala_id: salaAveria });
  await confirmadas(id, 3);
  const socioId = await crearSocia(admin, A.studioId);
  const r = await admin.rpc('importar_reservas_lote', {
    p_studio_id: A.studioId, p_ampliaciones: {},
    p_filas: [{ id: `res-ir-${randomUUID()}`, sesion_id: id, socio_id: socioId, estado: 'CONFIRMADA' }],
  });
  assert.match(r.error?.message ?? '', /AFORO_CAMBIO/);
  assert.equal(await ocupan(id), 3);
});

test('RPC: clase futura cancelada no admite reservas activas (la histórica se conserva) y el cliente tiene que ser del estudio', async () => {
  const futura = await clase(A.studioId, { cancelada: true });
  const pasada = await clase(A.studioId, { cancelada: true }, true);
  const socioId = await crearSocia(admin, A.studioId);
  const fila = (sesion: string, estado: string, socio = socioId) => ({ id: `res-ir-${randomUUID()}`, sesion_id: sesion, socio_id: socio, estado });
  const activa = await admin.rpc('importar_reservas_lote', { p_studio_id: A.studioId, p_ampliaciones: {}, p_filas: [fila(futura.id, 'CONFIRMADA')] });
  assert.match(activa.error?.message ?? '', /SESION_CANCELADA/);
  const historial = await admin.rpc('importar_reservas_lote', { p_studio_id: A.studioId, p_ampliaciones: {}, p_filas: [fila(pasada.id, 'CONFIRMADA'), fila(futura.id, 'CANCELADA', await crearSocia(admin, A.studioId))] });
  assert.equal(historial.error, null, historial.error?.message);
  const socioAjeno = await crearSocia(admin, B.studioId);
  const ajeno = await admin.rpc('importar_reservas_lote', { p_studio_id: A.studioId, p_ampliaciones: {}, p_filas: [fila((await clase(A.studioId)).id, 'CONFIRMADA', socioAjeno)] });
  assert.match(ajeno.error?.message ?? '', /SOCIO_NO_ENCONTRADO/);
});

test('traslado a una sala con avería: si ya no hay plazas útiles se rechaza; si caben, el importador pide confirmar contando la avería', async () => {
  // aforo 8 (sala de 10), 8 reservas: la sala con avería tiene 7 plazas útiles → no caben.
  const llena = await clase(A.studioId);
  await confirmadas(llena.id, 8);
  const rechazo = await admin.rpc('mover_clase_gestion', { p_studio_id: A.studioId, p_sesion_id: llena.id, p_inicio: null, p_fin: null, p_sala_id: salaAveria });
  assert.match(rechazo.error?.message ?? '', /AFORO_EFECTIVO:7:8/);
  assert.equal((await aforoDe(llena.id)).sala_id, salaGrande, 'la clase se queda como estaba');

  // Con 6 reservas sí cabe (7 útiles). Tras el traslado, importar 2 más (8 > 7) pide confirmar, y con el OK sube a 9.
  const { id, dia } = await clase(A.studioId);
  await confirmadas(id, 6);
  const mueve = await admin.rpc('mover_clase_gestion', { p_studio_id: A.studioId, p_sesion_id: id, p_inicio: null, p_fin: null, p_sala_id: salaAveria });
  assert.equal(mueve.error, null, mueve.error?.message);
  const filas = [await filaCsv(dia), await filaCsv(dia)];
  const sinOk = await importarReq(filas);
  const cuerpo = await sinOk.json();
  assert.equal(sinOk.status, 409, JSON.stringify(cuerpo));
  assert.equal(cuerpo.necesitaConfirmacion, 'aforo');
  assert.equal(await ocupan(id), 6);
  const conOk = await importarReq(filas, { aforo: 'ampliar' });
  assert.equal(conOk.status, 200, JSON.stringify(await conOk.clone().json()));
  assert.equal(await ocupan(id), 8);
  assert.equal((await aforoDe(id)).aforo_maximo, 9, '8 reservas + 1 máquina averiada');
});

test('RPC: una fila con cliente nulo se rechaza, y un lote sin plazas ocupadas (faltas, bajas) no amplía nada', async () => {
  const { id } = await clase(A.studioId, { aforo_maximo: 2 });
  await confirmadas(id, 2);
  const socioId = await crearSocia(admin, A.studioId);
  const nulo = await admin.rpc('importar_reservas_lote', {
    p_studio_id: A.studioId, p_ampliaciones: {},
    p_filas: [{ id: `res-ir-${randomUUID()}`, sesion_id: id, socio_id: null, estado: 'CONFIRMADA' }],
  });
  assert.match(nulo.error?.message ?? '', /FILAS_INVALIDAS/);
  const faltas = await admin.rpc('importar_reservas_lote', {
    p_studio_id: A.studioId, p_ampliaciones: {},
    p_filas: [{ id: `res-ir-${randomUUID()}`, sesion_id: id, socio_id: socioId, estado: 'NO_ASISTIO' }],
  });
  assert.equal(faltas.error, null, faltas.error?.message);
  assert.equal((await aforoDe(id)).aforo_maximo, 2);
});
