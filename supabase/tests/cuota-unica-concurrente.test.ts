// Una única garantía de alta mensual entre la compra online, la Caja y la ficha
// (migr. 20261220200000), contra una base real y con Stripe SIMULADO (ninguna llamada
// sale a Stripe: la «sesión» es una referencia ficticia y el pago lo confirma el test
// llamando a la entrega real, como haría el webhook).
//  · Carrera de cuatro vías (dos compras online, una venta de Caja y un alta de la ficha
//    a la vez): gana UNA; nunca dos cuotas, un solo cobro.
//  · Lo que gana la compra online se entrega una vez aunque el webhook se repita: una
//    cuota, un recibo cobrado, su plaza confirmada y ninguna reserva huérfana.
//  · Reintentos del mismo intento: la misma reserva. Una compra abandonada se suelta y
//    deja de bloquear; mientras está en curso, la ficha no puede cobrar otra cuota.
//  · El bono no entra en la regla (convive con la cuota).
//  · La garantía final al confirmar: ninguna vía, ni service_role, deja dos cuotas.
// Datos ficticios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, sqlLocal, type StudioFixture } from '../../lib/db/rls-test-helpers.ts';
import { asignarPlan } from '../../lib/billing/cortesia-servidor.ts';
import { depsCortesiaSupabase } from '../../lib/billing/cortesia-deps.ts';
import { cicloYCobroDeAlta } from '../../lib/billing/prorrateo.ts';
import { entregarPlanComprado } from '../../lib/billing/entregar-plan-comprado.ts';
import { asignarRefPlaza, recuperarReservasDeCuotaDeSocia, reservarPlazaEtapa } from '../../lib/opening/cupo.ts';
import { leerPresupuesto } from '../../lib/pos/total-esperado.ts';
import { hoyEnEstudio } from '../../lib/utils.ts';

const admin = clienteAdminLocal();
let n = 0;
const sufijo = () => `${process.pid}${Date.now()}${++n}`;

async function conEstudio(prueba: (studio: StudioFixture) => Promise<void>) {
  const studio = await crearStudioConPropietaria(admin);
  try {
    await prueba(studio);
  } finally {
    const ventas = ((await admin.from('ventas_pos').select('id').eq('studio_id', studio.studioId)).data ?? []).map(v => v.id as string);
    if (ventas.length) await admin.from('ventas_pos_lineas').delete().in('venta_id', ventas);
    await admin.from('ventas_pos').delete().eq('studio_id', studio.studioId);
    await admin.from('tarifa_altas_plazas').delete().eq('studio_id', studio.studioId);
    await admin.from('recibos').delete().eq('studio_id', studio.studioId);
    await admin.from('suscripciones').delete().eq('studio_id', studio.studioId);
    await admin.from('planes_tarifa').delete().eq('studio_id', studio.studioId);
    await admin.from('socios').delete().eq('studio_id', studio.studioId);
    await limpiarFixtures(admin, [studio]);
  }
}
const sesion = (studio: StudioFixture) => ({ userId: studio.authUserId, studioId: studio.studioId, rol: 'PROPIETARIO' });

async function plan(studioId: string, tipo: 'MENSUAL' | 'BONO') {
  const id = `plan-cu${sufijo()}`;
  const { error } = await admin.from('planes_tarifa').insert(tipo === 'MENSUAL'
    ? { id, studio_id: studioId, activo: true, nombre: 'Mensual', precio: 60, tipo, periodicidad_meses: 1, matricula: 0 }
    : { id, studio_id: studioId, activo: true, nombre: 'Bono 10', precio: 90, tipo, sesiones: 10, validez_dias: 90, matricula: 0 });
  assert.ok(!error, error?.message);
  return id;
}

function altaFicha(planId: string, tipo: 'MENSUAL' | 'BONO', socio: string) {
  const ahora = new Date().toISOString();
  const hoy = hoyEnEstudio(new Date(ahora));
  const c = cicloYCobroDeAlta(
    { tipo, precio: tipo === 'MENSUAL' ? 60 : 90, sesiones: tipo === 'BONO' ? 10 : null, validezDias: tipo === 'BONO' ? 90 : null, periodicidadMeses: tipo === 'MENSUAL' ? 1 : undefined },
    ahora, hoy, false, 3, null,
  );
  const id = `sus-cu${sufijo()}`;
  return {
    socioId: socio, planId, modo: 'NORMAL',
    suscripcion: { id, fechaInicio: hoy, fechaFin: c.fechaFin, sesionesRestantes: c.sesionesRestantes },
    reciboCuota: c.importe > 0 ? { id: `rec-cu${sufijo()}`, concepto: 'Plan', importe: c.importe, fechaVencimiento: hoy } : null,
    matriculaReciboId: `rec-m-cu${sufijo()}`, cancelar: [] as string[],
  };
}

async function ventaCaja(studio: StudioFixture, socio: string, planId: string) {
  const base = {
    p_studio_id: studio.studioId, p_socio_id: socio, p_lineas: [{ tipo: 'PLAN', referenciaId: planId, cantidad: 1 }],
    p_descuento_tipo: null, p_descuento_valor: null, p_codigo_descuento_id: null, p_metodo_pago: 'TARJETA', p_caja_id: null,
    p_vendido_por: studio.authUserId, p_vendido_por_nombre: 'Prueba', p_efectivo_recibido: null, p_idempotencia_clave: null,
    p_estado_inicial: 'PENDIENTE_PAGO', p_notas: null,
  };
  const pres = await admin.rpc('registrar_venta_pos', { ...base, p_venta_id: `vpos-cu${sufijo()}`, p_solo_calcular: true });
  const p = leerPresupuesto(pres.error?.message ?? '');
  if (!p) return null;
  const id = `vpos-cu${sufijo()}`;
  const r = await admin.rpc('registrar_venta_pos', { ...base, p_venta_id: id, p_total_esperado: p.total, p_solo_calcular: false });
  return r.error ? null : id;
}

const reservar = (studio: StudioFixture, planId: string, clave: string, socio: string) =>
  reservarPlazaEtapa(admin, planId, studio.studioId, clave, new Date(), { socioId: socio });

/** El webhook de Stripe (simulado): la entrega real de lo cobrado, sin efectos de red. */
const entregar = (studio: StudioFixture, planId: string, socio: string, ref: string) => entregarPlanComprado(admin, {
  sessionId: ref, studioId: studio.studioId, planId, socioId: socio, email: null, nombre: null,
  importeCobradoCentimos: 6000, paymentIntentId: null, origenLead: null,
} as Parameters<typeof entregarPlanComprado>[1], {
  notificar: async () => {}, enviarEmail: async () => {}, renovar: async () => ({}),
  sellar: (async () => ({ ok: false })) as never, apuntarCaja: async () => {}, otorgarCreditos: async () => {},
});

async function estado(studioId: string, socio: string) {
  const [s, z] = await Promise.all([
    admin.from('suscripciones').select('id, plan_id, estado, planes_tarifa!inner(tipo)').eq('studio_id', studioId).eq('socio_id', socio),
    admin.from('tarifa_altas_plazas').select('id, estado, suscripcion_id').eq('studio_id', studioId).eq('socio_id', socio),
  ]);
  const cuotas = (s.data ?? []).filter(x => ['ACTIVA', 'PAUSADA'].includes(x.estado as string)
    && (x.planes_tarifa as unknown as { tipo: string }).tipo === 'MENSUAL');
  return { cuotas, plazas: z.data ?? [] };
}

test('carrera de cuatro vías (dos compras online, Caja y ficha a la vez): gana una; la compra online se entrega una vez aunque el webhook se repita', async () => {
  await conEstudio(async studio => {
    const cuota = await plan(studio.studioId, 'MENSUAL');
    const deps = depsCortesiaSupabase(admin);
    const ganadores: string[] = [];
    for (let i = 0; i < 8; i++) {
      const socio = await crearSocia(admin, studio.studioId);
      const claveA = `cs-a-${sufijo()}`, claveB = `cs-b-${sufijo()}`;
      // Cada vuelta da ventaja de salida a una vía distinta (las demás salen 20 ms después), para que ganen todas.
      const espera = (via: number) => new Promise(r => setTimeout(r, via === i % 4 ? 0 : 20));
      const [a, b, caja, ficha] = await Promise.all([
        espera(0).then(() => reservar(studio, cuota, claveA, socio)).then(p => p, e => e as Error),
        espera(1).then(() => reservar(studio, cuota, claveB, socio)).then(p => p, e => e as Error),
        espera(2).then(() => ventaCaja(studio, socio, cuota)),
        espera(3).then(() => asignarPlan(deps, sesion(studio), altaFicha(cuota, 'MENSUAL', socio))),
      ]);
      const gana = [
        a && !(a instanceof Error) ? 'web' : null, b && !(b instanceof Error) ? 'web' : null,
        caja ? 'caja' : null, ficha.status === 200 ? 'ficha' : null,
      ].filter(Boolean) as string[];
      assert.equal(gana.length, 1, `vuelta ${i}: ganan ${gana.join('+') || 'ninguna'} (ficha ${ficha.status} ${JSON.stringify(ficha.body)})`);
      for (const r of [a, b]) if (r instanceof Error) assert.match(r.message, /CUOTA_YA_ACTIVA/, `vuelta ${i}`);
      ganadores.push(gana[0]);

      const e0 = await estado(studio.studioId, socio);
      if (gana[0] === 'web') {
        const plaza = (a && !(a instanceof Error) ? a : b) as { id: string };
        const clave = a && !(a instanceof Error) ? claveA : claveB;
        assert.equal(e0.plazas.length, 1, 'una sola reserva: la perdedora no dejó nada');
        // Stripe simulado: la sesión se liga a la reserva y se paga; el webhook llega dos veces.
        const ref = `cs_test_${n + 1}x${Date.now()}${process.pid}`; n++; // `idsDe` usa los 24 primeros: lo único va delante
        assert.equal(await asignarRefPlaza(admin, plaza.id, ref), true);
        const [r1, r2] = await Promise.all([entregar(studio, cuota, socio, ref), entregar(studio, cuota, socio, ref)]);
        assert.ok(r1.ok || r2.ok, JSON.stringify([r1, r2]));
        assert.ok((await entregar(studio, cuota, socio, ref)).ok, 'un tercer webhook tampoco duplica');
        const e1 = await estado(studio.studioId, socio);
        assert.equal(e1.cuotas.length, 1, 'una cuota');
        const recibos = ((await admin.from('recibos').select('id, estado').eq('suscripcion_id', e1.cuotas[0].id)).data ?? []);
        assert.deepEqual(recibos.map(x => x.estado), ['COBRADO'], 'un solo cobro');
        assert.deepEqual(e1.plazas.map(z => [z.estado, z.suscripcion_id]), [['CONFIRMADA', e1.cuotas[0].id]], 'la reserva queda confirmada, ninguna huérfana');
        // Un reintento del checkout con la misma clave después de pagar: la misma plaza, ninguna nueva.
        assert.equal((await reservar(studio, cuota, clave, socio))?.id, plaza.id);
        assert.equal((await estado(studio.studioId, socio)).plazas.length, 1);
      } else {
        assert.equal(e0.plazas.length, 0, 'ninguna reserva online huérfana');
        assert.ok(e0.cuotas.length <= 1);
      }
    }
    console.log(`[evidencia] carrera de cuatro vías ×8: ganadores ${ganadores.join(',')}; siempre 1; webhook repetido → 1 cuota, 1 recibo COBRADO, plaza CONFIRMADA`);
  });
});

test('reintentos del mismo intento: la misma reserva; en curso bloquea la ficha; abandonada se suelta y deja de bloquear', async () => {
  await conEstudio(async studio => {
    const cuota = await plan(studio.studioId, 'MENSUAL');
    const socio = await crearSocia(admin, studio.studioId);
    const clave = `cs-r-${sufijo()}`;
    const [p1, p2, p3] = await Promise.all([1, 2, 3].map(() => reservar(studio, cuota, clave, socio)));
    assert.ok(p1 && p1.id === p2?.id && p1.id === p3?.id, 'mismo intento, misma reserva');
    assert.equal((await estado(studio.studioId, socio)).plazas.length, 1);

    const deps = depsCortesiaSupabase(admin);
    const enCurso = await asignarPlan(deps, sesion(studio), altaFicha(cuota, 'MENSUAL', socio));
    assert.equal(enCurso.body.codigo, 'CUOTA_EN_CURSO', JSON.stringify(enCurso.body));
    assert.equal(await ventaCaja(studio, socio, cuota), null, 'la Caja tampoco');

    // Abandonada (sin cobro creado y vencida): la recuperación la suelta y ya no bloquea.
    assert.ok(!(await admin.from('tarifa_altas_plazas').update({ expira_en: new Date(Date.now() - 60_000).toISOString() }).eq('id', p1!.id)).error);
    await recuperarReservasDeCuotaDeSocia(admin, studio.studioId, socio);
    assert.deepEqual((await estado(studio.studioId, socio)).plazas.map(z => z.estado), ['LIBERADA']);
    const ahora = await asignarPlan(deps, sesion(studio), altaFicha(cuota, 'MENSUAL', socio));
    assert.equal(ahora.status, 200, JSON.stringify(ahora.body));
    assert.equal((await estado(studio.studioId, socio)).cuotas.length, 1);
    console.log('[evidencia] reintentos: 3 peticiones → 1 reserva; en curso: ficha 409 CUOTA_EN_CURSO y Caja rechazada; abandonada → LIBERADA y la ficha da el alta');
  });
});

test('el bono no entra en la regla: con cuota activa se compra online y se asigna en la ficha sin tocarla', async () => {
  await conEstudio(async studio => {
    const cuota = await plan(studio.studioId, 'MENSUAL');
    const bono = await plan(studio.studioId, 'BONO');
    const socio = await crearSocia(admin, studio.studioId);
    const deps = depsCortesiaSupabase(admin);
    assert.equal((await asignarPlan(deps, sesion(studio), altaFicha(cuota, 'MENSUAL', socio))).status, 200);
    assert.equal(await reservar(studio, bono, `cs-bono-${sufijo()}`, socio), null, 'un bono sin cupo no reserva nada');
    assert.equal((await asignarPlan(deps, sesion(studio), altaFicha(bono, 'BONO', socio))).status, 200);
    const e = await estado(studio.studioId, socio);
    assert.equal(e.cuotas.length, 1);
    assert.equal(e.plazas.length, 0);
  });
});

test('garantía final al confirmar: ni una escritura directa con service_role deja dos cuotas (tampoco a la vez)', async () => {
  await conEstudio(async studio => {
    const cuota = await plan(studio.studioId, 'MENSUAL');
    const socio = await crearSocia(admin, studio.studioId);
    const fila = () => ({ id: `sus-cu${sufijo()}`, studio_id: studio.studioId, socio_id: socio, plan_id: cuota, estado: 'ACTIVA',
      fecha_inicio: hoyEnEstudio(), fecha_fin: hoyEnEstudio(new Date(Date.now() + 25 * 86_400_000)) });
    const [x, y] = await Promise.all([admin.from('suscripciones').insert(fila()), admin.from('suscripciones').insert(fila())]);
    assert.equal([x.error, y.error].filter(e => !e).length, 1, `${x.error?.message} / ${y.error?.message}`);
    assert.match((x.error ?? y.error)!.message, /CUOTA_YA_ACTIVA/);
    const z = await admin.from('suscripciones').insert(fila());
    assert.match(z.error?.message ?? '', /CUOTA_YA_ACTIVA/);
    assert.equal((await estado(studio.studioId, socio)).cuotas.length, 1);
  });
});

test('cobro que la base no puede entregar (ya tenía cuota): queda como recibo COBRADO para revisar, sin cuota extra, sin bucle de reintentos y sin bloquear a la clienta', async () => {
  await conEstudio(async studio => {
    const cuota = await plan(studio.studioId, 'MENSUAL');
    const socio = await crearSocia(admin, studio.studioId);
    const deps = depsCortesiaSupabase(admin);
    // La compra se reservó y se pagó, y entre medias (p. ej. la app anterior, o una invitada cuyo email es de esta
    // ficha) la clienta obtuvo otra cuota sin pasar por la reserva: aquí, una escritura directa.
    const plaza = await reservar(studio, cuota, `cs-dup-${sufijo()}`, socio);
    const ref = `cs_test_${n + 1}d${Date.now()}${process.pid}`; n++;
    assert.equal(await asignarRefPlaza(admin, plaza!.id, ref), true);
    await admin.from('tarifa_altas_plazas').update({ estado: 'LIBERADA' }).eq('id', plaza!.id); // la escritura directa no mira reservas
    assert.ok(!(await admin.from('suscripciones').insert({ id: `sus-cu${sufijo()}`, studio_id: studio.studioId, socio_id: socio, plan_id: cuota,
      estado: 'ACTIVA', fecha_inicio: hoyEnEstudio(), fecha_fin: hoyEnEstudio(new Date(Date.now() + 25 * 86_400_000)) })).error);
    await admin.from('tarifa_altas_plazas').update({ estado: 'RESERVADA' }).eq('id', plaza!.id);

    const r1 = await entregar(studio, cuota, socio, ref);
    const r2 = await entregar(studio, cuota, socio, ref);
    assert.equal(r1.ok, false);
    assert.equal(!r1.ok && r1.motivo, 'cuota-duplicada', JSON.stringify(r1));
    assert.equal(!r2.ok && r2.motivo, 'cuota-duplicada', 'el reintento da lo mismo');
    const e = await estado(studio.studioId, socio);
    assert.equal(e.cuotas.length, 1, 'sin segunda cuota');
    const rec = (await admin.from('recibos').select('estado, suscripcion_id, concepto, importe').eq('studio_id', studio.studioId).eq('socio_id', socio)).data ?? [];
    assert.equal(rec.length, 1, 'un solo recibo del cobro, aunque se reintente');
    assert.equal(rec[0].estado, 'COBRADO');
    assert.equal(rec[0].suscripcion_id, null);
    assert.match(rec[0].concepto as string, /REVISAR/);
    assert.equal(Number(rec[0].importe), 60, 'todo lo cobrado');
    assert.deepEqual(e.plazas.map(z => z.estado), ['LIBERADA'], 'la plaza no queda como compra en curso');
    // La clienta no queda bloqueada: la Caja vende un bono y la ficha ve su cuota (y no «compra en curso»).
    const bono = await plan(studio.studioId, 'BONO');
    assert.equal((await asignarPlan(deps, sesion(studio), altaFicha(bono, 'BONO', socio))).status, 200);
    console.log('[evidencia] cobro no entregable: motivo cuota-duplicada ×2, 1 cuota, 1 recibo COBRADO «REVISAR» sin suscripción, plaza LIBERADA');
  });
});

test('cuotas duplicadas heredadas: renovar, pausar y reanudar siguen funcionando; solo se rechaza ENTRAR en una segunda', async () => {
  const sql = sqlLocal();
  try {
    await conEstudio(async studio => {
      const cuota = await plan(studio.studioId, 'MENSUAL');
      const socio = await crearSocia(admin, studio.studioId);
      const a = `sus-cu${sufijo()}`, b = `sus-cu${sufijo()}`, c = `sus-cu${sufijo()}`;
      const fin = hoyEnEstudio(new Date(Date.now() + 25 * 86_400_000));
      // Un dato heredado de antes de la garantía (se salta los triggers solo en esta conexión local).
      await sql.begin(async tx => {
        await tx`set local session_replication_role = replica`;
        for (const id of [a, b]) {
          await tx`insert into public.suscripciones (id, studio_id, socio_id, plan_id, estado, fecha_inicio, fecha_fin)
                   values (${id}, ${studio.studioId}, ${socio}, ${cuota}, 'ACTIVA', ${hoyEnEstudio()}, ${fin})`;
        }
      });
      const renovar = await admin.from('suscripciones').update({ estado: 'ACTIVA', fecha_fin: hoyEnEstudio(new Date(Date.now() + 55 * 86_400_000)) }).eq('id', a);
      assert.ok(!renovar.error, renovar.error?.message);
      assert.ok(!(await admin.from('suscripciones').update({ estado: 'PAUSADA' }).eq('id', b)).error, 'pausar');
      assert.ok(!(await admin.from('suscripciones').update({ estado: 'ACTIVA' }).eq('id', b)).error, 'reanudar');
      const tercera = await admin.from('suscripciones').insert({ id: c, studio_id: studio.studioId, socio_id: socio, plan_id: cuota,
        estado: 'ACTIVA', fecha_inicio: hoyEnEstudio(), fecha_fin: fin });
      assert.match(tercera.error?.message ?? '', /CUOTA_YA_ACTIVA/);
      assert.ok(!(await admin.from('suscripciones').update({ estado: 'CANCELADA' }).eq('id', b)).error);
      const reactivarOtra = await admin.from('suscripciones').update({ estado: 'ACTIVA' }).eq('id', b);
      assert.match(reactivarOtra.error?.message ?? '', /CUOTA_YA_ACTIVA/, 'volver a entrar con otra activa, no');
    });
  } finally {
    await sql.end();
  }
});
