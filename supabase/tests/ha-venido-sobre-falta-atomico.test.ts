// «Ha venido» sobre una falta (Tentare Manager): corregir una falta tiene que actualizar la asistencia Y la
// penalización de una vez, y pulsarlo dos veces (o dos personas a la vez) no puede duplicar nada. Desde la entrada
// real (`/api/gestion/lista`, la que usa Manager) contra el Supabase LOCAL del job `calidad-rls`. Datos ficticios.
//
// Qué se demuestra:
//   · Falta (NO_ASISTIO) con penalización DETECTADA → «Ha venido» deja ASISTIDA con check-in, la penalización
//     OMITIDA_REVERTIDA y los créditos de asistencia una sola vez. Un solo cambio: sin pasar por CONFIRMADA.
//   · Segundo toque, o varios a la vez: la misma reserva, una sola penalización, un solo premio, un solo check-in.
//   · Penalización ya cobrada: no se toca, y quien corrige recibe el aviso.
//   · Penalización con recibo (RECIBO_CREADO): ni la penalización ni el recibo se tocan, y recepción recibe el aviso.
//   · La instructora no puede corregir una falta: 409 y nada cambia.
//   · «Ha venido» a la vez que «Quitar no-vino»: gane quien gane, un solo libro, un solo check-in y como mucho un crédito.
//   · «Sin comprobar» (falta del sistema, sin penalización) también se corrige.
//   · Una falta de otra sede responde 404 y no se toca.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import {
  clienteAdminLocal, crearInstructora, crearSesion, crearSocia, crearStudioConPropietaria, limpiarFixtures,
  type InstructoraFixture, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';

process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.SUPABASE_LOCAL_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.SUPABASE_LOCAL_ANON_KEY;
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;

const admin = clienteAdminLocal();
const CREDITOS = 5;
const PENALIZACION = 12;

let lista: typeof import('../../app/api/gestion/lista/route.ts');
let listaInstructora: typeof import('../../app/api/portal/instructora/lista/route.ts');
const slugA = `hv-sede-a-${randomUUID().slice(0, 8)}`;
let A: StudioFixture;
let B: StudioFixture;
let recepcionA: InstructoraFixture;
let instructoraA: InstructoraFixture;
let tkRec = '';
let tkProp = '';
let tkInstr = '';
let claseA: string;
let claseB: string;

const req = (token: string, json: unknown) => new NextRequest('http://localhost/api/gestion/lista', {
  method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(json),
});
const ha = (token: string, sesionId: string, reservaId: string, accion: string) =>
  lista.POST(req(token, { sesionId, reservaId, accion }));

async function faltaDe(studioId: string, sesionId: string, origen: 'PERSONA' | 'SISTEMA' = 'PERSONA') {
  const socioId = await crearSocia(admin, studioId);
  const reservaId = `res-hv-${randomUUID()}`;
  const { error } = await admin.from('reservas').insert({ id: reservaId, studio_id: studioId, sesion_id: sesionId, socio_id: socioId, estado: 'CONFIRMADA' });
  assert.equal(error, null, error?.message);
  const { error: eFalta } = await admin.from('reservas').update({ estado: 'NO_ASISTIO', ...(origen === 'SISTEMA' ? { asistencia_origen: 'SISTEMA' } : {}) }).eq('id', reservaId);
  assert.equal(eFalta, null, eFalta?.message);
  return { socioId, reservaId };
}
async function estado(reservaId: string) {
  const { data } = await admin.from('reservas').select('estado, check_in_en, asistencia_origen').eq('id', reservaId).single();
  return data as { estado: string; check_in_en: string | null; asistencia_origen: string | null };
}
async function penalizaciones(reservaId: string) {
  const { data } = await admin.from('penalizaciones').select('estado, importe').eq('reserva_id', reservaId).eq('tipo', 'NO_SHOW');
  return (data ?? []) as { estado: string; importe: number }[];
}
async function premios(studioId: string, socioId: string, reservaId: string) {
  const [{ count }, { data: saldo }] = await Promise.all([
    admin.from('reward_actions').select('id', { count: 'exact', head: true }).eq('studio_id', studioId).eq('trigger', 'ASISTENCIA_CLASE').eq('ref_id', reservaId),
    admin.from('member_credits').select('saldo').eq('socio_id', socioId).maybeSingle(),
  ]);
  return { acciones: count ?? 0, saldo: (saldo as { saldo: number } | null)?.saldo ?? 0 };
}

before(async () => {
  lista = await import('../../app/api/gestion/lista/route.ts');
  listaInstructora = await import('../../app/api/portal/instructora/lista/route.ts');
  A = await crearStudioConPropietaria(admin);
  B = await crearStudioConPropietaria(admin);
  recepcionA = await crearInstructora(admin, A.studioId, 'RECEPCION');
  instructoraA = await crearInstructora(admin, A.studioId);
  claseA = await crearSesion(admin, A.studioId, { instructorId: instructoraA.instructorId });
  claseB = await crearSesion(admin, B.studioId, {});
  const { error: eEstudio } = await admin.from('studios')
    .update({ slug: slugA, penalizacion_aplica_no_show: true, penalizacion_importe_eur: PENALIZACION }).eq('id', A.studioId);
  assert.equal(eEstudio, null, eEstudio?.message);
  const { error: eRegla } = await admin.from('reward_rules').insert({
    id: `rr-hv-${randomUUID()}`, studio_id: A.studioId, trigger: 'ASISTENCIA_CLASE', nombre: 'Asistir a clase', creditos: CREDITOS, activa: true,
  });
  assert.equal(eRegla, null, eRegla?.message);
  tkRec = (await recepcionA.comoInstructora.auth.getSession()).data.session!.access_token;
  tkInstr = (await instructoraA.comoInstructora.auth.getSession()).data.session!.access_token;
  tkProp = (await A.comoPropietaria.auth.getSession()).data.session!.access_token;
});

after(async () => {
  await limpiarFixtures(admin, [A, B].filter(Boolean));
  for (const i of [recepcionA, instructoraA]) if (i) await admin.auth.admin.deleteUser(i.authUserId).catch(() => {});
});

test('«Ha venido» sobre una falta: asistida, penalización retirada y créditos, todo de una vez', async () => {
  const f = await faltaDe(A.studioId, claseA);
  assert.deepEqual((await penalizaciones(f.reservaId)).map(p => p.estado), ['DETECTADA'], 'punto de partida: la falta penaliza');

  const r = await ha(tkRec, claseA, f.reservaId, 'asistio');
  assert.equal(r.status, 200);
  const cuerpo = await r.json() as { ok: boolean; estado: string; cambio: boolean };
  assert.deepEqual({ ok: cuerpo.ok, estado: cuerpo.estado, cambio: cuerpo.cambio }, { ok: true, estado: 'asistio', cambio: true });

  const e = await estado(f.reservaId);
  assert.equal(e.estado, 'ASISTIDA');
  assert.ok(e.check_in_en, 'con su check-in');
  assert.equal(e.asistencia_origen, 'PERSONA');
  assert.deepEqual((await penalizaciones(f.reservaId)).map(p => p.estado), ['OMITIDA_REVERTIDA']);
  assert.deepEqual(await premios(A.studioId, f.socioId, f.reservaId), { acciones: 1, saldo: CREDITOS });
});

test('pulsarlo dos veces, o varias a la vez: una sola asistencia, una penalización y un premio', async () => {
  const f = await faltaDe(A.studioId, claseA);
  const respuestas = await Promise.all([
    ha(tkRec, claseA, f.reservaId, 'asistio'), ha(tkRec, claseA, f.reservaId, 'asistio'),
    ha(tkProp, claseA, f.reservaId, 'asistio'), ha(tkProp, claseA, f.reservaId, 'asistio'),
  ]);
  for (const r of respuestas) assert.equal(r.status, 200, 'ninguna respuesta es un error: quien llega tarde ve «ya está»');
  const cuerpos = await Promise.all(respuestas.map(r => r.json() as Promise<{ cambio: boolean }>));
  assert.equal(cuerpos.filter(c => c.cambio).length, 1, 'solo una escribió');

  const e = await estado(f.reservaId);
  assert.equal(e.estado, 'ASISTIDA');
  const checkIn = e.check_in_en;
  assert.equal((await penalizaciones(f.reservaId)).length, 1, 'una sola penalización, no duplicada');
  assert.deepEqual((await penalizaciones(f.reservaId)).map(p => p.estado), ['OMITIDA_REVERTIDA']);
  assert.deepEqual(await premios(A.studioId, f.socioId, f.reservaId), { acciones: 1, saldo: CREDITOS });

  // Un toque más tarde: igual, y la hora del check-in no se reescribe.
  const otra = await ha(tkRec, claseA, f.reservaId, 'asistio');
  assert.equal(otra.status, 200);
  assert.equal(((await otra.json()) as { cambio: boolean }).cambio, false);
  assert.equal((await estado(f.reservaId)).check_in_en, checkIn);
  assert.deepEqual(await premios(A.studioId, f.socioId, f.reservaId), { acciones: 1, saldo: CREDITOS });
});

test('una penalización ya cobrada no se toca, y quien corrige recibe el aviso', async () => {
  const f = await faltaDe(A.studioId, claseA);
  const { error } = await admin.from('penalizaciones').update({ estado: 'COBRADA' }).eq('reserva_id', f.reservaId).eq('tipo', 'NO_SHOW');
  assert.equal(error, null, error?.message);

  const r = await ha(tkRec, claseA, f.reservaId, 'asistio');
  assert.equal(r.status, 200);
  const cuerpo = await r.json() as { aviso?: string };
  assert.ok(cuerpo.aviso, 'avisa de que la penalización sigue');
  // Recepción ve dinero (puedeVerFinanzas), así que el aviso lleva el importe; el texto sin importe de los roles que no
  // lo ven lo protege lib/asistencia/aviso-penalizacion.test.ts.
  assert.match(cuerpo.aviso, /cobrad/i);
  assert.equal((await estado(f.reservaId)).estado, 'ASISTIDA');
  assert.deepEqual((await penalizaciones(f.reservaId)).map(p => p.estado), ['COBRADA'], 'lo cobrado no se reescribe');
});

test('«sin comprobar» (falta del sistema, sin penalización) también se corrige', async () => {
  const f = await faltaDe(A.studioId, claseA, 'SISTEMA');
  assert.equal((await penalizaciones(f.reservaId)).length, 0, 'el sistema no penaliza por defecto');
  const r = await ha(tkProp, claseA, f.reservaId, 'asistio');
  assert.equal(r.status, 200);
  const e = await estado(f.reservaId);
  assert.deepEqual({ estado: e.estado, origen: e.asistencia_origen }, { estado: 'ASISTIDA', origen: 'PERSONA' });
  assert.deepEqual(await premios(A.studioId, f.socioId, f.reservaId), { acciones: 1, saldo: CREDITOS });
});

test('una falta de otra sede responde 404 y no se toca', async () => {
  const f = await faltaDe(B.studioId, claseB);
  const r = await ha(tkRec, claseB, f.reservaId, 'asistio');
  assert.equal(r.status, 404);
  assert.equal((await estado(f.reservaId)).estado, 'NO_ASISTIO');
  const colada = await ha(tkRec, claseA, f.reservaId, 'asistio');
  assert.equal(colada.status, 404, 'tampoco colando la reserva ajena en una clase propia');
  assert.equal((await estado(f.reservaId)).estado, 'NO_ASISTIO');
});

test('penalización con recibo (RECIBO_CREADO): se conserva con su recibo y recepción recibe el aviso', async () => {
  const f = await faltaDe(A.studioId, claseA);
  const reciboId = `rec-hv-${randomUUID()}`;
  const { error: eRecibo } = await admin.from('recibos').insert({
    id: reciboId, studio_id: A.studioId, socio_id: f.socioId, concepto: 'Penalización no-show', importe: PENALIZACION,
    fecha_vencimiento: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(new Date()), estado: 'PENDIENTE',
  });
  assert.equal(eRecibo, null, eRecibo?.message);
  const { error } = await admin.from('penalizaciones').update({ estado: 'RECIBO_CREADO', recibo_id: reciboId })
    .eq('reserva_id', f.reservaId).eq('tipo', 'NO_SHOW');
  assert.equal(error, null, error?.message);

  const r = await ha(tkRec, claseA, f.reservaId, 'asistio');
  assert.equal(r.status, 200);
  const cuerpo = await r.json() as { aviso?: string };
  assert.match(cuerpo.aviso ?? '', /recibo/i, 'avisa de que el recibo sigue');
  assert.equal((await estado(f.reservaId)).estado, 'ASISTIDA');

  const { data: pen } = await admin.from('penalizaciones').select('estado, recibo_id').eq('reserva_id', f.reservaId).eq('tipo', 'NO_SHOW');
  assert.deepEqual(pen, [{ estado: 'RECIBO_CREADO', recibo_id: reciboId }], 'la penalización y su recibo no se tocan');
  const { data: rec } = await admin.from('recibos').select('estado, importe').eq('id', reciboId).single();
  assert.deepEqual({ estado: rec?.estado, importe: Number(rec?.importe) }, { estado: 'PENDIENTE', importe: PENALIZACION }, 'el recibo sigue como estaba');
});

test('la instructora no puede corregir una falta: 409 por su ruta, 403 por la de Manager, y nada cambia', async () => {
  const f = await faltaDe(A.studioId, claseA);
  const antes = await estado(f.reservaId);
  const porSuRuta = await listaInstructora.POST(new NextRequest('http://localhost/api/portal/instructora/lista', {
    method: 'POST', headers: { Authorization: `Bearer ${tkInstr}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ slug: slugA, sesionId: claseA, reservaId: f.reservaId, accion: 'asistio' }),
  }));
  assert.equal(porSuRuta.status, 409);
  assert.match(((await porSuRuta.json()) as { error: string }).error, /marcado como que no vino/, 'rechazada por ser una falta, no por otro motivo');
  assert.equal((await ha(tkInstr, claseA, f.reservaId, 'asistio')).status, 403, 'la puerta de gestión no es la suya');
  assert.deepEqual(await estado(f.reservaId), antes);
  assert.deepEqual((await penalizaciones(f.reservaId)).map(p => p.estado), ['DETECTADA']);
  assert.deepEqual(await premios(A.studioId, f.socioId, f.reservaId), { acciones: 0, saldo: 0 });
});

test('«Ha venido» a la vez que «Quitar no-vino»: un solo libro, un solo check-in y como mucho un crédito', async () => {
  const f = await faltaDe(A.studioId, claseA);
  const respuestas = await Promise.all([
    ha(tkRec, claseA, f.reservaId, 'asistio'), ha(tkProp, claseA, f.reservaId, 'asistio'),
    ha(tkRec, claseA, f.reservaId, 'quitar-no-vino'), ha(tkProp, claseA, f.reservaId, 'quitar-no-vino'),
  ]);
  for (const r of respuestas) assert.ok([200, 409].includes(r.status), `ninguna da un error de servidor (dio ${r.status})`);

  const e = await estado(f.reservaId);
  assert.ok(['ASISTIDA', 'CONFIRMADA'].includes(e.estado), `queda en un estado válido (${e.estado})`);
  const premio = await premios(A.studioId, f.socioId, f.reservaId);
  if (e.estado === 'ASISTIDA') {
    assert.ok(e.check_in_en, 'asistida con su check-in');
    assert.deepEqual(premio, { acciones: 1, saldo: CREDITOS });
  } else {
    assert.equal(e.check_in_en, null, 'sin check-in si quedó confirmada');
    assert.deepEqual(premio, { acciones: 0, saldo: 0 }, 'sin crédito si no asistió');
  }
  const pen = await penalizaciones(f.reservaId);
  assert.deepEqual(pen.map(p => p.estado), ['OMITIDA_REVERTIDA'], 'una sola penalización y retirada, gane quien gane');

  const { data: libro } = await admin.from('auditoria_estudio').select('contexto').eq('studio_id', A.studioId).eq('fila_id', f.reservaId);
  const quitados = (libro ?? []).filter(l => (l.contexto as { accion?: string })?.accion === 'NO_SHOW_QUITADO');
  assert.equal(quitados.length, 1, 'la falta se quita una sola vez en el libro');
});
