// Máximo de clases AL MES en las cuotas mensuales (migración 20261204231502), contra una base de datos real.
//
// Decisiones del fundador que fijan estos tests: el mes es el NATURAL en hora de Madrid, una recuperación NO paga lo que
// pasa del tope mensual, y el mensual se combina con el semanal (los dos opcionales). Las cuatro funciones que deciden
// plaza lo miran: `evaluar_reserva` (y por ella `reservar_plaza`), `resolver_reserva_pendiente`,
// `aceptar_oferta_lista_espera` y `promocionar_siguiente_espera`.
//
// Se llama con `admin` (service_role) porque es como la llama la app.
//
// Ver `supabase/tests/rls-invariantes.test.ts` para por qué este fichero vive en `supabase/tests/`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
let contador = 0;
const idUnico = (prefijo: string) => `${prefijo}-mes-${process.pid}-${Date.now()}-${contador++}`;
const hoy = () => new Date().toISOString().slice(0, 10);

/**
 * Meses LEJANOS y fijos (enero y febrero de 2028, con Madrid en UTC+1): ninguna clase cae en el pasado, y el borde de mes
 * se razona sin depender del día en que corra el test. Las clases van en semanas distintas y a mediodía: no se solapan.
 */
const ENE = (dia: number, hora = 12) => new Date(Date.UTC(2028, 0, dia, hora, 0, 0));
const FEB = (dia: number, hora = 12) => new Date(Date.UTC(2028, 1, dia, hora, 0, 0));

async function conEstudio(prueba: (studio: StudioFixture) => Promise<void>) {
  const studio = await crearStudioConPropietaria(admin);
  try {
    await prueba(studio);
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
}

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

  async plan(p: { tipo?: 'MENSUAL' | 'BONO'; limiteMensual?: number | null; limiteSemanal?: number | null }) {
    const id = idUnico('plan');
    const { error } = await admin.from('planes_tarifa').insert({
      id, studio_id: this.studioId, nombre: 'Plan', precio: 10, tipo: p.tipo ?? 'MENSUAL',
      sesiones: p.tipo === 'BONO' ? 5 : null, limite_semanal: p.limiteSemanal ?? null, limite_mensual: p.limiteMensual ?? null,
    });
    assert.ok(!error, `plan: ${error?.message}`);
    return id;
  }

  async sus(socioId: string, planId: string, estado = 'ACTIVA') {
    const id = idUnico('sus');
    const { error } = await admin.from('suscripciones').insert({
      id, studio_id: this.studioId, socio_id: socioId, plan_id: planId, estado, fecha_inicio: hoy(), sesiones_restantes: null,
    });
    assert.ok(!error, `suscripción: ${error?.message}`);
    return id;
  }

  async sesion(inicio: Date, tipo: string, extra: Record<string, unknown> = {}) {
    const id = idUnico('ses');
    const { error } = await admin.from('sesiones').insert({
      id, studio_id: this.studioId, tipo_clase_id: tipo, inicio: inicio.toISOString(),
      fin: new Date(inicio.getTime() + 50 * 60_000).toISOString(), aforo_maximo: 10, ...extra,
    });
    assert.ok(!error, `sesión: ${error?.message}`);
    return id;
  }

  async reserva(sesionId: string, socioId: string, estado: string, extra: Record<string, unknown> = {}) {
    const id = idUnico('res');
    const { error } = await admin.from('reservas').insert({
      id, studio_id: this.studioId, sesion_id: sesionId, socio_id: socioId, estado, bono_consumo_rastreado: true, ...extra,
    });
    assert.ok(!error, `reserva: ${error?.message}`);
    return id;
  }

  async recuperacion(socioId: string) {
    const id = idUnico('rec');
    const caduca = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
    const { error } = await admin.from('recuperaciones').insert({ id, studio_id: this.studioId, socio_id: socioId, motivo: 'test', caduca_el: caduca });
    assert.ok(!error, `recuperación: ${error?.message}`);
    return id;
  }

  async evaluar(sesionId: string, socioId: string) {
    const { data, error } = await admin.rpc('evaluar_reserva', {
      p_studio_id: this.studioId, p_sesion_id: sesionId, p_socio_id: socioId, p_opciones: { exigir_entitlement: false },
    });
    assert.ok(!error, `evaluar_reserva: ${error?.message}`);
    return data as { puede: boolean; codigo: string | null; detalle?: string | null; estado: string | null; pagador?: { origen: string } };
  }

  reservar(sesionId: string, socioId: string) {
    return admin.rpc('reservar_plaza', {
      p_studio_id: this.studioId, p_sesion_id: sesionId, p_socio_id: socioId, p_reserva_id: idUnico('res-real'),
      p_permite_lista_espera: true, p_requiere_aprobacion: false, p_spot_id: null, p_saltar_gate_impago: false,
      p_exigir_entitlement: false, p_suscripcion_id: null,
    });
  }
}

/** Una socia con cuota mensual de máximo `limite` al mes y ya `hechas` clases confirmadas en enero (en semanas distintas). */
async function socioConEneroLleno(c: Ctx, p: { limite: number; hechas: number; limiteSemanal?: number | null; estado?: string }) {
  const tipo = await c.tipo();
  const socio = await c.socia();
  await c.sus(socio, await c.plan({ limiteMensual: p.limite, limiteSemanal: p.limiteSemanal ?? null }));
  const dias = [3, 10, 17, 24];
  for (let i = 0; i < p.hechas; i++) await c.reserva(await c.sesion(ENE(dias[i]), tipo), socio, p.estado ?? 'CONFIRMADA');
  return { tipo, socio };
}

test('en su tope del mes: se rechaza con limite-mensual, y reservar_plaza lanza LIMITE_MENSUAL (paridad)', async () => {
  await conEstudio(async studio => {
    const c = new Ctx(studio.studioId);
    const { tipo, socio } = await socioConEneroLleno(c, { limite: 2, hechas: 2 });
    const tercera = await c.sesion(ENE(26), tipo);
    const ev = await c.evaluar(tercera, socio);
    assert.equal(ev.puede, false);
    assert.equal(ev.codigo, 'limite-mensual');
    assert.equal(ev.detalle, 'LIMITE_MENSUAL');
    const { error } = await c.reservar(tercera, socio);
    assert.ok(error && /\bLIMITE_MENSUAL\b/.test(error.message), `reservar_plaza tenía que rechazar: ${error?.message}`);
    const { data } = await admin.from('reservas').select('id').eq('sesion_id', tercera).eq('socio_id', socio);
    assert.equal((data ?? []).length, 0, 'no puede quedar ninguna reserva escrita');
  });
});

test('con uno de margen entra; y la que cierra el mes es la última que cabe', async () => {
  await conEstudio(async studio => {
    const c = new Ctx(studio.studioId);
    const { tipo, socio } = await socioConEneroLleno(c, { limite: 3, hechas: 2 });
    const tercera = await c.sesion(ENE(26), tipo);
    assert.equal((await c.evaluar(tercera, socio)).puede, true);
    const { error } = await c.reservar(tercera, socio);
    assert.ok(!error, `la tercera cabe: ${error?.message}`);
    const cuarta = await c.sesion(ENE(28), tipo);
    assert.equal((await c.evaluar(cuarta, socio)).codigo, 'limite-mensual');
  });
});

test('⚠️ una recuperación disponible NO paga lo que pasa del tope mensual', async () => {
  await conEstudio(async studio => {
    const c = new Ctx(studio.studioId);
    const { tipo, socio } = await socioConEneroLleno(c, { limite: 2, hechas: 2 });
    const rec = await c.recuperacion(socio);
    const tercera = await c.sesion(ENE(26), tipo);
    const ev = await c.evaluar(tercera, socio);
    assert.equal(ev.puede, false, 'una recuperación no puede abrir el tope mensual');
    assert.equal(ev.codigo, 'limite-mensual');
    const { error } = await c.reservar(tercera, socio);
    assert.ok(error && /\bLIMITE_MENSUAL\b/.test(error.message));
    const { data } = await admin.from('recuperaciones').select('estado').eq('id', rec).single();
    assert.equal((data as { estado: string }).estado, 'DISPONIBLE', 'la recuperación no se ha gastado');
  });
});

test('el mes siguiente tiene su propio cupo, y una clase cancelada o una reserva cancelada no cuentan', async () => {
  await conEstudio(async studio => {
    const c = new Ctx(studio.studioId);
    const { tipo, socio } = await socioConEneroLleno(c, { limite: 2, hechas: 2 });
    assert.equal((await c.evaluar(await c.sesion(FEB(2), tipo), socio)).puede, true, 'febrero es otro mes');
    // Una de enero se cancela (la reserva): vuelve a caber.
    const { data: filas } = await admin.from('reservas').select('id').eq('socio_id', socio).eq('studio_id', studio.studioId).limit(1);
    await admin.from('reservas').update({ estado: 'CANCELADA' }).eq('id', (filas as { id: string }[])[0].id);
    assert.equal((await c.evaluar(await c.sesion(ENE(26), tipo), socio)).puede, true, 'una reserva cancelada libera su hueco');
  });
  await conEstudio(async studio => {
    const c = new Ctx(studio.studioId);
    const tipo = await c.tipo(); const socio = await c.socia();
    await c.sus(socio, await c.plan({ limiteMensual: 1 }));
    const claseCancelada = await c.sesion(ENE(3), tipo);
    await c.reserva(claseCancelada, socio, 'CONFIRMADA');
    // Se cancela DESPUÉS de reservar: una reserva activa ya no entra en una clase cancelada.
    await admin.from('sesiones').update({ cancelada: true }).eq('id', claseCancelada);
    assert.equal((await c.evaluar(await c.sesion(ENE(10), tipo), socio)).puede, true, 'una clase cancelada no gasta el mes');
  });
});

test('asistida y no-show cuentan (sin avisar no se escapa del tope), y las listas de espera y pendientes no', async () => {
  await conEstudio(async studio => {
    const c = new Ctx(studio.studioId);
    const tipo = await c.tipo(); const socio = await c.socia();
    await c.sus(socio, await c.plan({ limiteMensual: 2 }));
    await c.reserva(await c.sesion(ENE(3), tipo), socio, 'NO_ASISTIO');
    await c.reserva(await c.sesion(ENE(10), tipo), socio, 'ASISTIDA');
    assert.equal((await c.evaluar(await c.sesion(ENE(17), tipo), socio)).codigo, 'limite-mensual');
  });
  await conEstudio(async studio => {
    const c = new Ctx(studio.studioId);
    const tipo = await c.tipo(); const socio = await c.socia();
    await c.sus(socio, await c.plan({ limiteMensual: 1 }));
    await c.reserva(await c.sesion(ENE(3), tipo), socio, 'LISTA_ESPERA');
    await c.reserva(await c.sesion(ENE(10), tipo), socio, 'PENDIENTE_APROBACION');
    assert.equal((await c.evaluar(await c.sesion(ENE(17), tipo), socio)).puede, true, 'esperar o estar pendiente no gasta el mes');
  });
});

test('⚠️ el borde del mes es el de Madrid: las 00:30 del día 1 son del mes NUEVO, las 23:30 del último día, del viejo', async () => {
  await conEstudio(async studio => {
    const c = new Ctx(studio.studioId);
    const tipo = await c.tipo(); const socio = await c.socia();
    await c.sus(socio, await c.plan({ limiteMensual: 1 }));
    // 31 de enero a las 23:30 UTC = 1 de febrero a las 00:30 en Madrid (enero es UTC+1): ya es FEBRERO.
    await c.reserva(await c.sesion(new Date(Date.UTC(2028, 0, 31, 23, 30)), tipo), socio, 'CONFIRMADA');
    assert.equal((await c.evaluar(await c.sesion(ENE(10), tipo), socio)).puede, true, 'esa clase no es de enero');
    assert.equal((await c.evaluar(await c.sesion(FEB(10), tipo), socio)).codigo, 'limite-mensual', 'esa clase es de febrero');
    // 31 de enero a las 22:30 UTC = 23:30 en Madrid: sigue siendo enero.
    const otra = await c.socia();
    await c.sus(otra, await c.plan({ limiteMensual: 1 }));
    await c.reserva(await c.sesion(new Date(Date.UTC(2028, 0, 31, 22, 30)), tipo), otra, 'CONFIRMADA');
    assert.equal((await c.evaluar(await c.sesion(ENE(10), tipo), otra)).codigo, 'limite-mensual');
    assert.equal((await c.evaluar(await c.sesion(FEB(10), tipo), otra)).puede, true);
  });
});

test('sin máximo mensual no hay tope; ni una cuota sin plan ni la de otra socia se ven afectadas', async () => {
  await conEstudio(async studio => {
    const c = new Ctx(studio.studioId);
    const tipo = await c.tipo();
    const libre = await c.socia();
    await c.sus(libre, await c.plan({ limiteMensual: null }));
    for (const d of [3, 10, 17, 24]) await c.reserva(await c.sesion(ENE(d), tipo), libre, 'CONFIRMADA');
    assert.equal((await c.evaluar(await c.sesion(ENE(26), tipo), libre)).puede, true, 'sin máximo, sin tope');
    const otra = await c.socia();
    await c.sus(otra, await c.plan({ limiteMensual: 1 }));
    assert.equal((await c.evaluar(await c.sesion(ENE(27), tipo), otra)).puede, true, 'el cupo es de cada socia');
  });
});

test('combinado con el semanal: el semanal lo puede pagar una recuperación, el mensual no', async () => {
  await conEstudio(async studio => {
    const c = new Ctx(studio.studioId);
    const tipo = await c.tipo(); const socio = await c.socia();
    await c.sus(socio, await c.plan({ limiteMensual: 4, limiteSemanal: 1 }));
    // Lunes 3 y miércoles 5 de enero de 2028 son de la MISMA semana ISO.
    await c.reserva(await c.sesion(ENE(3), tipo), socio, 'CONFIRMADA');
    const mismaSemana = await c.sesion(ENE(5), tipo);
    assert.equal((await c.evaluar(mismaSemana, socio)).codigo, 'limite-semanal', 'el semanal sigue funcionando');
    await c.recuperacion(socio);
    const conRec = await c.evaluar(mismaSemana, socio);
    assert.equal(conRec.puede, true);
    assert.equal(conRec.pagador?.origen, 'recuperacion', 'el semanal lo paga una recuperación, como siempre');
  });
  await conEstudio(async studio => {
    const c = new Ctx(studio.studioId);
    const tipo = await c.tipo(); const socio = await c.socia();
    await c.sus(socio, await c.plan({ limiteMensual: 2, limiteSemanal: 1 }));
    await c.reserva(await c.sesion(ENE(3), tipo), socio, 'CONFIRMADA');
    await c.reserva(await c.sesion(ENE(10), tipo), socio, 'CONFIRMADA');
    await c.recuperacion(socio);
    const ev = await c.evaluar(await c.sesion(ENE(17), tipo), socio);
    assert.equal(ev.puede, false);
    assert.equal(ev.codigo, 'limite-mensual', 'con el mes lleno manda el mensual aunque haya recuperación');
  });
});

test('una cuota que ya no está ACTIVA deja de limitar', async () => {
  await conEstudio(async studio => {
    const c = new Ctx(studio.studioId);
    const tipo = await c.tipo(); const socio = await c.socia();
    await c.sus(socio, await c.plan({ limiteMensual: 1 }), 'CANCELADA');
    await c.reserva(await c.sesion(ENE(3), tipo), socio, 'CONFIRMADA');
    assert.equal((await c.evaluar(await c.sesion(ENE(10), tipo), socio)).puede, true);
  });
});

test('aprobar una reserva pendiente respeta el máximo del mes: LIMITE_MENSUAL y SIGUE pendiente', async () => {
  await conEstudio(async studio => {
    const c = new Ctx(studio.studioId);
    const { tipo, socio } = await socioConEneroLleno(c, { limite: 2, hechas: 2 });
    const sesion = await c.sesion(ENE(26), tipo);
    const pendiente = await c.reserva(sesion, socio, 'PENDIENTE_APROBACION');
    const { error } = await admin.rpc('resolver_reserva_pendiente', { p_studio_id: studio.studioId, p_reserva_id: pendiente, p_aprobar: true });
    assert.ok(error && /\bLIMITE_MENSUAL\b/.test(error.message), `tenía que rechazar: ${error?.message}`);
    const { data } = await admin.from('reservas').select('estado').eq('id', pendiente).single();
    assert.equal((data as { estado: string }).estado, 'PENDIENTE_APROBACION', 'la excepción revierte: sigue pendiente');
  });
});

test('aceptar una oferta de la lista de espera con el mes lleno: se cancela con LIMITE_MENSUAL y no se gasta nada', async () => {
  await conEstudio(async studio => {
    const c = new Ctx(studio.studioId);
    const { tipo, socio } = await socioConEneroLleno(c, { limite: 2, hechas: 2 });
    const rec = await c.recuperacion(socio);
    const sesion = await c.sesion(ENE(26), tipo);
    const oferta = await c.reserva(sesion, socio, 'LISTA_ESPERA', { oferta_expira_en: new Date(Date.now() + 3_600_000).toISOString() });
    const { data, error } = await admin.rpc('aceptar_oferta_lista_espera', { p_studio_id: studio.studioId, p_reserva_id: oferta, p_socio_id: socio });
    assert.ok(!error, error?.message);
    assert.equal((data as { estado: string }[])[0].estado, 'LIMITE_MENSUAL');
    const { data: r } = await admin.from('reservas').select('estado').eq('id', oferta).single();
    assert.equal((r as { estado: string }).estado, 'CANCELADA');
    const { data: rc } = await admin.from('recuperaciones').select('estado').eq('id', rec).single();
    assert.equal((rc as { estado: string }).estado, 'DISPONIBLE', 'ninguna recuperación pagó el exceso');
  });
});

test('la base de datos solo admite máximos positivos y solo en cuotas MENSUALES', async () => {
  await conEstudio(async studio => {
    const c = new Ctx(studio.studioId);
    for (const limite of [0, -1]) {
      const { error } = await admin.from('planes_tarifa').insert({
        id: idUnico('plan'), studio_id: studio.studioId, nombre: 'Malo', precio: 10, tipo: 'MENSUAL', limite_mensual: limite,
      });
      assert.ok(error, `limite_mensual = ${limite} tenía que rechazarse`);
    }
    const { error: bono } = await admin.from('planes_tarifa').insert({
      id: idUnico('plan'), studio_id: studio.studioId, nombre: 'Bono con mes', precio: 10, tipo: 'BONO', sesiones: 5, limite_mensual: 3,
    });
    assert.ok(bono, 'un bono no puede llevar máximo al mes');
    await c.plan({ limiteMensual: 4 });
  });
});

test('solo el servidor puede calcularlo: ni la propietaria desde su sesión', async () => {
  await conEstudio(async studio => {
    const { error } = await studio.comoPropietaria.rpc('calcular_excede_limite_mensual', {
      p_studio_id: studio.studioId, p_socio_id: 'x', p_tipo_clase_id: 'y', p_inicio: ENE(10).toISOString(),
    });
    assert.ok(error, 'la propietaria pudo llamar a calcular_excede_limite_mensual desde el navegador');
  });
});

// I-047 (migr. 20261227100000).
test('con plazo para aceptar, a quien tiene el mes lleno no se le ofrece: sigue en la lista y pasa a la siguiente', async () => {
  await conEstudio(async studio => {
    const c = new Ctx(studio.studioId);
    const { tipo, socio } = await socioConEneroLleno(c, { limite: 2, hechas: 2 });
    const otra = await c.socia();
    await c.sus(otra, await c.plan({}));
    const sesion = await c.sesion(ENE(26), tipo);
    const llena = await c.reserva(sesion, socio, 'LISTA_ESPERA');
    const siguiente = await c.reserva(sesion, otra, 'LISTA_ESPERA');
    const { data, error } = await admin.rpc('promocionar_siguiente_espera', { p_studio_id: studio.studioId, p_sesion_id: sesion, p_plazo_minutos: 60 });
    assert.ok(!error, error?.message);
    assert.equal((data as { oferta_socio_id: string }[])[0].oferta_socio_id, otra);
    const { data: filas } = await admin.from('reservas').select('id, estado, oferta_expira_en').in('id', [llena, siguiente]);
    const de = (id: string) => (filas as { id: string; estado: string; oferta_expira_en: string | null }[]).find(f => f.id === id)!;
    assert.equal(de(llena).estado, 'LISTA_ESPERA');
    assert.equal(de(llena).oferta_expira_en, null);
    assert.ok(de(siguiente).oferta_expira_en);
  });
});

// I-043 (migr. 20261227102000).
const coger = async (studioId: string, reserva: string, socio: string, simular: boolean) => {
  const { data, error } = await admin.rpc('coger_plaza_desde_espera', {
    p_studio_id: studioId, p_reserva_id: reserva, p_socio_id: socio, p_simular: simular,
  });
  assert.ok(!error, error?.message);
  return (data as { puede: boolean; paga: string | null }[])[0].puede;
};
const estadoDe = async (id: string) =>
  ((await admin.from('reservas').select('estado').eq('id', id).single()).data as { estado: string }).estado;

test('coger plaza: simular no toca nada; si le toca a otra persona, no sube nadie', async () => {
  await conEstudio(async studio => {
    const c = new Ctx(studio.studioId);
    const tipo = await c.tipo();
    const [primera, segunda] = [await c.socia(), await c.socia()];
    for (const s of [primera, segunda]) await c.sus(s, await c.plan({}));
    const sesion = await c.sesion(ENE(26), tipo);
    const r1 = await c.reserva(sesion, primera, 'LISTA_ESPERA', { creado_en: ENE(1).toISOString() });
    const r2 = await c.reserva(sesion, segunda, 'LISTA_ESPERA', { creado_en: ENE(2).toISOString() });

    assert.equal(await coger(studio.studioId, r2, segunda, false), false);
    assert.equal(await estadoDe(r1), 'LISTA_ESPERA');
    assert.equal(await estadoDe(r2), 'LISTA_ESPERA');

    assert.equal(await coger(studio.studioId, r1, primera, true), true);
    assert.equal(await estadoDe(r1), 'LISTA_ESPERA');
    assert.equal(await coger(studio.studioId, r1, primera, false), true);
    assert.equal(await estadoDe(r1), 'CONFIRMADA');
    assert.equal(await estadoDe(r2), 'LISTA_ESPERA');
  });
});

test('con plazo, la cuota llena no quita la oferta a quien tiene un bono que paga la clase', async () => {
  await conEstudio(async studio => {
    const c = new Ctx(studio.studioId);
    const { tipo, socio } = await socioConEneroLleno(c, { limite: 2, hechas: 2 });
    const bono = await c.sus(socio, await c.plan({ tipo: 'BONO' }));
    const { error: alSaldo } = await admin.from('suscripciones').update({ sesiones_restantes: 3 }).eq('id', bono);
    assert.ok(!alSaldo, alSaldo?.message);
    const sesion = await c.sesion(ENE(26), tipo);
    await c.reserva(sesion, socio, 'LISTA_ESPERA');
    const { data, error } = await admin.rpc('promocionar_siguiente_espera', { p_studio_id: studio.studioId, p_sesion_id: sesion, p_plazo_minutos: 60 });
    assert.ok(!error, error?.message);
    assert.equal((data as { oferta_socio_id: string }[])[0].oferta_socio_id, socio);
  });
});
