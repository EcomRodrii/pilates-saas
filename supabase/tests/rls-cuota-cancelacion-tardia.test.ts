// «Si cancela fuera de plazo, pierde la clase» en las cuotas mensuales con tope
// (`planes_tarifa.cancelacion_tardia_gasta_clase` + `reservas.gasta_clase_cuota`), contra una base de datos real.
//
// Lo que se fija: de serie no cambia nada; con el ajuste, la tardía sigue contando para el tope semanal, el de la
// actividad y el mensual; y no se le gasta la clase cuando canceló a tiempo, cuando la cancelación no es suya
// (baja, pausa, plaza retirada, clase cancelada), cuando estaba en lista de espera o cuando la pagó otra cosa.
//
// «Tarde» sin depender del mes en que corra: las clases son de enero de 2028, y solo mientras se cancela se ponen a
// 48 h de ahora, con la ventana del estudio al máximo (720 h: tarde) o a 1 h (a tiempo).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
let contador = 0;
const idUnico = (prefijo: string) => `${prefijo}-tarde-${process.pid}-${Date.now()}-${contador++}`;
const hoy = () => new Date().toISOString().slice(0, 10);
/** Enero de 2028, Madrid en UTC+1. El lunes es el 3: del 3 al 9 es la misma semana. */
const ENE = (dia: number, hora = 12) => new Date(Date.UTC(2028, 0, dia, hora, 0, 0));

const SIEMPRE_TARDE = 720;
const A_TIEMPO = 1;

async function conEstudio(ventana: number, prueba: (c: Ctx) => Promise<void>) {
  const studio: StudioFixture = await crearStudioConPropietaria(admin);
  try {
    const { error } = await admin.from('studios').update({ cancelacion_ventana_horas: ventana }).eq('id', studio.studioId);
    assert.ok(!error, `ventana: ${error?.message}`);
    await prueba(new Ctx(studio.studioId));
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
}

interface PlanOpts { gasta?: boolean; mes?: number; semana?: number; semanaDelTipo?: { tipo: string; limite: number } }

class Ctx {
  readonly studioId: string;
  constructor(studioId: string) { this.studioId = studioId; }

  socia() { return crearSocia(admin, this.studioId); }

  async tipo() {
    const id = idUnico('tc');
    const { error } = await admin.from('tipos_clase').insert({ id, studio_id: this.studioId, nombre: `Tipo ${id}` });
    assert.ok(!error, `tipo de clase: ${error?.message}`);
    return id;
  }

  async cuota(socioId: string, p: PlanOpts) {
    const planId = idUnico('plan');
    const { error } = await admin.from('planes_tarifa').insert({
      id: planId, studio_id: this.studioId, nombre: 'Plan', precio: 10, tipo: 'MENSUAL',
      limite_mensual: p.mes ?? null, limite_semanal: p.semana ?? null,
      ...(p.gasta ? { cancelacion_tardia_gasta_clase: true } : {}),
    });
    assert.ok(!error, `plan: ${error?.message}`);
    if (p.semanaDelTipo) {
      const { error: e } = await admin.from('plan_tipos_clase').insert({
        studio_id: this.studioId, plan_id: planId, tipo_clase_id: p.semanaDelTipo.tipo, limite_semanal: p.semanaDelTipo.limite,
      });
      assert.ok(!e, `plan_tipos_clase: ${e?.message}`);
    }
    const id = idUnico('sus');
    const { error: es } = await admin.from('suscripciones').insert({
      id, studio_id: this.studioId, socio_id: socioId, plan_id: planId, estado: 'ACTIVA', fecha_inicio: hoy(), sesiones_restantes: null,
    });
    assert.ok(!es, `suscripción: ${es?.message}`);
    return id;
  }

  async sesion(dia: number, tipo: string) {
    const id = idUnico('ses');
    const inicio = ENE(dia);
    const { error } = await admin.from('sesiones').insert({
      id, studio_id: this.studioId, tipo_clase_id: tipo, inicio: inicio.toISOString(),
      fin: new Date(inicio.getTime() + 50 * 60_000).toISOString(), aforo_maximo: 10,
    });
    assert.ok(!error, `sesión: ${error?.message}`);
    return id;
  }

  async reserva(sesionId: string, socioId: string, estado = 'CONFIRMADA', extra: Record<string, unknown> = {}) {
    const id = idUnico('res');
    const { error } = await admin.from('reservas').insert({
      id, studio_id: this.studioId, sesion_id: sesionId, socio_id: socioId, estado, bono_consumo_rastreado: true, ...extra,
    });
    assert.ok(!error, `reserva: ${error?.message}`);
    return id;
  }

  async cancelar(reservaId: string, omitirPenalizacion = false) {
    const { data: fila, error: e0 } = await admin.from('reservas').select('sesiones!inner(id, inicio, fin)').eq('id', reservaId).single();
    assert.ok(!e0, `leer la clase: ${e0?.message}`);
    const ses = (fila as unknown as { sesiones: { id: string; inicio: string; fin: string } }).sesiones;
    const pronto = Date.now() + 48 * 3_600_000;
    const { error: e1 } = await admin.from('sesiones').update({
      inicio: new Date(pronto).toISOString(), fin: new Date(pronto + 50 * 60_000).toISOString(),
    }).eq('id', ses.id);
    assert.ok(!e1, `acercar la clase: ${e1?.message}`);
    const { error } = await admin.rpc('cancelar_reserva_plaza', {
      p_studio_id: this.studioId, p_reserva_id: reservaId, p_socio_id: null, p_omitir_penalizacion: omitirPenalizacion,
    });
    assert.ok(!error, `cancelar_reserva_plaza: ${error?.message}`);
    const { error: e2 } = await admin.from('sesiones').update({ inicio: ses.inicio, fin: ses.fin }).eq('id', ses.id);
    assert.ok(!e2, `devolver la clase a su día: ${e2?.message}`);
  }

  /** `null` = puede reservar; si no, el `detalle` con el que se le dice que no. */
  async freno(sesionId: string, socioId: string) {
    const { data, error } = await admin.rpc('evaluar_reserva', {
      p_studio_id: this.studioId, p_sesion_id: sesionId, p_socio_id: socioId, p_opciones: { exigir_entitlement: false },
    });
    assert.ok(!error, `evaluar_reserva: ${error?.message}`);
    const r = data as { puede: boolean; detalle?: string | null };
    return r.puede ? null : r.detalle ?? 'sin detalle';
  }

  async gastada(reservaId: string) {
    const { data, error } = await admin.from('reservas').select('gasta_clase_cuota').eq('id', reservaId).single();
    assert.ok(!error, `leer reserva: ${error?.message}`);
    return (data as { gasta_clase_cuota: boolean }).gasta_clase_cuota;
  }
}

/** Cuota de 2 al mes, con las dos cogidas (días 3 y 10). Devuelve la primera reserva, que es la que se cancela. */
async function mesLleno(c: Ctx, gasta: boolean, extra: Record<string, unknown> = {}) {
  const tipo = await c.tipo();
  const socio = await c.socia();
  await c.cuota(socio, { mes: 2, gasta });
  const s1 = await c.sesion(3, tipo);
  const reserva = await c.reserva(s1, socio, 'CONFIRMADA', extra);
  await c.reserva(await c.sesion(10, tipo), socio);
  return { tipo, socio, reserva, sesion: s1 };
}

test('de serie (ajuste apagado) cancelar tarde devuelve la clase del mes, como hasta ahora', async () => {
  await conEstudio(SIEMPRE_TARDE, async c => {
    const { tipo, socio, reserva } = await mesLleno(c, false);
    await c.cancelar(reserva);
    assert.equal(await c.freno(await c.sesion(17, tipo), socio), null);
  });
});

test('con el ajuste, cancelar tarde gasta la clase del mes: al evaluar y al reservar de verdad', async () => {
  await conEstudio(SIEMPRE_TARDE, async c => {
    const { tipo, socio, reserva } = await mesLleno(c, true);
    await c.cancelar(reserva);
    assert.equal(await c.gastada(reserva), true);
    const otra = await c.sesion(17, tipo);
    assert.equal(await c.freno(otra, socio), 'LIMITE_MENSUAL');
    const { error } = await admin.rpc('reservar_plaza', {
      p_studio_id: c.studioId, p_sesion_id: otra, p_socio_id: socio, p_reserva_id: idUnico('res-real'),
      p_permite_lista_espera: true, p_requiere_aprobacion: false, p_spot_id: null, p_saltar_gate_impago: false,
      p_exigir_entitlement: false, p_suscripcion_id: null,
    });
    assert.ok(error && /\bLIMITE_MENSUAL\b/.test(error.message), `reservar_plaza tenía que rechazar: ${error?.message}`);
  });
});

test('con el ajuste, cancelar a tiempo devuelve la clase', async () => {
  await conEstudio(A_TIEMPO, async c => {
    const { tipo, socio, reserva } = await mesLleno(c, true);
    await c.cancelar(reserva);
    assert.equal(await c.gastada(reserva), false);
    assert.equal(await c.freno(await c.sesion(17, tipo), socio), null);
  });
});

test('una cancelación que no es suya (baja, pausa, plaza retirada: sin penalización) no le gasta la clase', async () => {
  await conEstudio(SIEMPRE_TARDE, async c => {
    const { tipo, socio, reserva } = await mesLleno(c, true);
    await c.cancelar(reserva, true);
    assert.equal(await c.gastada(reserva), false);
    assert.equal(await c.freno(await c.sesion(17, tipo), socio), null);
  });
});

test('cancelada por un UPDATE del sistema (clase cancelada, cierre del centro) no le gasta la clase', async () => {
  await conEstudio(SIEMPRE_TARDE, async c => {
    const { tipo, socio, reserva } = await mesLleno(c, true);
    const { error } = await admin.from('reservas').update({ estado: 'CANCELADA' }).eq('id', reserva);
    assert.ok(!error, error?.message);
    assert.equal(await c.freno(await c.sesion(17, tipo), socio), null);
  });
});

test('si después el estudio cancela la clase entera, se le devuelve', async () => {
  await conEstudio(SIEMPRE_TARDE, async c => {
    const { tipo, socio, reserva, sesion } = await mesLleno(c, true);
    await c.cancelar(reserva);
    const { error } = await admin.from('sesiones').update({ cancelada: true }).eq('id', sesion);
    assert.ok(!error, error?.message);
    assert.equal(await c.freno(await c.sesion(17, tipo), socio), null);
  });
});

test('salirse tarde de la lista de espera no gasta nada: nunca tuvo plaza', async () => {
  await conEstudio(SIEMPRE_TARDE, async c => {
    const tipo = await c.tipo();
    const socio = await c.socia();
    await c.cuota(socio, { mes: 1, gasta: true });
    const reserva = await c.reserva(await c.sesion(3, tipo), socio, 'LISTA_ESPERA', { posicion_espera: 1 });
    await c.cancelar(reserva);
    assert.equal(await c.gastada(reserva), false);
    assert.equal(await c.freno(await c.sesion(17, tipo), socio), null);
  });
});

test('si la reserva la pagó una recuperación, no se le gasta además la clase de la cuota', async () => {
  await conEstudio(SIEMPRE_TARDE, async c => {
    const { socio, reserva } = await mesLleno(c, true);
    const { error } = await admin.from('recuperaciones').insert({
      id: idUnico('rec'), studio_id: c.studioId, socio_id: socio, motivo: 'test', estado: 'USADA', usada_en_reserva_id: reserva,
      caduca_el: new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10),
    });
    assert.ok(!error, error?.message);
    await c.cancelar(reserva);
    assert.equal(await c.gastada(reserva), false);
  });
});

test('si la reserva la pagó un bono, manda la regla del bono', async () => {
  await conEstudio(SIEMPRE_TARDE, async c => {
    const tipo = await c.tipo();
    const socio = await c.socia();
    const sus = await c.cuota(socio, { mes: 2, gasta: true });
    const reserva = await c.reserva(await c.sesion(3, tipo), socio, 'CONFIRMADA', { bono_suscripcion_id: sus });
    await c.cancelar(reserva);
    assert.equal(await c.gastada(reserva), false);
  });
});

test('con tope semanal, la tardía sigue ocupando su semana', async () => {
  await conEstudio(SIEMPRE_TARDE, async c => {
    const tipo = await c.tipo();
    const socio = await c.socia();
    await c.cuota(socio, { semana: 1, gasta: true });
    const reserva = await c.reserva(await c.sesion(3, tipo), socio);
    await c.cancelar(reserva);
    assert.equal(await c.freno(await c.sesion(5, tipo), socio), 'LIMITE_SEMANAL');
    assert.equal(await c.freno(await c.sesion(12, tipo), socio), null, 'la semana siguiente tiene la suya');
  });
});

test('con tope por actividad, la tardía sigue ocupando la de esa actividad', async () => {
  await conEstudio(SIEMPRE_TARDE, async c => {
    const reformer = await c.tipo();
    const socio = await c.socia();
    await c.cuota(socio, { gasta: true, semanaDelTipo: { tipo: reformer, limite: 1 } });
    const reserva = await c.reserva(await c.sesion(3, reformer), socio);
    await c.cancelar(reserva);
    assert.equal(await c.freno(await c.sesion(5, reformer), socio), 'LIMITE_SEMANAL_ACTIVIDAD');
  });
});

test('encender el ajuste no es retroactivo: lo cancelado tarde antes sigue devuelto', async () => {
  await conEstudio(SIEMPRE_TARDE, async c => {
    const { tipo, socio, reserva } = await mesLleno(c, false);
    await c.cancelar(reserva);
    const { error } = await admin.from('planes_tarifa').update({ cancelacion_tardia_gasta_clase: true }).eq('studio_id', c.studioId);
    assert.ok(!error, error?.message);
    assert.equal(await c.freno(await c.sesion(17, tipo), socio), null);
  });
});

test('una clase se gasta una vez: cancelar tarde, volver a apuntarse y cancelar tarde otra vez es una sola', async () => {
  await conEstudio(SIEMPRE_TARDE, async c => {
    const tipo = await c.tipo();
    const socio = await c.socia();
    await c.cuota(socio, { mes: 2, gasta: true });
    const s1 = await c.sesion(3, tipo);
    await c.cancelar(await c.reserva(s1, socio));
    const vuelta = await c.reserva(s1, socio);
    assert.equal(await c.freno(await c.sesion(17, tipo), socio), null, 'con la reserva nueva lleva 1 de 2, no 2');
    await c.cancelar(vuelta);
    assert.equal(await c.gastada(vuelta), true);
    assert.equal(await c.freno(await c.sesion(24, tipo), socio), null, 'dos tardías de la misma clase siguen siendo 1 de 2');
  });
});
