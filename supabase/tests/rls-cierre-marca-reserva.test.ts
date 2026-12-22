// Marca `cancelada_motivo = 'cierre_centro'` de las reservas que cancela el cierre del centro (migración 20261221220000).
//
// Contra una base de datos real y con datos ficticios. Lo que protege: el barrido semanal de recuperaciones solo
// compensa las reservas CON esa marca, así que la marca no puede ir a una cancelación que hizo la alumna.
//
// La CARRERA que se prueba: el cierre marca la clase (`sesiones.cancelada = true`, `cancelada_motivo = 'cierre_centro'`),
// avisa a las alumnas y solo después llama a `cancelar_reservas_de_sesion`; son transacciones distintas y
// `cancelar_reserva_plaza` no mira `sesiones.cancelada`. En ese hueco una alumna puede cancelar por su cuenta. Se
// reproduce con las tres operaciones EN ESE ORDEN (la intercalación que dejaba la marca en una cancelación ajena al cierre).
//
// Ver `supabase/tests/rls-invariantes.test.ts` para por qué este fichero vive en `supabase/tests/`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
let contador = 0;
const idUnico = (prefijo: string) => `${prefijo}-marca-${process.pid}-${Date.now()}-${contador++}`;

/** Ventana de 720 h: cualquier clase de los próximos días se cancela «tarde». */
const SIEMPRE_TARDE = 720;

async function conEstudio(prueba: (studio: StudioFixture) => Promise<void>, devuelveRecuperacionTarde = false) {
  const studio = await crearStudioConPropietaria(admin);
  try {
    const { error } = await admin.from('studios').update({
      cancelacion_ventana_horas: SIEMPRE_TARDE, cancelacion_tardia_devuelve_recuperacion: devuelveRecuperacionTarde,
    }).eq('id', studio.studioId);
    assert.ok(!error, `ajustes del estudio: ${error?.message}`);
    await prueba(studio);
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
}

async function montarSesion(studioId: string) {
  const id = idUnico('ses');
  const inicio = new Date(Date.now() + 3 * 86_400_000);
  const { error } = await admin.from('sesiones').insert({
    id, studio_id: studioId, inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 50 * 60_000).toISOString(),
  });
  assert.ok(!error, error?.message);
  return id;
}

async function reservar(studioId: string, sesionId: string, socioId: string, estado = 'CONFIRMADA') {
  const id = idUnico('res');
  const { error } = await admin.from('reservas').insert({
    id, studio_id: studioId, sesion_id: sesionId, socio_id: socioId, estado, bono_consumo_rastreado: false,
  });
  assert.ok(!error, `reserva: ${error?.message}`);
  return id;
}

/** Una recuperación ya USADA en esa reserva (la socia la pagó con ella). */
async function pagarConRecuperacion(studioId: string, socioId: string, reservaId: string) {
  const id = idUnico('rec');
  const { error } = await admin.from('recuperaciones').insert({
    id, studio_id: studioId, socio_id: socioId, motivo: 'test', estado: 'USADA', usada_en_reserva_id: reservaId,
    caduca_el: new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10),
  });
  assert.ok(!error, `recuperación: ${error?.message}`);
  return id;
}

/** Primer paso del cierre: la clase queda marcada (y las reservas siguen activas hasta el segundo). */
async function marcarClaseCerrada(sesionId: string, motivo = 'cierre_centro') {
  const { error } = await admin.from('sesiones').update({ cancelada: true, cancelada_motivo: motivo }).eq('id', sesionId);
  assert.ok(!error, error?.message);
}

/** Segundo paso del cierre. */
function cancelarLasReservas(studioId: string, sesionId: string, motivo = 'estudio_cancela_clase') {
  return admin.rpc('cancelar_reservas_de_sesion', { p_studio_id: studioId, p_sesion_id: sesionId, p_motivo: motivo });
}

interface Fila { reserva_id: string; estado_previo: string; recuperacion_restituida: boolean }

async function reserva(id: string) {
  const { data, error } = await admin.from('reservas').select('estado, cancelada_motivo').eq('id', id).single();
  assert.ok(!error, error?.message);
  return data as { estado: string; cancelada_motivo: string | null };
}

async function recuperacion(id: string) {
  const { data, error } = await admin.from('recuperaciones').select('estado, usada_en_reserva_id').eq('id', id).single();
  assert.ok(!error, error?.message);
  return data as { estado: string; usada_en_reserva_id: string | null };
}

async function restituciones(studioId: string, reservaId: string) {
  const { data, error } = await admin.from('movimientos_derecho').select('id')
    .eq('studio_id', studioId).eq('reserva_id', reservaId).eq('tipo', 'RESTITUCION_RECUPERACION');
  assert.ok(!error, error?.message);
  return data?.length ?? 0;
}

test('CARRERA: la alumna cancela tarde entre «clase marcada» y la llamada del cierre → su reserva NO lleva la marca', async () => {
  await conEstudio(async studio => {
    const ella = await crearSocia(admin, studio.studioId);
    const otra = await crearSocia(admin, studio.studioId);
    const sesion = await montarSesion(studio.studioId);
    const suya = await reservar(studio.studioId, sesion, ella);
    const recSuya = await pagarConRecuperacion(studio.studioId, ella, suya);
    const deLaOtra = await reservar(studio.studioId, sesion, otra);

    // 1) El cierre marca la clase.
    await marcarClaseCerrada(sesion);
    // 2) En el hueco, ella cancela por su cuenta: la política del estudio es que una cancelación TARDÍA consume la
    //    recuperación (no se le devuelve).
    const suyaCancela = await admin.rpc('cancelar_reserva_plaza', {
      p_studio_id: studio.studioId, p_reserva_id: suya, p_socio_id: ella, p_omitir_penalizacion: false,
    });
    assert.ok(!suyaCancela.error, `cancelar_reserva_plaza: ${suyaCancela.error?.message}`);
    // 3) El cierre cancela lo que queda.
    const { data, error } = await cancelarLasReservas(studio.studioId, sesion);
    assert.ok(!error, error?.message);

    // El cierre solo tocó la reserva de la otra: la de ella ya estaba cancelada por ella.
    assert.deepEqual((data as Fila[]).map(f => f.reserva_id), [deLaOtra]);
    assert.deepEqual(await reserva(suya), { estado: 'CANCELADA', cancelada_motivo: null }, 'su cancelación no es del cierre');
    assert.deepEqual(await reserva(deLaOtra), { estado: 'CANCELADA', cancelada_motivo: 'cierre_centro' });
    // Sin recuperación: la que gastó en una cancelación tardía suya sigue gastada, y el cierre no se la restituye.
    assert.deepEqual(await recuperacion(recSuya), { estado: 'USADA', usada_en_reserva_id: suya });
    assert.equal(await restituciones(studio.studioId, suya), 0);
  });
});

test('CIERRE con una sola recuperación: la reserva lleva la marca y la recuperación vuelve UNA vez', async () => {
  await conEstudio(async studio => {
    const socia = await crearSocia(admin, studio.studioId);
    const sesion = await montarSesion(studio.studioId);
    const reservaId = await reservar(studio.studioId, sesion, socia);
    const rec = await pagarConRecuperacion(studio.studioId, socia, reservaId);

    await marcarClaseCerrada(sesion);
    const { data, error } = await cancelarLasReservas(studio.studioId, sesion);
    assert.ok(!error, error?.message);
    const filas = data as Fila[];
    assert.equal(filas.length, 1);
    assert.deepEqual([filas[0].reserva_id, filas[0].estado_previo, filas[0].recuperacion_restituida], [reservaId, 'CONFIRMADA', true]);

    assert.deepEqual(await reserva(reservaId), { estado: 'CANCELADA', cancelada_motivo: 'cierre_centro' });
    assert.deepEqual(await recuperacion(rec), { estado: 'DISPONIBLE', usada_en_reserva_id: null });
    assert.equal(await restituciones(studio.studioId, reservaId), 1, 'el ledger deja la prueba de que el cierre ya la entregó');

    // Repetir el cierre no entrega otra ni cambia nada.
    const segunda = await cancelarLasReservas(studio.studioId, sesion);
    assert.ok(!segunda.error, segunda.error?.message);
    assert.deepEqual(segunda.data, []);
    assert.equal(await restituciones(studio.studioId, reservaId), 1);
    const { data: todas } = await admin.from('recuperaciones').select('id').eq('studio_id', studio.studioId).eq('socio_id', socia);
    assert.equal(todas?.length, 1, 'una sola recuperación, no se crea otra');
  });
});

test('solo la plaza CONFIRMADA de un cierre lleva la marca: ni la lista de espera ni lo pendiente', async () => {
  await conEstudio(async studio => {
    const a = await crearSocia(admin, studio.studioId);
    const b = await crearSocia(admin, studio.studioId);
    const c = await crearSocia(admin, studio.studioId);
    const sesion = await montarSesion(studio.studioId);
    const confirmada = await reservar(studio.studioId, sesion, a);
    const espera = await reservar(studio.studioId, sesion, b, 'LISTA_ESPERA');
    const pendiente = await reservar(studio.studioId, sesion, c, 'PENDIENTE_APROBACION');

    await marcarClaseCerrada(sesion);
    const { error } = await cancelarLasReservas(studio.studioId, sesion);
    assert.ok(!error, error?.message);

    assert.equal((await reserva(confirmada)).cancelada_motivo, 'cierre_centro');
    assert.equal((await reserva(espera)).cancelada_motivo, null, 'la lista de espera nunca ocupó plaza');
    assert.equal((await reserva(pendiente)).cancelada_motivo, null, 'lo pendiente de aprobar tampoco');
    for (const id of [confirmada, espera, pendiente]) assert.equal((await reserva(id)).estado, 'CANCELADA');
  });
});

test('otras cancelaciones del estudio NO ponen la marca: mínimo de asistentes, borrar la clase, clase cancelada a secas', async () => {
  await conEstudio(async studio => {
    const socia = await crearSocia(admin, studio.studioId);

    // Mínimo de asistentes: la clase lleva otro motivo.
    const minimo = await montarSesion(studio.studioId);
    const rMin = await reservar(studio.studioId, minimo, socia);
    await marcarClaseCerrada(minimo, 'minimo_no_alcanzado');
    assert.ok(!(await cancelarLasReservas(studio.studioId, minimo, 'minimo_asistentes')).error);
    assert.equal((await reserva(rMin)).cancelada_motivo, null);

    // La clase sí es del cierre, pero la llamada es otra operación (borrar la clase): no es «la operación de cierre».
    const borrada = await montarSesion(studio.studioId);
    const rBor = await reservar(studio.studioId, borrada, socia);
    await marcarClaseCerrada(borrada);
    assert.ok(!(await cancelarLasReservas(studio.studioId, borrada, 'eliminar_clase')).error);
    assert.equal((await reserva(rBor)).cancelada_motivo, null);

    // Clase cancelada sin motivo (cancelación manual de la clase).
    const sinMotivo = await montarSesion(studio.studioId);
    const rSin = await reservar(studio.studioId, sinMotivo, socia);
    const { error } = await admin.from('sesiones').update({ cancelada: true }).eq('id', sinMotivo);
    assert.ok(!error, error?.message);
    assert.ok(!(await cancelarLasReservas(studio.studioId, sinMotivo)).error);
    assert.equal((await reserva(rSin)).cancelada_motivo, null);
  });
});

test('una reserva cancelada a mano DESPUÉS de cerrar la clase tampoco recibe la marca (ya no hay trigger que la deduzca)', async () => {
  await conEstudio(async studio => {
    const socia = await crearSocia(admin, studio.studioId);
    const sesion = await montarSesion(studio.studioId);
    const reservaId = await reservar(studio.studioId, sesion, socia);
    // Caso de un cierre que se quedó a medias (la llamada falló): la clase está marcada y la reserva sigue activa.
    await marcarClaseCerrada(sesion);
    const { error } = await admin.rpc('cancelar_reserva_plaza', {
      p_studio_id: studio.studioId, p_reserva_id: reservaId, p_socio_id: socia, p_omitir_penalizacion: false,
    });
    assert.ok(!error, error?.message);
    assert.deepEqual(await reserva(reservaId), { estado: 'CANCELADA', cancelada_motivo: null });
  });
});

test('el CHECK admite cierre_centro y sigue rechazando motivos que no existen', async () => {
  await conEstudio(async studio => {
    const socia = await crearSocia(admin, studio.studioId);
    const sesion = await montarSesion(studio.studioId);
    const reservaId = await reservar(studio.studioId, sesion, socia);
    const bueno = await admin.from('reservas').update({ cancelada_motivo: 'cierre_centro' }).eq('id', reservaId);
    assert.ok(!bueno.error, bueno.error?.message);
    const malo = await admin.from('reservas').update({ cancelada_motivo: 'porque_si' }).eq('id', reservaId);
    assert.equal(malo.error?.code, '23514');
  });
});
