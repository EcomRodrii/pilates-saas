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
