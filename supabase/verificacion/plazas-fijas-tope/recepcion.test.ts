// Evidencia de #3131 (BD efímera de CI, datos ficticios): recepción respeta los topes 2 de 4 y 3 de 5 por cualquier vía.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearStudioConPropietaria, crearSocia } from '../../../lib/db/rls-test-helpers.ts';
import { guardarPlazaFijaStaff, solicitarPlazaFijaAlumna, resolverPeticionPlazaFija } from '../../../lib/db/supabase-data-admin.ts';

const admin = clienteAdminLocal();

for (const [tope, aforo] of [[2, 4], [3, 5]] as const) {
  test(`tope ${tope} de ${aforo}: mostrador, autoaprobación y aprobación manual no lo superan`, async () => {
    const st = await crearStudioConPropietaria(admin);
    const studioId = st.studioId, t = `${tope}-${aforo}-${Date.now()}`;
    const meter = async (tabla: string, fila: Record<string, unknown>) => {
      const { error } = await admin.from(tabla).insert(fila);
      assert.ok(!error, `${tabla}: ${error?.message}`);
    };
    const sala = `sala-${t}`, tipo = `tipo-${t}`, plan = `plan-${t}`, ses = `ses-${t}`;
    const inicio = new Date(Date.now() + 8 * 86_400_000); inicio.setUTCHours(10, 0, 0, 0);
    await meter('salas', { id: sala, studio_id: studioId, nombre: 'Sala', capacidad: aforo });
    await meter('tipos_clase', { id: tipo, studio_id: studioId, nombre: 'Reformer', max_plazas_fijas: tope });
    await meter('sesiones', { id: ses, studio_id: studioId, sala_id: sala, tipo_clase_id: tipo, inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 3_000_000).toISOString(), aforo_maximo: aforo });
    await meter('planes_tarifa', { id: plan, studio_id: studioId, nombre: 'Mensual', precio: 10, tipo: 'MENSUAL' });
    const socias: string[] = [];
    for (let i = 0; i < tope + 1; i++) {
      const s = await crearSocia(admin, studioId); socias.push(s);
      await meter('suscripciones', { id: `sus-${t}-${i}`, studio_id: studioId, socio_id: s, plan_id: plan, estado: 'ACTIVA', fecha_inicio: new Date().toISOString().slice(0, 10) });
    }
    const hoy = new Date().toISOString().slice(0, 10);
    const plazas = async () => (await admin.from('plazas_fijas').select('id').eq('studio_id', studioId).neq('estado', 'BAJA')).data?.length;
    const mostrador = (i: number) => guardarPlazaFijaStaff(admin, { studioId, datos: { socioId: socias[i], sesionId: ses, spotId: null, vigenciaDesde: hoy, vigenciaHasta: null } });

    for (let i = 0; i < tope; i++) { const r = await mostrador(i); assert.ok(r.ok, JSON.stringify(r)); }
    const sobra = await mostrador(tope);
    assert.ok(!sobra.ok, JSON.stringify(sobra));
    assert.equal(await plazas(), tope);
    console.log(`EVIDENCIA ${tope}/${aforo} mostrador: ${tope} dadas, la siguiente -> ${JSON.stringify(sobra)}`);

    // Autoaprobación con el umbral al 100 % del aforo: manda el tope explícito. La petición queda pendiente, sin plaza.
    assert.ifError((await admin.from('studios').update({ plaza_fija_aprobacion: 'AUTOMATICA', plaza_fija_auto_tope_pct: 100, plaza_fija_solicitar_desde_app: true }).eq('id', studioId)).error);
    const pedida = await solicitarPlazaFijaAlumna(admin, { studioId, socioId: socias[tope], sesionId: ses });
    assert.ok('ok' in pedida && !pedida.resuelta, JSON.stringify(pedida));
    assert.equal(await plazas(), tope);
    // Recepción intenta aprobarla a mano: tampoco.
    const aprobada = await resolverPeticionPlazaFija(admin, { studioId, solicitudId: (pedida as { solicitudId: string }).solicitudId, aprobar: true, motivo: null, confirmarLimite: true, resueltaPor: null } as never);
    assert.equal(await plazas(), tope);
    console.log(`EVIDENCIA ${tope}/${aforo} autoaprobacion: pendiente; aprobacion manual -> ${JSON.stringify(aprobada)}`);
  });
}

test('tarifas de yoga por franja: solo se puede separar con tipos de clase distintos (tarde / mañana)', async () => {
  const st = await crearStudioConPropietaria(admin);
  const studioId = st.studioId, t = `y-${Date.now()}`;
  const meter = async (tabla: string, fila: Record<string, unknown>) => {
    const { error } = await admin.from(tabla).insert(fila);
    assert.ok(!error, `${tabla}: ${error?.message}`);
  };
  await meter('salas', { id: `sala-${t}`, studio_id: studioId, nombre: 'Sala', capacidad: 8 });
  for (const [franja, hora] of [['manana', 8], ['tarde', 17]] as const) {
    await meter('tipos_clase', { id: `${franja}-${t}`, studio_id: studioId, nombre: `Yoga ${franja}` });
    const inicio = new Date(Date.now() + 8 * 86_400_000); inicio.setUTCHours(hora, 0, 0, 0);
    await meter('sesiones', { id: `ses-${franja}-${t}`, studio_id: studioId, sala_id: `sala-${t}`, tipo_clase_id: `${franja}-${t}`, inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 3_000_000).toISOString(), aforo_maximo: 8 });
  }
  for (const [nombre, franja] of [['Yoga 8', 'tarde'], ['Yoga 12', 'manana']] as const) {
    const plan = `${nombre}-${t}`;
    await meter('planes_tarifa', { id: plan, studio_id: studioId, nombre, precio: 10, tipo: 'MENSUAL' });
    await meter('plan_tipos_clase', { plan_id: plan, tipo_clase_id: `${franja}-${t}`, studio_id: studioId });
    const socia = await crearSocia(admin, studioId);
    await meter('suscripciones', { id: `sus-${plan}`, studio_id: studioId, socio_id: socia, plan_id: plan, estado: 'ACTIVA', fecha_inicio: new Date().toISOString().slice(0, 10) });
    const dar = (f: string) => guardarPlazaFijaStaff(admin, { studioId, datos: { socioId: socia, sesionId: `ses-${f}-${t}`, spotId: null, vigenciaDesde: new Date().toISOString().slice(0, 10), vigenciaHasta: null } });
    const fuera = await dar(franja === 'tarde' ? 'manana' : 'tarde');
    assert.ok(!fuera.ok, JSON.stringify(fuera));
    const dentro = await dar(franja);
    assert.ok(dentro.ok, JSON.stringify(dentro));
    console.log(`EVIDENCIA ${nombre}: fuera de su franja -> rechazada; en ${franja} -> dada`);
  }
});
