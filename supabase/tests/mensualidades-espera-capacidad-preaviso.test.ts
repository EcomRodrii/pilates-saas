// ROOM 58 · baja con preaviso, lista de espera de la cuota y capacidad compartida (migr 20261218130000).
// Todo con datos ficticios y contra el Postgres LOCAL de CI. Las fechas del preaviso se pasan explícitas (`p_hoy`): el
// cómputo no depende del reloj; la zona del estudio es la de `hoy_estudio()` (Europe/Madrid), que es quien la pone por defecto.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barrerEsperaDeCuotas } from '../../lib/cuotas/espera.ts';
import { clienteAdminLocal, crearStudioConPropietaria, crearSocia, limpiarFixtures, type StudioFixture } from '../../lib/db/rls-test-helpers.ts';

// El interruptor de avisos reales va apagado por defecto: estas pruebas lo encienden explícitamente porque sus canales son dobles.
const barrer = (a: Parameters<typeof barrerEsperaDeCuotas>[0], pub: Parameters<typeof barrerEsperaDeCuotas>[1]) => barrerEsperaDeCuotas(a, pub, new Date(), { avisosReales: true, studioId: estudioActual });
// Los ficheros de test corren en paralelo sobre la misma base: cada barrido se limita al estudio de la prueba en curso (las pruebas de un fichero son secuenciales).
let estudioActual = '';
const admin = clienteAdminLocal();
let n = 0;
const id = (p: string) => `${p}-m58-${process.pid}-${Date.now()}-${++n}`;

async function conEstudio<T>(fn: (s: StudioFixture) => Promise<T>): Promise<T> {
  const s = await crearStudioConPropietaria(admin);
  estudioActual = s.studioId;
  try {
    await admin.from('studios').update({ cobro_dia_1_activo: true }).eq('id', s.studioId);
    return await fn(s);
  } finally {
    const q = s.studioId;
    await admin.from('recibos').delete().eq('studio_id', q);
    await admin.from('tarifa_espera').delete().eq('studio_id', q);
    await admin.from('tarifa_altas_plazas').delete().eq('studio_id', q);
    await admin.from('suscripciones').delete().eq('studio_id', q);
    await admin.from('sesiones').delete().eq('studio_id', q);
    await admin.from('salas').delete().eq('studio_id', q);
    await admin.from('tipos_clase').delete().eq('studio_id', q);
    await admin.from('capacidad_cuotas_config').delete().eq('studio_id', q);
    await admin.from('planes_tarifa').delete().eq('studio_id', q);
    await admin.from('socios').delete().eq('studio_id', q);
    await limpiarFixtures(admin, [s]);
  }
}

async function plan(s: StudioFixture, extra: Record<string, unknown> = {}) {
  const pid = id('plan');
  const { error } = await admin.from('planes_tarifa').insert({ id: pid, studio_id: s.studioId, nombre: 'Cuota', precio: 69, tipo: 'MENSUAL', activo: true, ...extra });
  assert.ok(!error, error?.message);
  return pid;
}
async function sus(s: StudioFixture, planId: string, socio: string, ini: string, fin: string, estado = 'ACTIVA') {
  const sid = id('sus');
  const { error } = await admin.from('suscripciones').insert({ id: sid, studio_id: s.studioId, socio_id: socio, plan_id: planId, estado, fecha_inicio: ini, fecha_fin: fin });
  assert.ok(!error, error?.message);
  return sid;
}
const evaluar = async (s: StudioFixture, susId: string, hoy: string) => {
  const { data, error } = await admin.rpc('baja_preaviso_evaluar', { p_studio_id: s.studioId, p_suscripcion_id: susId, p_hoy: hoy });
  assert.ok(!error, error?.message);
  return (data as Record<string, unknown>[])[0];
};

test('preaviso: 7 días exactos entran; un día tarde pasa al siguiente ciclo', async () => {
  await conEstudio(async s => {
    const p = await plan(s, { baja_preaviso_dias: 7 });
    const a = await sus(s, p, await crearSocia(admin, s.studioId), '2027-01-01', '2027-01-31');
    const dentro = await evaluar(s, a, '2027-01-25');
    assert.deepEqual([dentro.en_plazo, dentro.fecha_limite, dentro.siguiente_cobro, dentro.fecha_efectiva, dentro.ultimo_cobro], [true, '2027-01-25', '2027-02-01', '2027-01-31', '2027-01-01']);
    const fuera = await evaluar(s, a, '2027-01-26');
    assert.deepEqual([fuera.en_plazo, fuera.fecha_efectiva, fuera.ultimo_cobro], [false, '2027-02-28', '2027-02-01']);
  });
});

test('preaviso: febrero corto y bisiesto, y mes de 31 días', async () => {
  await conEstudio(async s => {
    const p = await plan(s, { baja_preaviso_dias: 7 });
    const feb = await sus(s, p, await crearSocia(admin, s.studioId), '2027-02-01', '2027-02-28');
    assert.equal((await evaluar(s, feb, '2027-02-22')).en_plazo, true);
    const tarde = await evaluar(s, feb, '2027-02-23');
    assert.deepEqual([tarde.en_plazo, tarde.fecha_efectiva], [false, '2027-03-31']);
    const bis = await sus(s, p, await crearSocia(admin, s.studioId), '2028-02-01', '2028-02-29');
    assert.equal((await evaluar(s, bis, '2028-02-23')).en_plazo, true);
    assert.equal((await evaluar(s, bis, '2028-02-24')).en_plazo, false);
  });
});

test('preaviso: apagado de serie; programar fuera de plazo renueva UNA vez y no se mueve al reintentar', async () => {
  await conEstudio(async s => {
    const sin = await plan(s);
    const a = await sus(s, sin, await crearSocia(admin, s.studioId), '2027-01-01', '2027-01-31');
    assert.equal((await evaluar(s, a, '2027-01-30')).aplica, false);

    const p = await plan(s, { baja_preaviso_dias: 7 });
    const b = await sus(s, p, await crearSocia(admin, s.studioId), '2027-01-01', '2027-01-31');
    const r1 = await admin.rpc('baja_preaviso_programar', { p_studio_id: s.studioId, p_suscripcion_id: b, p_hoy: '2027-01-26' });
    assert.ok(!r1.error, r1.error?.message);
    let f = (await admin.from('suscripciones').select('estado, baja_al_vencer, baja_efectiva_en').eq('id', b).single()).data;
    assert.deepEqual(f, { estado: 'ACTIVA', baja_al_vencer: false, baja_efectiva_en: '2027-02-28' }, 'sigue activa y renovará el cobro que ya no se evita');
    // Reintento «mejor» (otra fecha en plazo): no mueve la baja ya fijada.
    const r2 = await admin.rpc('baja_preaviso_programar', { p_studio_id: s.studioId, p_suscripcion_id: b, p_hoy: '2027-01-20' });
    assert.equal((r2.data as { fecha_efectiva: string }[])[0].fecha_efectiva, '2027-02-28');
    // La renovación (como renovacion-server: nuevo fecha_fin y baja_al_vencer=false) deja la baja marcada: no hay 2ª renovación.
    await admin.from('suscripciones').update({ fecha_fin: '2027-02-28', baja_al_vencer: false }).eq('id', b);
    f = (await admin.from('suscripciones').select('estado, baja_al_vencer, baja_efectiva_en').eq('id', b).single()).data;
    assert.deepEqual(f, { estado: 'ACTIVA', baja_al_vencer: true, baja_efectiva_en: '2027-02-28' });
  });
});

test('lista de espera: sin duplicados, no abre tarifas cerradas, ofrece al primero, un solo aviso, expira, revalida', async () => {
  await conEstudio(async s => {
    const p = await plan(s, { max_altas_activas: 1 });
    const [u1, u2, u3] = [await crearSocia(admin, s.studioId), await crearSocia(admin, s.studioId), await crearSocia(admin, s.studioId)];
    const alta = await sus(s, p, u1, '2027-01-01', '2027-01-31');
    const apuntar = (socio: string) => admin.rpc('tarifa_espera_apuntar', { p_studio_id: s.studioId, p_plan_id: p, p_socio_id: socio });
    const a = await apuntar(u2); const b = await apuntar(u2); await apuntar(u3);
    assert.ok(!a.error, a.error?.message);
    assert.deepEqual([(a.data as { nueva: boolean }[])[0].nueva, (b.data as { nueva: boolean }[])[0].nueva], [true, false]);
    assert.equal((await admin.from('tarifa_espera').select('id').eq('plan_id', p)).data?.length, 2, 'sin duplicados');

    // Cerrada a mano: la baja efectiva NO ofrece ni reabre.
    await admin.from('planes_tarifa').update({ activo: false }).eq('id', p);
    await admin.from('suscripciones').update({ estado: 'CANCELADA' }).eq('id', alta);
    assert.equal((await admin.from('tarifa_espera').select('id').eq('plan_id', p).eq('estado', 'OFRECIDA')).data?.length, 0);
    assert.equal((await admin.from('planes_tarifa').select('activo').eq('id', p).single()).data?.activo, false);

    // Reabierta a mano: se ofrece solo al primero (1 plaza).
    await admin.from('planes_tarifa').update({ activo: true }).eq('id', p);
    const estados = async () => Object.fromEntries(((await admin.from('tarifa_espera').select('socio_id, estado').eq('plan_id', p)).data ?? []).map(r => [r.socio_id as string, r.estado as string]));
    assert.deepEqual(await estados(), { [u2]: 'OFRECIDA', [u3]: 'ESPERANDO' });

    // Aviso: gana uno solo; ya avisada, nunca más.
    const fila = (await admin.from('tarifa_espera').select('id').eq('plan_id', p).eq('socio_id', u2).single()).data!.id as string;
    const claims = await Promise.all([1, 2, 3].map(() => admin.rpc('tarifa_espera_reclamar_aviso', { p_id: fila })));
    assert.equal(claims.filter(c => c.data === true).length, 1, 'tres procesos a la vez: un aviso');
    await admin.rpc('tarifa_espera_marcar_avisada', { p_id: fila });
    assert.equal((await admin.rpc('tarifa_espera_reclamar_aviso', { p_id: fila })).data, false);

    // Caduca la oferta: pasa a la siguiente; repetir no duplica.
    await admin.from('tarifa_espera').update({ oferta_expira_en: new Date(Date.now() - 60_000).toISOString() }).eq('id', fila);
    await admin.rpc('tarifa_espera_ofrecer', { p_studio_id: s.studioId, p_plan_id: p });
    assert.deepEqual(await estados(), { [u2]: 'EXPIRADA', [u3]: 'OFRECIDA' });
    const otra = await admin.rpc('tarifa_espera_ofrecer', { p_studio_id: s.studioId, p_plan_id: p });
    assert.equal((otra.data as unknown[]).length, 0);

    // Revalida al comprar: otra persona se llevó el hueco.
    const v1 = await admin.rpc('tarifa_espera_validar_compra', { p_studio_id: s.studioId, p_plan_id: p, p_socio_id: u3 });
    assert.equal((v1.data as { ok: boolean }[])[0].ok, true);
    await sus(s, p, await crearSocia(admin, s.studioId), '2027-01-01', '2027-01-31');
    const v2 = await admin.rpc('tarifa_espera_validar_compra', { p_studio_id: s.studioId, p_plan_id: p, p_socio_id: u3 });
    assert.deepEqual([(v2.data as { ok: boolean }[])[0].ok, (v2.data as { motivo: string }[])[0].motivo], [false, 'YA_NO_HAY_PLAZA']);
    assert.equal((await estados())[u3], 'ESPERANDO');

    // Si acaba comprando por cualquier vía, sale de la cola.
    const compra = await sus(s, p, u3, '2027-01-01', '2027-01-31');
    assert.equal((await estados())[u3], 'COMPRADA');
    assert.equal((await admin.from('tarifa_espera').select('suscripcion_id').eq('plan_id', p).eq('socio_id', u3).single()).data?.suscripcion_id, compra);
  });
});

test('capacidad compartida: Mix 4 (2 Reformer + 2 Yoga/Fuerza) y Fusión 4 compiten; dos ventas a la vez no pasan el límite', async () => {
  await conEstudio(async s => {
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
    const [y, m] = hoy.split('-').map(Number);
    const dia1 = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10); // día 1 del mes siguiente (ventana 2)
    const tipos = { ref: id('t-ref'), yoga: id('t-yoga'), fuerza: id('t-fuerza') };
    for (const [k, t] of Object.entries(tipos)) {
      assert.ok(!(await admin.from('tipos_clase').insert({ id: t, studio_id: s.studioId, nombre: k })).error);
    }
    // Una sala por actividad y día: sin solapes. Cada ventana (periodo del alta y su renovación) lleva 2 sesiones de aforo 2 de cada tipo.
    let h = 8;
    for (const dia of [hoy, dia1]) for (const t of Object.values(tipos)) for (let i = 0; i < 2; i++) {
      const sala = id('sala');
      assert.ok(!(await admin.from('salas').insert({ id: sala, studio_id: s.studioId, nombre: sala, capacidad: 2 })).error);
      const ini = `${dia}T${String(h++ % 12 + 8).padStart(2, '0')}:00:00Z`;
      const fin = `${dia}T${String(h % 12 + 8).padStart(2, '0')}:30:00Z`;
      const r = await admin.from('sesiones').insert({ id: id('ses'), studio_id: s.studioId, tipo_clase_id: t, sala_id: sala, inicio: ini, fin: ini.replace(/:00:00Z$/, ':45:00Z'), aforo_maximo: 2 });
      assert.ok(!r.error, `${r.error?.message} ${fin}`);
    }
    assert.ok(!(await admin.from('capacidad_cuotas_config').insert({ studio_id: s.studioId, margen_plazas_por_clase: 1 })).error);
    const mix = await plan(s, { controla_capacidad: true, reparto_sesiones: [{ id: 'g1', sesiones: 2, tipos: [tipos.ref] }, { id: 'g2', sesiones: 2, tipos: [tipos.yoga, tipos.fuerza] }] });
    const fus = await plan(s, { controla_capacidad: true, reparto_sesiones: [{ id: 'g1', sesiones: 2, tipos: [tipos.yoga] }, { id: 'g2', sesiones: 2, tipos: [tipos.fuerza] }] });
    const reservar = (p: string, clave: string) => admin.rpc('tarifa_altas_reservar', { p_plan_id: p, p_studio_id: s.studioId, p_clave: clave, p_expira_en: new Date(Date.now() + 31 * 60_000).toISOString() });

    // Oferta con margen 1: 2 plazas por actividad y ventana → Mix cabe UNA vez (2 Reformer = toda la oferta).
    const dos = await Promise.all([reservar(mix, id('a')), reservar(mix, id('b'))]);
    assert.equal(dos.filter(r => !r.error).length, 1, 'dos ventas a la vez: solo una pasa');
    assert.match(dos.find(r => r.error)?.error?.message ?? '', /CAPACIDAD_LLENA/);
    assert.equal((await admin.from('tarifa_altas_plazas').select('id').eq('studio_id', s.studioId).eq('estado', 'RESERVADA')).data?.length, 1);

    // Fusión (2 Yoga + 2 Fuerza): Yoga/Fuerza ya tienen 2 créditos flexibles del Mix → {Yoga,Fuerza} pide 6 y hay 4.
    const f = await reservar(fus, id('c'));
    assert.match(f.error?.message ?? '', /CAPACIDAD_LLENA/);

    // El motivo es legible y se puede verificar con la misma función.
    const d = await admin.rpc('tarifa_disponibilidad', { p_studio_id: s.studioId, p_plan_id: fus });
    const fila = (d.data as { completa: boolean; motivo: string }[])[0];
    assert.equal(fila.completa, true);
    assert.match(fila.motivo, /hacen falta \d+ sesiones y hay \d+ plazas/);

    // Cambio de capacidad: más aforo en los Reformer (3 plazas libres por clase en cada periodo) y la segunda Mix cabe.
    await admin.from('sesiones').update({ aforo_maximo: 4 }).eq('studio_id', s.studioId).eq('tipo_clase_id', tipos.ref);
    const segunda = await reservar(mix, id('e'));
    assert.ok(!segunda.error, `más aforo reabre la venta: ${segunda.error?.message}`);
    await admin.rpc('tarifa_altas_liberar', { p_id: segunda.data });

    // Soltar la reserva del Mix reabre la Fusión.
    const viva = (await admin.from('tarifa_altas_plazas').select('id').eq('studio_id', s.studioId).eq('estado', 'RESERVADA').single()).data!.id as string;
    await admin.rpc('tarifa_altas_liberar', { p_id: viva });
    assert.ok(!(await reservar(fus, id('d'))).error);
  });
});

test('aviso de espera de extremo a extremo (publicador SIMULADO): 1 aviso a la primera, ni repite ni salta; caduca y avisa a la siguiente', async () => {
  await conEstudio(async s => {
    const q = s.studioId;
    const p = await plan(s, { max_altas_activas: 1 });
    const [u1, u2, u3] = [await crearSocia(admin, q), await crearSocia(admin, q), await crearSocia(admin, q)];
    const alta = await sus(s, p, u1, '2027-01-01', '2027-01-31');
    for (const u of [u2, u3]) assert.ok(!(await admin.rpc('tarifa_espera_apuntar', { p_studio_id: q, p_plan_id: p, p_socio_id: u })).error);
    // Publicador de mentira: solo anota; no hay correo, push ni destinatario real.
    const salida: { type: string; studioId: string; dedupKey: string; socioId: unknown; resourceId: string }[] = [];
    const publicar = async (e: { type: string; studioId: string; data: Record<string, unknown>; resource: { type: string; id: string }; dedupKey: string }) => {
      salida.push({ type: e.type, studioId: e.studioId, dedupKey: e.dedupKey, socioId: e.data.socioId, resourceId: e.resource.id });
    };
    const mios = () => salida.filter(x => x.studioId === q);

    // Sin plaza libre: el barrido no ofrece ni avisa.
    await barrer(admin, publicar);
    assert.equal(mios().length, 0, 'tarifa llena: nadie recibe aviso');

    // Se libera la plaza: aviso a la PRIMERA (u2) y solo a ella.
    await admin.from('suscripciones').update({ estado: 'CANCELADA' }).eq('id', alta);
    await barrer(admin, publicar);
    assert.equal(mios().length, 1);
    assert.equal(mios()[0].type, 'cuota.espera_plaza');
    assert.equal(mios()[0].socioId, u2);
    const f2 = (await admin.from('tarifa_espera').select('id, oferta_n, estado, avisada_en').eq('plan_id', p).eq('socio_id', u2).single()).data!;
    assert.equal(f2.estado, 'OFRECIDA');
    assert.ok(f2.avisada_en);
    assert.equal(mios()[0].dedupKey, `cuota-espera:${f2.id}:${f2.oferta_n}`);
    assert.equal((await admin.from('tarifa_espera').select('estado').eq('plan_id', p).eq('socio_id', u3).single()).data?.estado, 'ESPERANDO');

    // Reintento/solape: otro barrido no repite el aviso.
    await barrer(admin, publicar);
    await Promise.all([barrer(admin, publicar), barrer(admin, publicar)]);
    assert.equal(mios().length, 1, 'ningún barrido repetido duplica el aviso');
    // La oferta no reserva plaza: la tarifa sigue sin plazas ocupadas.
    assert.equal((await admin.from('tarifa_altas_plazas').select('id').eq('studio_id', q).eq('estado', 'RESERVADA')).data?.length, 0);

    // u2 no compra y la oferta caduca: pasa a u3, con su propio aviso (clave distinta).
    await admin.from('tarifa_espera').update({ oferta_expira_en: new Date(Date.now() - 60_000).toISOString() }).eq('id', f2.id);
    await barrer(admin, publicar);
    assert.equal(mios().length, 2);
    assert.equal(mios()[1].socioId, u3);
    assert.notEqual(mios()[1].dedupKey, mios()[0].dedupKey);
    assert.equal((await admin.from('tarifa_espera').select('estado').eq('id', f2.id).single()).data?.estado, 'EXPIRADA');
  });
});

test('preaviso: la renovación real puede caer en otra fecha que la de SQL (día 31, periodicidad larga) y la baja sigue cumpliéndose', async () => {
  await conEstudio(async s => {
    const p = await plan(s, { baja_preaviso_dias: 7 });
    const b = await sus(s, p, await crearSocia(admin, s.studioId), '2027-01-01', '2027-01-31');
    assert.ok(!(await admin.rpc('baja_preaviso_programar', { p_studio_id: s.studioId, p_suscripcion_id: b, p_hoy: '2027-01-26' })).error);
    // La renovación de TypeScript deja una fecha distinta (03/03) de la que calculó SQL (28/02): aun así es la renovación inevitable.
    await admin.from('suscripciones').update({ fecha_fin: '2027-03-03', baja_al_vencer: false }).eq('id', b);
    let f = (await admin.from('suscripciones').select('baja_al_vencer, baja_efectiva_en').eq('id', b).single()).data;
    assert.deepEqual(f, { baja_al_vencer: true, baja_efectiva_en: '2027-03-03' }, 'la baja no se borra y no hay otra renovación');
    // Una renovación voluntaria POSTERIOR a la fecha de baja (la fila ya estaba en ella) sí deja sin efecto la baja.
    await admin.from('suscripciones').update({ fecha_fin: '2027-04-03', baja_al_vencer: false }).eq('id', b);
    f = (await admin.from('suscripciones').select('baja_al_vencer, baja_efectiva_en').eq('id', b).single()).data;
    assert.deepEqual(f, { baja_al_vencer: false, baja_efectiva_en: null });
  });
});

// Alta prorrateada de una cuota de 69 € (Mix 4, cobro día 1) el 18/01/2027: 31,16 € por 18–31/01 y 69 € el 01/02
// (`lib/cuotas/room58-aceptacion.test.ts`). El primer periodo NO empieza el día 1: el último cobro hecho es el del 18/01.
test('preaviso de 7 días sobre el alta del 18/01/2027: en plazo hasta el 25/01 y el último cobro es el del 18/01; fuera de plazo, el del 01/02', async () => {
  await conEstudio(async s => {
    const p = await plan(s, { baja_preaviso_dias: 7 });
    const a = await sus(s, p, await crearSocia(admin, s.studioId), '2027-01-18', '2027-01-31');
    const dentro = await evaluar(s, a, '2027-01-25');
    assert.deepEqual(
      [dentro.en_plazo, dentro.fecha_limite, dentro.siguiente_cobro, dentro.fecha_efectiva, dentro.ultimo_cobro],
      [true, '2027-01-25', '2027-02-01', '2027-01-31', '2027-01-18'],
      'el último cobro de un alta a mitad de mes es el de la fecha del alta, no el día 1 del mes',
    );
    const fuera = await evaluar(s, a, '2027-01-26');
    assert.deepEqual([fuera.en_plazo, fuera.fecha_efectiva, fuera.ultimo_cobro], [false, '2027-02-28', '2027-02-01']);
  });
});

// El último cobro sale de la evidencia de cobro del periodo (recibo COBRADO), no del día 1 del mes.
async function cobro(s: StudioFixture, socio: string, susId: string, prefijo: string, importe: number, fecha: string, estado = 'COBRADO') {
  const { error } = await admin.from('recibos').insert({
    id: id(prefijo), studio_id: s.studioId, socio_id: socio, suscripcion_id: susId, concepto: 'Cuota ficticia', importe,
    estado, fecha_vencimiento: fecha, fecha_cobro: estado === 'COBRADO' ? fecha : null,
  });
  assert.ok(!error, error?.message);
}
const resumen = (r: Record<string, unknown>) => [r.en_plazo, r.fecha_efectiva, r.ultimo_cobro];

test('apertura (alta 18/01/2027, prorrata 31,16 €): con recibo cobrado el 18/01, en plazo el último cobro es el 18/01; fuera de plazo, el 01/02', async () => {
  await conEstudio(async s => {
    const p = await plan(s, { baja_preaviso_dias: 7 });
    const socio = await crearSocia(admin, s.studioId);
    const a = await sus(s, p, socio, '2027-01-18', '2027-01-31');
    await cobro(s, socio, a, 'rec-prorrateo', 31.16, '2027-01-18');
    assert.deepEqual(resumen(await evaluar(s, a, '2027-01-25')), [true, '2027-01-31', '2027-01-18']);
    assert.deepEqual(resumen(await evaluar(s, a, '2027-01-26')), [false, '2027-02-28', '2027-02-01']);
  });
});

test('mensualidad normal (01/01–31/01, 69 €): el último cobro es el del 01/01 en plazo y el del 01/02 fuera de plazo; un cobro tardío (03/01) manda sobre el día 1', async () => {
  await conEstudio(async s => {
    const p = await plan(s, { baja_preaviso_dias: 7 });
    const socio = await crearSocia(admin, s.studioId);
    const a = await sus(s, p, socio, '2027-01-01', '2027-01-31');
    await cobro(s, socio, a, 'rec-cuota', 69, '2027-01-01');
    assert.deepEqual(resumen(await evaluar(s, a, '2027-01-25')), [true, '2027-01-31', '2027-01-01']);
    assert.deepEqual(resumen(await evaluar(s, a, '2027-01-26')), [false, '2027-02-28', '2027-02-01']);
    const socio2 = await crearSocia(admin, s.studioId);
    const b = await sus(s, p, socio2, '2027-01-01', '2027-01-31');
    await cobro(s, socio2, b, 'rec-cuota', 69, '2027-01-03');
    assert.equal((await evaluar(s, b, '2027-01-25')).ultimo_cobro, '2027-01-03');
  });
});

test('el último cobro ignora penalizaciones y recibos no cobrados de la misma suscripción', async () => {
  await conEstudio(async s => {
    const p = await plan(s, { baja_preaviso_dias: 7 });
    const socio = await crearSocia(admin, s.studioId);
    const a = await sus(s, p, socio, '2027-01-18', '2027-01-31');
    await cobro(s, socio, a, 'rec-prorrateo', 31.16, '2027-01-18');
    await cobro(s, socio, a, 'rec-penaliz', 5, '2027-01-24');
    await cobro(s, socio, a, 'rec-cuota', 69, '2027-01-28', 'PENDIENTE');
    assert.equal((await evaluar(s, a, '2027-01-25')).ultimo_cobro, '2027-01-18');
  });
});
