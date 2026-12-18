// ROOM 58 · caso SINTÉTICO de capacidad compartida: Pilates Fuerza 4/8, Fusión 4 y Mix 4 sobre las mismas plazas reales,
// con plazas fijas y margen para recuperaciones/sueltas. Datos 100 % ficticios, Postgres LOCAL de CI, sin Stripe ni avisos.
//
// Qué demuestra cada parte (la leyenda completa va en el PR):
//   CÁLCULO   → `capacidad_ventana` / `capacidad_comprobar` / `tarifa_disponibilidad`: solo leen y explican.
//   BLOQUEA   → `tarifa_altas_reservar` (candado de estudio + comprobación): dos altas a la vez no pasan el límite.
//   SIMULADO  → el aviso de la espera: aquí solo se prueba quién lo recibe y que NO reserva plaza; no sale ningún mensaje.
// Se vigila el reparto de OFERTA con el calendario de la RENOVACIÓN (mes siguiente, completo, sin prorrateo): la ventana del
// alta lleva oferta de sobra para que el resultado no dependa del día del mes en que corra el CI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearStudioConPropietaria, crearSocia, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
let n = 0;
const id = (p: string) => `${p}-cs-${process.pid}-${Date.now()}-${++n}`;

/** Instante cuya hora LOCAL de Madrid es `hh:00` el día `dia` (valida el desfase de verano/invierno). */
function madrid(dia: string, hh: number): string {
  for (const off of ['+01:00', '+02:00']) {
    const d = new Date(`${dia}T${String(hh).padStart(2, '0')}:00:00${off}`);
    const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', hour: '2-digit', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
    const g = (t: string) => p.find(x => x.type === t)!.value;
    if (`${g('year')}-${g('month')}-${g('day')}` === dia && Number(g('hour')) === hh) return d.toISOString();
  }
  throw new Error(`hora local inexistente ${dia} ${hh}`);
}
const sumaDias = (dia: string, k: number) => new Date(new Date(`${dia}T12:00:00Z`).getTime() + k * 86_400_000).toISOString().slice(0, 10);
const dow = (dia: string) => new Date(`${dia}T12:00:00Z`).getUTCDay();

test('capacidad sintética: Fuerza 4/8, Fusión 4 y Mix 4 con plazas fijas y margen; carrera por la última plaza; aviso de la espera sin reserva', async () => {
  const s = await crearStudioConPropietaria(admin);
  const q = s.studioId;
  try {
    await admin.from('studios').update({ cobro_dia_1_activo: true }).eq('id', q);
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
    const [y, m] = hoy.split('-').map(Number);
    const dia1 = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10); // día 1 del mes siguiente = ventana de la renovación
    const d2 = sumaDias(dia1, 1), d3 = sumaDias(dia1, 2);
    const T = { ref: id('t-ref'), yoga: id('t-yoga'), fuerza: id('t-fuerza') };
    const nombre = { ref: 'Reformer', yoga: 'Yoga', fuerza: 'Pilates Fuerza' };
    for (const k of ['ref', 'yoga', 'fuerza'] as const) {
      assert.ok(!(await admin.from('tipos_clase').insert({ id: T[k], studio_id: q, nombre: nombre[k] })).error);
    }
    const sala = async () => {
      const sid = id('sala');
      assert.ok(!(await admin.from('salas').insert({ id: sid, studio_id: q, nombre: sid, capacidad: 20 })).error);
      return sid;
    };
    const sesion = async (tipo: string, dia: string, hh: number, aforo: number) => {
      const sl = await sala();
      const inicio = madrid(dia, hh);
      const r = await admin.from('sesiones').insert({ id: id('ses'), studio_id: q, tipo_clase_id: tipo, sala_id: sl, inicio, fin: new Date(Date.parse(inicio) + 45 * 60_000).toISOString(), aforo_maximo: aforo });
      assert.ok(!r.error, r.error?.message);
      return { sala: sl, dia, hh };
    };
    // Ventana del alta (hoy → fin de mes): oferta de sobra, para que mande la renovación.
    for (const t of Object.values(T)) { await sesion(t, hoy, 8, 20); await sesion(t, hoy, 10, 20); }
    // Renovación (mes siguiente): Fuerza 4 clases aforo 3, Reformer 3 aforo 3, Yoga 3 aforo 3.
    const f1 = await sesion(T.fuerza, dia1, 10, 3); const f2 = await sesion(T.fuerza, d2, 10, 3);
    await sesion(T.fuerza, d3, 10, 3); await sesion(T.fuerza, dia1, 11, 3);
    const r1 = await sesion(T.ref, dia1, 12, 3); const r2 = await sesion(T.ref, d2, 12, 3); await sesion(T.ref, d3, 12, 3);
    for (const d of [dia1, d2, d3]) await sesion(T.yoga, d, 14, 3);
    // Plazas fijas: 2 en Fuerza y 2 en Reformer (cada una ocupa una plaza de SU sesión).
    const socias = [] as string[];
    for (let i = 0; i < 4; i++) socias.push(await crearSocia(admin, q));
    const fija = async (socio: string, c: { sala: string; dia: string; hh: number }, tipo: string) => {
      const pid = id('pf');
      const r = await admin.from('plazas_fijas').insert({ id: pid, studio_id: q, socio_id: socio, dia_semana: dow(c.dia), hora_inicio: `${String(c.hh).padStart(2, '0')}:00:00`, sala_id: c.sala, tipo_clase_id: tipo, vigencia_desde: '2020-01-01', estado: 'ACTIVA' });
      assert.ok(!r.error, r.error?.message);
      return pid;
    };
    const pf1 = await fija(socias[0], f1, T.fuerza); await fija(socias[1], f2, T.fuerza);
    await fija(socias[2], r1, T.ref); await fija(socias[3], r2, T.ref);
    assert.ok(!(await admin.from('capacidad_cuotas_config').insert({ studio_id: q, margen_plazas_por_clase: 1 })).error);

    const nuevaTarifa = async (nom: string, reparto: unknown) => {
      const pid = id('plan');
      const r = await admin.from('planes_tarifa').insert({ id: pid, studio_id: q, nombre: nom, precio: 69, tipo: 'MENSUAL', activo: true, controla_capacidad: true, reparto_sesiones: reparto });
      assert.ok(!r.error, r.error?.message);
      return pid;
    };
    const fue4 = await nuevaTarifa('Pilates Fuerza 4', [{ id: 'g1', sesiones: 4, tipos: [T.fuerza] }]);
    const fue8 = await nuevaTarifa('Pilates Fuerza 8', [{ id: 'g1', sesiones: 8, tipos: [T.fuerza] }]);
    const fus4 = await nuevaTarifa('Fusión 4', [{ id: 'g1', sesiones: 2, tipos: [T.yoga] }, { id: 'g2', sesiones: 2, tipos: [T.fuerza] }]);
    const mix4 = await nuevaTarifa('Mix 4', [{ id: 'g1', sesiones: 2, tipos: [T.ref] }, { id: 'g2', sesiones: 2, tipos: [T.yoga, T.fuerza] }]);

    // ── CÁLCULO ─────────────────────────────────────────────────────────────────────────────────────────────────────
    const finMes2 = new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10);
    const oferta = async () => {
      const r = await admin.rpc('capacidad_ventana', { p_studio_id: q, p_desde: dia1, p_hasta: finMes2, p_plan_extra: null });
      assert.ok(!r.error, r.error?.message);
      return Object.fromEntries((r.data as { tipo_clase_id: string; oferta: number; plazas_fijas: number }[]).map(f => [f.tipo_clase_id, f]));
    };
    const of = await oferta();
    assert.deepEqual([of[T.fuerza].oferta, of[T.fuerza].plazas_fijas], [6, 2], 'Fuerza: 4×(3−1 de margen) − 2 fijas = 6');
    assert.deepEqual([of[T.ref].oferta, of[T.ref].plazas_fijas], [4, 2], 'Reformer: 3×(3−1) − 2 fijas = 4');
    assert.equal(of[T.yoga].oferta, 6, 'Yoga: 3×(3−1) = 6');
    const comprobar = async (p: string) => ((await admin.rpc('capacidad_comprobar', { p_plan_id: p, p_studio_id: q })).data as { cabe: boolean; bloqueo: string | null }[])[0];
    const f8 = await comprobar(fue8);
    assert.equal(f8.cabe, false, 'Fuerza 8 (8 sesiones) no cabe en 6 plazas');
    assert.match(f8.bloqueo ?? '', /Pilates Fuerza: hacen falta 8 sesiones y hay 6 plazas/);
    // El margen para recuperaciones/sueltas es configurable: sin margen, Fuerza 8 cabe justo (8 de 8)…
    await admin.from('capacidad_cuotas_config').update({ margen_plazas_por_clase: 0 }).eq('studio_id', q);
    assert.equal((await comprobar(fue8)).cabe, true);
    await admin.from('capacidad_cuotas_config').update({ margen_plazas_por_clase: 1 }).eq('studio_id', q);
    assert.equal((await comprobar(fue8)).cabe, false);
    // …y una plaza fija que se da de baja devuelve su plaza a la oferta (no se cuenta dos veces).
    await admin.from('plazas_fijas').update({ estado: 'BAJA' }).eq('id', pf1);
    assert.equal((await oferta())[T.fuerza].oferta, 7);
    await admin.from('plazas_fijas').update({ estado: 'ACTIVA' }).eq('id', pf1);
    assert.equal((await oferta())[T.fuerza].oferta, 6);

    // ── BLOQUEA ─────────────────────────────────────────────────────────────────────────────────────────────────────
    const exp = () => new Date(Date.now() + 31 * 60_000).toISOString();
    const reservar = (p: string) => admin.rpc('tarifa_altas_reservar', { p_plan_id: p, p_studio_id: q, p_clave: id('clave'), p_expira_en: exp() });
    assert.ok(!(await reservar(fue4)).error, 'Fuerza 4 pasa');
    assert.ok(!(await reservar(fus4)).error, 'Fusión 4 pasa (Fuerza 6 de 6)');
    assert.equal((await comprobar(fue4)).cabe, false, 'Fuerza ya está llena: otra Fuerza 4 no cabe');
    const m1 = await reservar(mix4);
    assert.ok(!m1.error, `la primera Mix pasa: ${m1.error?.message}`);
    // Queda UNA Mix: dos altas a la vez compiten por la última capacidad → solo una pasa.
    const carrera = await Promise.all([reservar(mix4), reservar(mix4)]);
    assert.equal(carrera.filter(r => !r.error).length, 1, 'solo una de las dos altas simultáneas pasa');
    assert.match(carrera.find(r => r.error)?.error?.message ?? '', /CAPACIDAD_LLENA/);
    const mixVivas = async () => ((await admin.from('tarifa_altas_plazas').select('id').eq('studio_id', q).eq('plan_id', mix4).eq('estado', 'RESERVADA')).data ?? []).map(r => r.id as string);
    assert.equal((await mixVivas()).length, 2, 'Mix: 2 reservas (Reformer 4 de 4)');
    const d = ((await admin.rpc('tarifa_disponibilidad', { p_studio_id: q, p_plan_id: mix4 })).data as { completa: boolean; motivo: string }[])[0];
    assert.equal(d.completa, true);
    assert.match(d.motivo, /hacen falta \d+ sesiones y hay \d+ plazas/);

    // ── ESPERA: quién recibe el aviso al liberarse y si reserva plaza ───────────────────────────────────────────────
    const [e1, e2] = [await crearSocia(admin, q), await crearSocia(admin, q)];
    for (const e of [e1, e2]) {
      const r = await admin.rpc('tarifa_espera_apuntar', { p_studio_id: q, p_plan_id: mix4, p_socio_id: e });
      assert.ok(!r.error, r.error?.message);
    }
    const estado = async (e: string) => (await admin.from('tarifa_espera').select('id, estado, oferta_n').eq('plan_id', mix4).eq('socio_id', e).single()).data!;
    const ofrecer = async () => (await admin.rpc('tarifa_espera_ofrecer', { p_studio_id: q, p_plan_id: mix4 })).data as { socio_id: string }[];
    assert.equal((await ofrecer()).length, 0, 'con la tarifa completa no se ofrece nada');

    await admin.rpc('tarifa_altas_liberar', { p_id: m1.data }); // se libera la capacidad de una Mix
    const ofertas = await ofrecer();
    assert.deepEqual(ofertas.map(o => o.socio_id), [e1], 'solo recibe la oferta la PRIMERA de la cola (hay una plaza)');
    assert.equal((await estado(e1)).estado, 'OFRECIDA');
    assert.equal((await estado(e2)).estado, 'ESPERANDO');
    // El aviso NO reserva: no hay fila de reserva para ella y la capacidad sigue libre para quien compre antes.
    assert.equal((await mixVivas()).length, 1, 'la oferta no crea ninguna reserva');
    assert.equal((await comprobar(mix4)).cabe, true, 'la capacidad sigue libre mientras nadie compra');
    // Aviso (simulado): un único reclamo; el reintento no duplica; la segunda de la cola no puede reclamarlo.
    const idE1 = (await estado(e1)).id as string;
    assert.equal((await admin.rpc('tarifa_espera_reclamar_aviso', { p_id: idE1 })).data, true);
    assert.equal((await admin.rpc('tarifa_espera_reclamar_aviso', { p_id: idE1 })).data, false);
    assert.equal((await admin.rpc('tarifa_espera_reclamar_aviso', { p_id: (await estado(e2)).id })).data, false);
    await admin.rpc('tarifa_espera_marcar_avisada', { p_id: idE1 });
    assert.equal((await admin.rpc('tarifa_espera_reclamar_aviso', { p_id: idE1 })).data, false, 'ya avisada: nunca más');

    // Otra persona compra antes (la oferta no retenía nada): al comprar ella, la oferta ya no es válida y vuelve a la cola.
    const otra = await reservar(mix4);
    assert.ok(!otra.error, 'quien compra directo se queda la plaza: el aviso no la retenía');
    const v = ((await admin.rpc('tarifa_espera_validar_compra', { p_studio_id: q, p_plan_id: mix4, p_socio_id: e1 })).data as { ok: boolean; motivo: string | null }[])[0];
    assert.deepEqual([v.ok, v.motivo], [false, 'YA_NO_HAY_PLAZA']);
    assert.equal((await estado(e1)).estado, 'ESPERANDO', 'vuelve a la cola, conserva su turno');
    assert.equal((await ofrecer()).length, 0);

    // Se vuelve a liberar: se la ofrece de nuevo (oferta nº 2) y su compra sí es válida, pero tampoco reserva por sí sola.
    await admin.rpc('tarifa_altas_liberar', { p_id: otra.data });
    assert.deepEqual((await ofrecer()).map(o => o.socio_id), [e1]);
    assert.equal((await estado(e1)).oferta_n, 2);
    const v2 = ((await admin.rpc('tarifa_espera_validar_compra', { p_studio_id: q, p_plan_id: mix4, p_socio_id: e1 })).data as { ok: boolean }[])[0];
    assert.equal(v2.ok, true);
    assert.equal((await mixVivas()).length, 1, 'validar la compra tampoco reserva: la plaza se toma al cobrar por la vía normal (`tarifa_altas_reservar`)');
  } finally {
    await admin.from('tarifa_espera').delete().eq('studio_id', q);
    await admin.from('tarifa_altas_plazas').delete().eq('studio_id', q);
    await admin.from('plazas_fijas').delete().eq('studio_id', q);
    await admin.from('sesiones').delete().eq('studio_id', q);
    await admin.from('salas').delete().eq('studio_id', q);
    await admin.from('tipos_clase').delete().eq('studio_id', q);
    await admin.from('capacidad_cuotas_config').delete().eq('studio_id', q);
    await admin.from('planes_tarifa').delete().eq('studio_id', q);
    await admin.from('socios').delete().eq('studio_id', q);
    await limpiarFixtures(admin, [s]);
  }
});

// Fuerza 4/8 ORDINARIAS (sin `reparto_sesiones`) NO se contabilizan: no dicen de qué actividad ocupan plazas, así que la base
// las declara «no verificables» y no restan oferta a las demás. Este test fija esa limitación para que nadie la dé por cubierta,
// y documenta el caso de Mix: cuando Fuerza está llena, Mix 4 (2 Reformer + 2 de Yoga|Fuerza) solo cabe por Yoga.
test('capacidad: Fuerza 4/8 ordinarias sin reparto NO cuentan (capacidad no controlada); Mix cabe solo por Yoga si Fuerza está llena', async () => {
  const s = await crearStudioConPropietaria(admin);
  const q = s.studioId;
  try {
    await admin.from('studios').update({ cobro_dia_1_activo: true }).eq('id', q);
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
    const [y, m] = hoy.split('-').map(Number);
    const dia1 = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
    const T = { ref: id('t-ref'), yoga: id('t-yoga'), fuerza: id('t-fuerza') };
    for (const [k, nom] of [['ref', 'Reformer'], ['yoga', 'Yoga'], ['fuerza', 'Pilates Fuerza']] as const) {
      assert.ok(!(await admin.from('tipos_clase').insert({ id: T[k], studio_id: q, nombre: nom })).error);
    }
    const sesion = async (tipo: string, dia: string, hh: number, aforo: number) => {
      const sl = id('sala');
      assert.ok(!(await admin.from('salas').insert({ id: sl, studio_id: q, nombre: sl, capacidad: 20 })).error);
      const inicio = madrid(dia, hh);
      const r = await admin.from('sesiones').insert({ id: id('ses'), studio_id: q, tipo_clase_id: tipo, sala_id: sl, inicio, fin: new Date(Date.parse(inicio) + 45 * 60_000).toISOString(), aforo_maximo: aforo });
      assert.ok(!r.error, r.error?.message);
    };
    for (const t of Object.values(T)) { await sesion(t, hoy, 8, 20); await sesion(t, hoy, 10, 20); } // ventana del alta: de sobra
    // Renovación (sin margen): Fuerza 4 plazas (2 clases × 2), Yoga 4 (2 × 2), Reformer 6 (3 × 2).
    for (let i = 0; i < 2; i++) { await sesion(T.fuerza, sumaDias(dia1, i), 10, 2); await sesion(T.yoga, sumaDias(dia1, i), 14, 2); }
    for (let i = 0; i < 3; i++) await sesion(T.ref, sumaDias(dia1, i), 12, 2);

    const plan = async (nom: string, reparto: unknown, extra: Record<string, unknown> = {}) => {
      const pid = id('plan');
      const r = await admin.from('planes_tarifa').insert({ id: pid, studio_id: q, nombre: nom, precio: 69, tipo: 'MENSUAL', activo: true, controla_capacidad: true, reparto_sesiones: reparto, ...extra });
      assert.ok(!r.error, r.error?.message);
      return pid;
    };
    const exp = () => new Date(Date.now() + 31 * 60_000).toISOString();
    const reservar = (p: string) => admin.rpc('tarifa_altas_reservar', { p_plan_id: p, p_studio_id: q, p_clave: id('clave'), p_expira_en: exp() });
    const comprobar = async (p: string) => ((await admin.rpc('capacidad_comprobar', { p_plan_id: p, p_studio_id: q })).data as { cabe: boolean; verificable: boolean }[])[0];
    const finMes2 = new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10);
    const oferta = async () => Object.fromEntries(((await admin.rpc('capacidad_ventana', { p_studio_id: q, p_desde: dia1, p_hasta: finMes2, p_plan_extra: null })).data as { tipo_clase_id: string; oferta: number; demanda_solo_aqui: number }[]).map(f => [f.tipo_clase_id, f]));

    // 1) Ordinarias sin reparto: ni se comprueban ni cuentan, por muchas que se vendan.
    const fue4 = await plan('Pilates Fuerza 4', null, { controla_capacidad: false });
    const fue8 = await plan('Pilates Fuerza 8', null, { controla_capacidad: false });
    const mix4 = await plan('Mix 4', [{ id: 'g1', sesiones: 2, tipos: [T.ref] }, { id: 'g2', sesiones: 2, tipos: [T.yoga, T.fuerza] }]);
    const fuerzaEntera = await plan('Fuerza (con reparto)', [{ id: 'g1', sesiones: 4, tipos: [T.fuerza] }]);
    const yogaEntera = await plan('Yoga (con reparto)', [{ id: 'g1', sesiones: 4, tipos: [T.yoga] }]);
    // «cabe» aquí es «no se controla», no «comprobado»: la disponibilidad lo dice como capacidad NO controlada.
    for (const p of [fue4, fue8]) assert.equal((await comprobar(p)).cabe, true);
    const d = ((await admin.rpc('tarifa_disponibilidad', { p_studio_id: q, p_plan_id: fue8 })).data as { capacidad_controlada: boolean; completa: boolean }[])[0];
    assert.deepEqual([d.capacidad_controlada, d.completa], [false, false], 'sin reparto la capacidad no se controla: el panel no puede decir que «cabe» por comprobación');
    const antes = (await oferta())[T.fuerza];
    for (let i = 0; i < 3; i++) assert.ok(!(await reservar(fue8)).error, 'sin reparto no hay tope de capacidad que las frene');
    const despues = (await oferta())[T.fuerza];
    assert.deepEqual([despues.oferta, despues.demanda_solo_aqui], [antes.oferta, antes.demanda_solo_aqui], 'tres Fuerza 8 vendidas NO restan plazas a Fuerza');
    assert.equal(despues.demanda_solo_aqui, 0, 'su demanda no entra en el cálculo');

    // 2) Con reparto SÍ cuenta. Fuerza (4 plazas) se llena con una alta; Mix 4 sigue cabiendo SOLO por Yoga.
    assert.ok(!(await reservar(fuerzaEntera)).error);
    assert.equal((await oferta())[T.fuerza].demanda_solo_aqui, 4, 'con reparto, Fuerza 4 de 4');
    { const c = await comprobar(mix4); assert.deepEqual([c.cabe, c.verificable], [true, true], 'Fuerza llena: las 2 sesiones de Yoga|Fuerza de Mix van a Yoga (4 plazas)'); }
    assert.ok(!(await reservar(mix4)).error);
    // Yoga queda con 2 de 4 libres: otra Mix aún cabe por Yoga; una alta de Yoga sola se las quita y entonces Mix ya NO cabe.
    assert.ok(!(await reservar(mix4)).error, 'la segunda Mix usa las otras 2 plazas de Yoga');
    const tercera = await reservar(mix4);
    assert.match(tercera.error?.message ?? '', /CAPACIDAD_LLENA/, 'Fuerza y Yoga llenas: Mix no cabe aunque Reformer tenga hueco');
    assert.equal((await comprobar(yogaEntera)).cabe, false);
  } finally {
    await admin.from('tarifa_altas_plazas').delete().eq('studio_id', q);
    await admin.from('sesiones').delete().eq('studio_id', q);
    await admin.from('salas').delete().eq('studio_id', q);
    await admin.from('tipos_clase').delete().eq('studio_id', q);
    await admin.from('planes_tarifa').delete().eq('studio_id', q);
    await limpiarFixtures(admin, [s]);
  }
});

// Cómo pasar «Pilates Fuerza 4/8» (cuota ordinaria: máximo mensual 4 u 8) a UN solo bloque de Pilates Fuerza para que cuente
// junto a Fusión/Mix, sin tocar precio, vigencia ni periodicidad. La base exige que, con reparto, no haya máximo mensual ni
// semanal (el bloque ocupa su lugar), así que la conversión es exactamente este UPDATE (lo mismo que emite el formulario del panel).
test('capacidad: Fuerza 4/8 como UN bloque de Pilates Fuerza → mismo precio y vigencia, y ya cuenta junto a Fusión/Mix', async () => {
  const s = await crearStudioConPropietaria(admin);
  const q = s.studioId;
  try {
    await admin.from('studios').update({ cobro_dia_1_activo: true }).eq('id', q);
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
    const [y, m] = hoy.split('-').map(Number);
    const dia1 = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
    const finMes2 = new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10);
    const T = { ref: id('t-ref'), yoga: id('t-yoga'), fuerza: id('t-fuerza') };
    for (const [k, nom] of [['ref', 'Reformer'], ['yoga', 'Yoga'], ['fuerza', 'Pilates Fuerza']] as const) {
      assert.ok(!(await admin.from('tipos_clase').insert({ id: T[k], studio_id: q, nombre: nom })).error);
    }
    const sesion = async (tipo: string, dia: string, hh: number, aforo: number) => {
      const sl = id('sala');
      assert.ok(!(await admin.from('salas').insert({ id: sl, studio_id: q, nombre: sl, capacidad: 20 })).error);
      const inicio = madrid(dia, hh);
      assert.ok(!(await admin.from('sesiones').insert({ id: id('ses'), studio_id: q, tipo_clase_id: tipo, sala_id: sl, inicio, fin: new Date(Date.parse(inicio) + 45 * 60_000).toISOString(), aforo_maximo: aforo })).error);
    };
    for (const t of Object.values(T)) { await sesion(t, hoy, 8, 20); await sesion(t, hoy, 10, 20); }
    for (let i = 0; i < 2; i++) { await sesion(T.fuerza, sumaDias(dia1, i), 10, 2); await sesion(T.yoga, sumaDias(dia1, i), 14, 2); }
    for (let i = 0; i < 3; i++) await sesion(T.ref, sumaDias(dia1, i), 12, 2);

    const exp = () => new Date(Date.now() + 31 * 60_000).toISOString();
    const reservar = (p: string) => admin.rpc('tarifa_altas_reservar', { p_plan_id: p, p_studio_id: q, p_clave: id('clave'), p_expira_en: exp() });
    const nuevo = async (nom: string, extra: Record<string, unknown>) => {
      const pid = id('plan');
      const r = await admin.from('planes_tarifa').insert({ id: pid, studio_id: q, nombre: nom, tipo: 'MENSUAL', activo: true, ...extra });
      assert.ok(!r.error, r.error?.message);
      return pid;
    };
    const oferta = async () => Object.fromEntries(((await admin.rpc('capacidad_ventana', { p_studio_id: q, p_desde: dia1, p_hasta: finMes2, p_plan_extra: null })).data as { tipo_clase_id: string; demanda_solo_aqui: number }[]).map(f => [f.tipo_clase_id, f]));
    const fila = async (p: string) => (await admin.from('planes_tarifa').select('*').eq('id', p).single()).data as Record<string, unknown>;

    // Las cuotas de verdad del estudio: Fuerza 4 y Fuerza 8 ordinarias (precio, máximo mensual, plaza fija que respeta el máximo).
    const fue4 = await nuevo('Pilates Fuerza 4', { precio: 59, limite_mensual: 4, plaza_fija_respeta_limite_mensual: true });
    const fue8 = await nuevo('Pilates Fuerza 8', { precio: 89, limite_mensual: 8, plaza_fija_respeta_limite_mensual: true });
    const fus4 = await nuevo('Fusión 4', { precio: 69, controla_capacidad: true, reparto_sesiones: [{ id: 'g1', sesiones: 2, tipos: [T.yoga] }, { id: 'g2', sesiones: 2, tipos: [T.fuerza] }] });
    const mix4 = await nuevo('Mix 4', { precio: 69, controla_capacidad: true, reparto_sesiones: [{ id: 'g1', sesiones: 2, tipos: [T.ref] }, { id: 'g2', sesiones: 2, tipos: [T.yoga, T.fuerza] }] });

    // ANTES: tres altas de Fuerza 8 y una de Fuerza 4 no restan nada a Fuerza (no cuentan).
    for (const p of [fue8, fue8, fue8, fue4]) assert.ok(!(await reservar(p)).error);
    assert.equal((await oferta())[T.fuerza].demanda_solo_aqui, 0, 'antes de convertir, Fuerza 4/8 no cuentan');
    await admin.from('tarifa_altas_plazas').delete().eq('studio_id', q);

    // La base no deja un reparto con máximo mensual: hay que quitarlo (el bloque lo sustituye).
    const rechazo = await admin.from('planes_tarifa').update({ reparto_sesiones: [{ id: 'g1', sesiones: 4, tipos: [T.fuerza] }], controla_capacidad: true }).eq('id', fue4);
    assert.ok(rechazo.error, 'con limite_mensual puesto, la base rechaza el reparto');

    // La conversión: UN bloque de Pilates Fuerza con las MISMAS sesiones que el máximo mensual.
    const antes = { f4: await fila(fue4), f8: await fila(fue8) };
    const convertir = async (p: string, sesiones: number) => {
      const r = await admin.from('planes_tarifa').update({
        reparto_sesiones: [{ id: 'g1', sesiones, tipos: [T.fuerza] }], controla_capacidad: true,
        limite_mensual: null, limite_semanal: null, plaza_fija_respeta_limite_mensual: false,
      }).eq('id', p);
      assert.ok(!r.error, r.error?.message);
    };
    await convertir(fue4, 4); await convertir(fue8, 8);
    // Precio, vigencia, periodicidad, sesiones, nombre y estado quedan EXACTAMENTE igual; solo cambian las columnas de la regla.
    for (const [p, a] of [[fue4, antes.f4], [fue8, antes.f8]] as const) {
      const d = await fila(p);
      const cambiadas = Object.keys(d).filter(k => k !== 'updated_at' && JSON.stringify(d[k]) !== JSON.stringify(a[k])).sort();
      assert.deepEqual(cambiadas, ['controla_capacidad', 'limite_mensual', 'plaza_fija_respeta_limite_mensual', 'reparto_sesiones'], 'solo la regla de sesiones');
      for (const k of ['precio', 'validez_dias', 'periodicidad_meses', 'sesiones', 'nombre', 'activo', 'tipo']) assert.deepEqual(d[k], a[k], k);
    }

    // DESPUÉS: cuentan, y compiten con Fusión/Mix por las mismas plazas de Pilates Fuerza (4 en la renovación).
    assert.ok(!(await reservar(fue4)).error, 'Fuerza 4 pasa: Fuerza 4 de 4');
    assert.equal((await oferta())[T.fuerza].demanda_solo_aqui, 4, 'ahora Fuerza 4 cuenta');
    const fus = await reservar(fus4);
    assert.match(fus.error?.message ?? '', /CAPACIDAD_LLENA/, 'Fusión (2 de Fuerza) ya no cabe: comparten plazas');
    assert.ok(!(await reservar(mix4)).error, 'Mix sí cabe: sus 2 sesiones de Yoga|Fuerza van a Yoga');
    assert.match((await reservar(fue8)).error?.message ?? '', /CAPACIDAD_LLENA/, 'Fuerza 8 (8 sesiones) no cabe en 4 plazas');
  } finally {
    await admin.from('tarifa_altas_plazas').delete().eq('studio_id', q);
    await admin.from('sesiones').delete().eq('studio_id', q);
    await admin.from('salas').delete().eq('studio_id', q);
    await admin.from('tipos_clase').delete().eq('studio_id', q);
    await admin.from('planes_tarifa').delete().eq('studio_id', q);
    await limpiarFixtures(admin, [s]);
  }
});
