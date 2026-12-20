// `cambiar_cuota_al_renovar` (migr 20261220130000): cambiar de cuota heredando la fecha de renovación, sin recibo.
// Se llama con `admin` (service_role) como la ruta; el navegador (propietaria) NO puede ejecutarla.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearStudioConPropietaria, crearSocia, limpiarFixtures, type StudioFixture } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
let n = 0;
const id = (p: string) => `${p}-renov-${process.pid}-${Date.now()}-${++n}`;
const dia = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);

interface Montaje { studio: StudioFixture; socio: string; actual: string; origen: string; destino: string }

async function montaje<T>(fn: (m: Montaje) => Promise<T>, opciones: { fin?: string } = {}): Promise<T> {
  const studio = await crearStudioConPropietaria(admin);
  try {
    const origen = id('plan-origen');
    const destino = id('plan-destino');
    const { error: ep } = await admin.from('planes_tarifa').insert([
      { id: origen, studio_id: studio.studioId, nombre: 'Ilimitada', precio: 89, tipo: 'MENSUAL', activo: true },
      { id: destino, studio_id: studio.studioId, nombre: 'Dos por semana', precio: 59, tipo: 'MENSUAL', activo: true },
    ]);
    assert.ok(!ep, ep?.message);
    const socio = await crearSocia(admin, studio.studioId);
    const actual = id('sus-actual');
    const { error } = await admin.from('suscripciones').insert({
      id: actual, studio_id: studio.studioId, socio_id: socio, plan_id: origen, estado: 'ACTIVA',
      fecha_inicio: dia(-10), fecha_fin: opciones.fin ?? dia(20),
    });
    assert.ok(!error, error?.message);
    return await fn({ studio, socio, actual, origen, destino });
  } finally {
    await admin.from('recibos').delete().eq('studio_id', studio.studioId);
    await admin.from('suscripciones').delete().eq('studio_id', studio.studioId);
    await admin.from('planes_tarifa').delete().eq('studio_id', studio.studioId);
    await admin.from('socios').delete().eq('studio_id', studio.studioId);
    await limpiarFixtures(admin, [studio]);
  }
}

const args = (m: Montaje, cambios: Record<string, unknown> = {}) => ({
  p_studio_id: m.studio.studioId, p_socio_id: m.socio, p_sus_actual_id: m.actual, p_plan_nuevo_id: m.destino,
  p_hoy: dia(0), p_fecha_fin_esperada: dia(20), ...cambios,
});

test('hereda la fecha de renovación, da de baja la antigua y no crea ningún recibo', async () => {
  await montaje(async m => {
    const r = await admin.rpc('cambiar_cuota_al_renovar', args(m));
    assert.ok(!r.error, r.error?.message);
    assert.equal(r.data.ya_hecho, false);
    const { data: subs } = await admin.from('suscripciones').select('id, plan_id, estado, fecha_fin')
      .eq('studio_id', m.studio.studioId).order('id');
    const nueva = subs?.find(s => s.id === `sus-renov-${m.actual}`);
    const vieja = subs?.find(s => s.id === m.actual);
    assert.equal(vieja?.estado, 'CANCELADA');
    assert.equal(nueva?.estado, 'ACTIVA');
    assert.equal(nueva?.plan_id, m.destino);
    assert.equal(nueva?.fecha_fin, dia(20));
    const { count } = await admin.from('recibos').select('id', { count: 'exact', head: true }).eq('studio_id', m.studio.studioId);
    assert.equal(count, 0, 'el periodo pagado no se cobra otra vez');
  });
});

test('repetir es idempotente: devuelve lo hecho y no duplica', async () => {
  await montaje(async m => {
    assert.ok(!(await admin.rpc('cambiar_cuota_al_renovar', args(m))).error);
    const r2 = await admin.rpc('cambiar_cuota_al_renovar', args(m));
    assert.ok(!r2.error, r2.error?.message);
    assert.equal(r2.data.ya_hecho, true);
    const { count } = await admin.from('suscripciones').select('id', { count: 'exact', head: true })
      .eq('studio_id', m.studio.studioId).eq('estado', 'ACTIVA');
    assert.equal(count, 1);
  });
});

test('la propietaria desde el navegador NO puede ejecutarla (solo el servidor)', async () => {
  await montaje(async m => {
    const r = await m.studio.comoPropietaria.rpc('cambiar_cuota_al_renovar', args(m));
    assert.ok(r.error, 'authenticated no debe poder ejecutarla');
    const { data } = await admin.from('suscripciones').select('estado').eq('id', m.actual).single();
    assert.equal(data?.estado, 'ACTIVA');
  });
});

test('otro estudio: la cuota «no existe»', async () => {
  const otro = await crearStudioConPropietaria(admin);
  try {
    await montaje(async m => {
      const r = await admin.rpc('cambiar_cuota_al_renovar', args(m, { p_studio_id: otro.studioId }));
      assert.equal(r.error?.code, 'P0002');
    });
  } finally {
    await limpiarFixtures(admin, [otro]);
  }
});

test('revalida bajo candado: fecha cambiada, recibo sin cobrar o periodo vencido → no toca nada', async () => {
  await montaje(async m => {
    const r1 = await admin.rpc('cambiar_cuota_al_renovar', args(m, { p_fecha_fin_esperada: dia(21) }));
    assert.equal(r1.error?.code, 'P0001');
    const { error: er } = await admin.from('recibos').insert({
      id: id('rec'), studio_id: m.studio.studioId, socio_id: m.socio, suscripcion_id: m.actual, concepto: 'Cuota',
      importe: 89, estado: 'PENDIENTE', fecha_vencimiento: dia(-10), intentos_reintento: 0,
    });
    assert.ok(!er, er?.message);
    const r2 = await admin.rpc('cambiar_cuota_al_renovar', args(m));
    assert.equal(r2.error?.code, 'P0001');
    const { data } = await admin.from('suscripciones').select('estado').eq('id', m.actual).single();
    assert.equal(data?.estado, 'ACTIVA', 'todo o nada');
  });
  await montaje(async m => {
    await admin.from('suscripciones').update({ baja_al_vencer: true }).eq('id', m.actual);
    const r = await admin.rpc('cambiar_cuota_al_renovar', args(m));
    assert.equal(r.error?.code, 'P0001', 'la baja programada no se pierde en silencio');
  });
  await montaje(async m => {
    // Subir al renovar: rechazado (se cobraría sin el aviso de subida de precio).
    const r = await admin.rpc('cambiar_cuota_al_renovar', args(m, { p_plan_nuevo_id: m.origen }));
    assert.equal(r.error?.code, 'P0001');
    await admin.from('planes_tarifa').update({ precio: 120 }).eq('id', m.destino);
    const r2 = await admin.rpc('cambiar_cuota_al_renovar', args(m));
    assert.equal(r2.error?.code, 'P0001');
  });
  await montaje(async m => {
    const r = await admin.rpc('cambiar_cuota_al_renovar', args(m, { p_fecha_fin_esperada: dia(-1) }));
    assert.equal(r.error?.code, 'P0001');
  }, { fin: dia(-1) });
});
