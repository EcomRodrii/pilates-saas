// Caducidad de recuperaciones y bonos contra una base de datos real, con datos ficticios.
//
// Dos fallos que vio un estudio:
//   1. «al final del mes en curso» contaba desde el día en que se cancelaba: quien cancelaba en diciembre una clase de
//      enero recibía una recuperación que caducaba en diciembre;
//   2. dar de alta un festivo lejano alargaba hoy recuperaciones y bonos que caducaban mucho antes del festivo.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, sqlLocal, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
const sql = sqlLocal();
const fixtures: StudioFixture[] = [];
after(async () => { await limpiarFixtures(admin, fixtures); await sql.end(); });

let contador = 0;
const idUnico = (prefijo: string) => `${prefijo}-cad-${process.pid}-${Date.now()}-${contador++}`;

const HOY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date());
const [ANIO, MES] = HOY.split('-').map(Number);
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const masDias = (fecha: string, n: number) => ymd(new Date(Date.parse(`${fecha}T00:00:00Z`) + n * 86_400_000));
/** Último día del mes que queda `delta` meses después del actual. */
const finDeMes = (delta: number) => ymd(new Date(Date.UTC(ANIO, MES + delta, 0)));
/** Día 5 del mes que queda `delta` meses después del actual. */
const diaCinco = (delta: number) => ymd(new Date(Date.UTC(ANIO, MES - 1 + delta, 5)));

async function estudio(tipo: 'FIN_MES' | 'FIN_MES_SIGUIENTE' | 'DIAS', dias: number | null = null) {
  const s = await crearStudioConPropietaria(admin);
  fixtures.push(s);
  const { error } = await admin.from('studios').update({
    recuperacion_caducidad_tipo: tipo, recuperacion_caducidad_dias: dias, recuperacion_max_vivas: 20,
  }).eq('id', s.studioId);
  assert.ok(!error, `ajustes: ${error?.message}`);
  return s;
}

/** Una reserva cancelada de una clase el día `fecha`. */
async function reservaCancelada(studioId: string, socioId: string, fecha: string) {
  const sesionId = idUnico('ses');
  const inicio = new Date(`${fecha}T12:00:00Z`);
  const { error: e1 } = await admin.from('sesiones').insert({
    id: sesionId, studio_id: studioId, inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 50 * 60_000).toISOString(),
  });
  assert.ok(!e1, `sesión: ${e1?.message}`);
  const id = idUnico('res');
  const { error: e2 } = await admin.from('reservas').insert({
    id, studio_id: studioId, sesion_id: sesionId, socio_id: socioId, estado: 'CANCELADA', bono_consumo_rastreado: false,
  });
  assert.ok(!e2, `reserva: ${e2?.message}`);
  return id;
}

async function conceder(studioId: string, socioId: string, origen: string | null, caducaEl?: string) {
  const id = idUnico('recup');
  const { data, error } = await admin.rpc('crear_recuperacion', {
    p_id: id, p_studio_id: studioId, p_socio_id: socioId, p_origen_reserva_id: origen, p_motivo: 'prueba',
    ...(caducaEl ? { p_caduca_el: caducaEl } : {}),
  });
  assert.ok(!error, error?.message);
  assert.equal(data, 'CREADA');
  const { data: fila } = await admin.from('recuperaciones').select('caduca_el').eq('id', id).single();
  return fila!.caduca_el as string;
}

test('fin de mes: cuenta desde la clase que se pierde, no desde que se cancela', async () => {
  const s = await estudio('FIN_MES');
  const ana = await crearSocia(admin, s.studioId);
  const dentroDeDosMeses = await reservaCancelada(s.studioId, ana, diaCinco(2));
  assert.equal(await conceder(s.studioId, ana, dentroDeDosMeses), finDeMes(2));
});

test('con la clase ya pasada, o sin clase, cuenta desde hoy como antes', async () => {
  const s = await estudio('FIN_MES');
  const ana = await crearSocia(admin, s.studioId);
  const pasada = await reservaCancelada(s.studioId, ana, masDias(HOY, -70));
  assert.equal(await conceder(s.studioId, ana, pasada), finDeMes(0));
  assert.equal(await conceder(s.studioId, ana, null), finDeMes(0));
});

test('los otros dos plazos también cuentan desde la clase', async () => {
  const siguiente = await estudio('FIN_MES_SIGUIENTE');
  const bea = await crearSocia(admin, siguiente.studioId);
  assert.equal(await conceder(siguiente.studioId, bea, await reservaCancelada(siguiente.studioId, bea, diaCinco(2))), finDeMes(3));

  const porDias = await estudio('DIAS', 10);
  const eva = await crearSocia(admin, porDias.studioId);
  assert.equal(await conceder(porDias.studioId, eva, await reservaCancelada(porDias.studioId, eva, masDias(HOY, 40))), masDias(HOY, 50));
});

test('la fecha puesta a mano manda, y la reserva de otro cliente no cuenta', async () => {
  const s = await estudio('FIN_MES');
  const ana = await crearSocia(admin, s.studioId);
  const bea = await crearSocia(admin, s.studioId);
  const deBea = await reservaCancelada(s.studioId, bea, diaCinco(3));
  assert.equal(await conceder(s.studioId, ana, deBea), finDeMes(0), 'una reserva ajena no alarga nada');
  assert.equal(await conceder(s.studioId, ana, await reservaCancelada(s.studioId, ana, diaCinco(3)), masDias(HOY, 5)), masDias(HOY, 5));
});

/** Una recuperación y un bono de `socioId` que caducan el día `caducaEl`. */
async function conCaducidad(studioId: string, socioId: string, caducaEl: string) {
  const plan = idUnico('plan');
  const { error: e1 } = await admin.from('planes_tarifa').insert({
    id: plan, studio_id: studioId, nombre: 'Bono', precio: 10, tipo: 'BONO', sesiones: 5,
  });
  assert.ok(!e1, `plan: ${e1?.message}`);
  const bono = idUnico('sus');
  const { error: e2 } = await admin.from('suscripciones').insert({
    id: bono, studio_id: studioId, socio_id: socioId, plan_id: plan, estado: 'ACTIVA', fecha_inicio: HOY,
    fecha_fin: caducaEl, sesiones_restantes: 5,
  });
  assert.ok(!e2, `bono: ${e2?.message}`);
  const recup = idUnico('recup');
  const { error: e3 } = await admin.from('recuperaciones').insert({
    id: recup, studio_id: studioId, socio_id: socioId, caduca_el: caducaEl, estado: 'DISPONIBLE',
  });
  assert.ok(!e3, `recuperación: ${e3?.message}`);
  return async () => {
    const { data: b } = await admin.from('suscripciones').select('fecha_fin').eq('id', bono).single();
    const { data: r } = await admin.from('recuperaciones').select('caduca_el').eq('id', recup).single();
    return [b!.fecha_fin as string, r!.caduca_el as string];
  };
}

async function cerrar(studioId: string, desde: string, hasta: string) {
  const id = idUnico('cierre');
  const { error: e1 } = await admin.from('cierres_estudio').insert({ id, studio_id: studioId, desde, hasta });
  assert.ok(!e1, `cierre: ${e1?.message}`);
  const { error: e2 } = await admin.rpc('prorrogar_por_cierre', { p_studio_id: studioId, p_cierre_id: id });
  assert.ok(!e2, `prórroga: ${e2?.message}`);
}

test('un cierre solo alarga lo que sigue en vigor cuando empieza', async () => {
  const s = await estudio('FIN_MES');
  const ana = await crearSocia(admin, s.studioId);
  const bea = await crearSocia(admin, s.studioId);
  const antesDelCierre = await conCaducidad(s.studioId, ana, masDias(HOY, 20));
  const llegaAlCierre = await conCaducidad(s.studioId, bea, masDias(HOY, 200));

  await cerrar(s.studioId, masDias(HOY, 200), masDias(HOY, 202));

  assert.deepEqual(await antesDelCierre(), [masDias(HOY, 20), masDias(HOY, 20)], 'caduca antes: el cierre no le quita nada');
  assert.deepEqual(await llegaAlCierre(), [masDias(HOY, 203), masDias(HOY, 203)], 'vigente el primer día: tres días más');
});

test('el botón «Ampliar caducidad» sigue sumando a todo lo vivo, y la firma con fecha no se llama desde el panel', async () => {
  const s = await estudio('FIN_MES');
  const ana = await crearSocia(admin, s.studioId);
  const leer = await conCaducidad(s.studioId, ana, masDias(HOY, 20));
  const { error } = await s.comoPropietaria.rpc('ampliar_caducidades', { p_studio_id: s.studioId, p_socio_ids: [ana], p_dias: 5 });
  assert.ok(!error, error?.message);
  assert.deepEqual(await leer(), [masDias(HOY, 25), masDias(HOY, 25)]);

  const [permisos] = await sql`
    select has_function_privilege('anon', 'public.ampliar_caducidades(text,text[],integer,date)', 'EXECUTE') as anon,
           has_function_privilege('authenticated', 'public.ampliar_caducidades(text,text[],integer,date)', 'EXECUTE') as autenticado`;
  assert.deepEqual([permisos.anon, permisos.autenticado], [false, false]);
});

test('lo que el propio cierre devuelve se alarga aunque caduque antes de que empiece, y nada más', async () => {
  const s = await estudio('FIN_MES');
  const ana = await crearSocia(admin, s.studioId);
  const bea = await crearSocia(admin, s.studioId);
  const dia = masDias(HOY, 30);
  const leerAna = await conCaducidad(s.studioId, ana, masDias(HOY, 20));
  const leerBea = await conCaducidad(s.studioId, bea, masDias(HOY, 20));

  const sesionId = idUnico('ses');
  const inicio = new Date(`${dia}T12:00:00Z`);
  const { error: e1 } = await admin.from('sesiones').insert({
    id: sesionId, studio_id: s.studioId, inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 50 * 60_000).toISOString(),
  });
  assert.ok(!e1, e1?.message);

  // Ana va a esa clase con su recuperación; Bea, con su bono.
  const { data: recup } = await admin.from('recuperaciones').select('id').eq('socio_id', ana).single();
  const { data: bono } = await admin.from('suscripciones').select('id').eq('socio_id', bea).single();
  await admin.from('suscripciones').update({ sesiones_restantes: 4 }).eq('id', bono!.id);
  const resAna = idUnico('res');
  const resBea = idUnico('res');
  const { error: e2 } = await admin.from('reservas').insert([
    { id: resAna, studio_id: s.studioId, sesion_id: sesionId, socio_id: ana, estado: 'CONFIRMADA', bono_consumo_rastreado: false },
    { id: resBea, studio_id: s.studioId, sesion_id: sesionId, socio_id: bea, estado: 'CONFIRMADA', bono_consumo_rastreado: true, bono_suscripcion_id: bono!.id },
  ]);
  assert.ok(!e2, e2?.message);
  const { error: e3 } = await admin.from('recuperaciones').update({ estado: 'USADA', usada_en_reserva_id: resAna }).eq('id', recup!.id);
  assert.ok(!e3, e3?.message);

  // Como `aplicarCierre`: guarda el cierre, cancela sus clases y prorroga.
  const cierreId = idUnico('cierre');
  await admin.from('cierres_estudio').insert({ id: cierreId, studio_id: s.studioId, desde: dia, hasta: masDias(dia, 2) });
  await admin.from('sesiones').update({ cancelada: true, cancelada_motivo: 'cierre_centro' }).eq('id', sesionId);
  const { error: e4 } = await admin.rpc('cancelar_reservas_de_sesion', {
    p_studio_id: s.studioId, p_sesion_id: sesionId, p_motivo: 'estudio_cancela_clase',
  });
  assert.ok(!e4, e4?.message);
  const { data: prorroga, error: e5 } = await admin.rpc('prorrogar_por_cierre', { p_studio_id: s.studioId, p_cierre_id: cierreId });
  assert.ok(!e5, e5?.message);

  // De Ana, la recuperación devuelta se alarga y su bono (no usado en esa clase) no; de Bea, al revés.
  assert.deepEqual(await leerAna(), [masDias(HOY, 20), masDias(HOY, 23)]);
  assert.deepEqual(await leerBea(), [masDias(HOY, 23), masDias(HOY, 20)]);
  const fila = (prorroga as { bonos_prorrogados: number; recuperaciones_prorrogadas: number }[])[0];
  assert.deepEqual([fila.bonos_prorrogados, fila.recuperaciones_prorrogadas], [1, 1]);
});
