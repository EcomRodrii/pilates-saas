// Festivo → recuperación → canje, de punta a punta contra una base de datos real y con datos ficticios.
//
// Lo que pidió un estudio: que un festivo que él mismo configura no le cueste una clase a su cliente. Esto prueba la
// cadena entera tal y como corre en producción, sin atajos:
//   1. el cierre del centro cancela la clase del martes (`cancelar_reservas_de_sesion`, con su marca `cierre_centro`);
//   2. el barrido semanal REAL (`otorgarRecuperacionesSemanales`, el que llama el cron los lunes) concede la recuperación;
//   3. la clienta la CANJEA en otra clase de la semana siguiente que tenga plaza libre (`evaluar_reserva` y
//      `reservar_plaza`, las mismas RPC de la app), y no entra en una clase llena;
//   4. repetir el barrido no concede otra.
// Y fija a quién NO se le concede: un bono o un plan sin límite semanal.
//
// Solo cubre el CIERRE del centro. Otros motivos de cancelación tienen sus propias reglas y no se prueban aquí.
//
// Ver `supabase/tests/rls-invariantes.test.ts` para por qué este fichero vive en `supabase/tests/`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';
import { otorgarRecuperacionesSemanales } from '../../lib/recuperaciones/otorgar-semanales.ts';

const admin = clienteAdminLocal();
let contador = 0;
const idUnico = (prefijo: string) => `${prefijo}-fes-${process.pid}-${Date.now()}-${contador++}`;
const hoy = () => new Date().toISOString().slice(0, 10);

const DIA = 86_400_000;
/** Lunes 00:00 UTC de la semana que viene: la semana «W» del festivo. La siguiente (W+1) es la del canje. */
function lunesDeW(): number {
  const d = new Date();
  const desdeLunes = (d.getUTCDay() + 6) % 7;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - desdeLunes + 7);
}
/** Mediodía UTC de un día de la semana (0 = lunes) de W o W+1: el mismo día en Madrid en cualquier época del año. */
const diaDe = (semana: 0 | 1, dia: number) => new Date(lunesDeW() + (semana * 7 + dia) * DIA + 12 * 3_600_000);

async function conEstudio(prueba: (studio: StudioFixture) => Promise<void>) {
  const studio = await crearStudioConPropietaria(admin);
  try {
    const { error } = await admin.from('studios').update({
      recuperacion_auto_semanal: true, recuperacion_solo_en_la_semana: false,
    }).eq('id', studio.studioId);
    assert.ok(!error, `ajustes del estudio: ${error?.message}`);
    await prueba(studio);
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
}

async function montarTipo(studioId: string) {
  const id = idUnico('tc');
  const { error } = await admin.from('tipos_clase').insert({ id, studio_id: studioId, nombre: `Tipo ${id}` });
  assert.ok(!error, `tipo de clase: ${error?.message}`);
  return id;
}

async function montarSesion(studioId: string, tipo: string, inicio: Date, aforo: number) {
  const id = idUnico('ses');
  const { error } = await admin.from('sesiones').insert({
    id, studio_id: studioId, tipo_clase_id: tipo, inicio: inicio.toISOString(),
    fin: new Date(inicio.getTime() + 50 * 60_000).toISOString(), aforo_maximo: aforo,
  });
  assert.ok(!error, `sesión: ${error?.message}`);
  return id;
}

async function montarPlanYSuscripcion(
  studioId: string, socioId: string, p: { tipo: 'BONO' | 'MENSUAL'; limiteSemanal?: number | null; sesiones?: number | null },
) {
  const plan = idUnico('plan');
  const { error: e1 } = await admin.from('planes_tarifa').insert({
    id: plan, studio_id: studioId, nombre: `Plan ${p.tipo}`, precio: 10, tipo: p.tipo,
    sesiones: p.sesiones ?? null, limite_semanal: p.limiteSemanal ?? null,
  });
  assert.ok(!e1, `plan: ${e1?.message}`);
  const sus = idUnico('sus');
  const { error: e2 } = await admin.from('suscripciones').insert({
    id: sus, studio_id: studioId, socio_id: socioId, plan_id: plan, estado: 'ACTIVA', fecha_inicio: hoy(),
    sesiones_restantes: p.sesiones ?? null,
  });
  assert.ok(!e2, `suscripción: ${e2?.message}`);
  return sus;
}

async function reservar(studioId: string, sesionId: string, socioId: string) {
  const id = idUnico('res');
  const { error } = await admin.from('reservas').insert({
    id, studio_id: studioId, sesion_id: sesionId, socio_id: socioId, estado: 'CONFIRMADA', bono_consumo_rastreado: false,
  });
  assert.ok(!error, `reserva: ${error?.message}`);
  return id;
}

interface Evaluacion { puede: boolean; codigo: string | null; estado?: string; pagador?: { origen: string; recuperacion_id?: string } | null }

async function evaluar(studioId: string, sesionId: string, socioId: string): Promise<Evaluacion> {
  const { data, error } = await admin.rpc('evaluar_reserva', {
    p_studio_id: studioId, p_sesion_id: sesionId, p_socio_id: socioId, p_opciones: {},
  });
  assert.ok(!error, `evaluar_reserva: ${error?.message}`);
  return data as Evaluacion;
}

async function recuperacionesDe(studioId: string, socioId: string) {
  const { data, error } = await admin.from('recuperaciones')
    .select('id, estado, origen_reserva_id, usada_en_reserva_id, caduca_el, motivo')
    .eq('studio_id', studioId).eq('socio_id', socioId);
  assert.ok(!error, error?.message);
  return (data ?? []) as {
    id: string; estado: string; origen_reserva_id: string | null; usada_en_reserva_id: string | null; caduca_el: string; motivo: string;
  }[];
}

/** El lunes de W+1 por la mañana: el barrido mira la semana que acaba de cerrar (W). */
const LUNES_DEL_BARRIDO = () => new Date(lunesDeW() + 7 * DIA + 6 * 3_600_000);
const sinAvisos = async () => {};

/** Última fecha del mes siguiente, en hora de Madrid (la política de serie del estudio: «al final del mes siguiente»). */
function finDelMesSiguiente(clase: Date): string {
  const desde = new Date(Math.max(Date.now(), clase.getTime()));
  const [y, m] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(desde).split('-').map(Number);
  return new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10);
}

test('festivo: la recuperación aparece, se canjea en otra clase con plaza libre y no se duplica', async () => {
  await conEstudio(async studio => {
    const s = studio.studioId;
    const tipo = await montarTipo(s);
    const ana = await crearSocia(admin, s);   // plan con límite semanal (2): a ella sí
    const bea = await crearSocia(admin, s);   // plan mensual SIN límite semanal: a ella no
    const dina = await crearSocia(admin, s);  // bono: a ella no
    const cris = await crearSocia(admin, s);  // solo ocupa plazas
    await montarPlanYSuscripcion(s, ana, { tipo: 'MENSUAL', limiteSemanal: 2 });
    await montarPlanYSuscripcion(s, bea, { tipo: 'MENSUAL', limiteSemanal: null });
    await montarPlanYSuscripcion(s, dina, { tipo: 'BONO', sesiones: 10 });

    // ── Semana W: el estudio cierra el martes. Ana tenía martes y jueves (su tope es 2): usa el jueves y pierde el martes.
    const martes = await montarSesion(s, tipo, diaDe(0, 1), 10);
    const jueves = await montarSesion(s, tipo, diaDe(0, 3), 10);
    const anaMartes = await reservar(s, martes, ana);
    await reservar(s, jueves, ana);
    await reservar(s, martes, bea);
    await reservar(s, martes, dina);

    // El cierre, en los dos pasos que da la app: marca la clase y cancela sus reservas.
    const cierre = await admin.from('sesiones').update({ cancelada: true, cancelada_motivo: 'cierre_centro' }).eq('id', martes);
    assert.ok(!cierre.error, cierre.error?.message);
    const cancelacion = await admin.rpc('cancelar_reservas_de_sesion', {
      p_studio_id: s, p_sesion_id: martes, p_motivo: 'estudio_cancela_clase',
    });
    assert.ok(!cancelacion.error, cancelacion.error?.message);
    assert.deepEqual(await recuperacionesDe(s, ana), [], 'hasta que no cierra la semana no hay nada');

    // ── 1. El lunes: el barrido real concede UNA recuperación a Ana, y a nadie más.
    const primera = await otorgarRecuperacionesSemanales(LUNES_DEL_BARRIDO(), { admin: admin as never, avisar: sinAvisos });
    assert.ok(!('error' in primera), `barrido: ${'error' in primera ? primera.error : ''}`);
    const deAna = await recuperacionesDe(s, ana);
    assert.equal(deAna.length, 1, 'una clase perdida por el cierre, una recuperación');
    assert.equal(deAna[0].estado, 'DISPONIBLE');
    assert.equal(deAna[0].origen_reserva_id, anaMartes, 'nace de la reserva que quitó el cierre');
    assert.match(deAna[0].motivo, /cerró/);
    // Dura según la política del estudio (de serie, hasta el final del mes siguiente), contado desde la clase perdida
    // porque en esta prueba todavía no ha llegado.
    assert.equal(deAna[0].caduca_el, finDelMesSiguiente(diaDe(0, 1)));
    assert.deepEqual(await recuperacionesDe(s, bea), [], 'plan sin límite semanal: puede volver a reservar cuando quiera');
    assert.deepEqual(await recuperacionesDe(s, dina), [], 'con bono la compensación es la sesión devuelta, no una recuperación');

    // ── 2. El canje, en la semana siguiente: Ana ya tiene SU tope (2 clases) y quiere una tercera.
    const martesW1 = await montarSesion(s, tipo, diaDe(1, 1), 10);
    const miercolesW1 = await montarSesion(s, tipo, diaDe(1, 2), 10);
    await reservar(s, martesW1, ana);
    await reservar(s, miercolesW1, ana);
    const conHueco = await montarSesion(s, tipo, diaDe(1, 3), 2);   // aforo 2, una ocupada: queda una plaza
    const llena = await montarSesion(s, tipo, diaDe(1, 4), 1);      // aforo 1, ocupada: no hay plaza
    await reservar(s, conHueco, cris);
    await reservar(s, llena, cris);

    const enLlena = await evaluar(s, llena, ana);
    assert.notEqual(enLlena.pagador?.origen, 'recuperacion', 'la recuperación no se gasta en una lista de espera');
    assert.notEqual(enLlena.estado, 'CONFIRMADA', 'una clase llena no se confirma con una recuperación');

    const enConHueco = await evaluar(s, conHueco, ana);
    assert.equal(enConHueco.puede, true, `evaluar_reserva: ${enConHueco.codigo}`);
    assert.equal(enConHueco.estado, 'CONFIRMADA');
    assert.equal(enConHueco.pagador?.origen, 'recuperacion');
    assert.equal(enConHueco.pagador?.recuperacion_id, deAna[0].id);

    const reservaId = idUnico('res-canje');
    const { data, error } = await admin.rpc('reservar_plaza', {
      p_studio_id: s, p_sesion_id: conHueco, p_socio_id: ana, p_reserva_id: reservaId,
      p_permite_lista_espera: true, p_requiere_aprobacion: false, p_spot_id: null,
      p_saltar_gate_impago: false, p_exigir_entitlement: true,
    });
    assert.ok(!error, `reservar_plaza: ${error?.message}`);
    assert.equal((data as { estado: string }[])[0].estado, 'CONFIRMADA');
    const tras = await recuperacionesDe(s, ana);
    assert.equal(tras.length, 1);
    assert.deepEqual([tras[0].estado, tras[0].usada_en_reserva_id], ['USADA', reservaId]);

    // ── 3. No se duplica: repetir el barrido (otro reintento del cron, o a mano) no concede otra ni toca la usada.
    for (let i = 0; i < 2; i++) {
      const otra = await otorgarRecuperacionesSemanales(LUNES_DEL_BARRIDO(), { admin: admin as never, avisar: sinAvisos });
      assert.ok(!('error' in otra));
    }
    const final = await recuperacionesDe(s, ana);
    assert.equal(final.length, 1, 'una sola recuperación por la clase perdida');
    assert.deepEqual([final[0].estado, final[0].usada_en_reserva_id], ['USADA', reservaId]);
    assert.deepEqual(await recuperacionesDe(s, bea), []);
    assert.deepEqual(await recuperacionesDe(s, dina), []);
  });
});

test('festivo YA cancelado antes de publicar: el barrido no rellena hacia atrás y el camino manual da exactamente una', async () => {
  await conEstudio(async studio => {
    const s = studio.studioId;
    const tipo = await montarTipo(s);
    const ana = await crearSocia(admin, s);
    await montarPlanYSuscripcion(s, ana, { tipo: 'MENSUAL', limiteSemanal: 2 });

    // Un festivo cancelado ANTES de que existiera la marca: clase cancelada y reserva CANCELADA sin `cancelada_motivo`.
    const martes = await montarSesion(s, tipo, diaDe(0, 1), 10);
    const jueves = await montarSesion(s, tipo, diaDe(0, 3), 10);
    const reservaPerdida = await reservar(s, martes, ana);
    await reservar(s, jueves, ana);
    const c1 = await admin.from('sesiones').update({ cancelada: true, cancelada_motivo: 'cierre_centro' }).eq('id', martes);
    assert.ok(!c1.error, c1.error?.message);
    const c2 = await admin.from('reservas').update({ estado: 'CANCELADA' }).eq('id', reservaPerdida);
    assert.ok(!c2.error, c2.error?.message);

    // Sin marca no hay causa positiva: ni este lunes ni al repetir el barrido se concede nada.
    for (let i = 0; i < 2; i++) {
      const r = await otorgarRecuperacionesSemanales(LUNES_DEL_BARRIDO(), { admin: admin as never, avisar: sinAvisos });
      assert.ok(!('error' in r));
    }
    assert.deepEqual(await recuperacionesDe(s, ana), [], 'no hay relleno retroactivo');

    // El camino manual (ficha → «Dar recuperación» llama a `crear_recuperacion` sin reserva de origen): una por confirmación.
    const manual = await admin.rpc('crear_recuperacion', {
      p_id: idUnico('recup'), p_studio_id: s, p_socio_id: ana, p_origen_reserva_id: null,
      p_motivo: 'Festivo cancelado antes de la actualización', p_caduca_el: null,
    });
    assert.ok(!manual.error, manual.error?.message);
    assert.equal(manual.data, 'CREADA');
    const tras = await recuperacionesDe(s, ana);
    assert.equal(tras.length, 1, 'exactamente una');
    assert.equal(tras[0].estado, 'DISPONIBLE');

    // Y el barrido posterior no le suma otra por esa misma clase.
    const despues = await otorgarRecuperacionesSemanales(LUNES_DEL_BARRIDO(), { admin: admin as never, avisar: sinAvisos });
    assert.ok(!('error' in despues));
    assert.equal((await recuperacionesDe(s, ana)).length, 1, 'el barrido no duplica lo dado a mano');
  });
});
