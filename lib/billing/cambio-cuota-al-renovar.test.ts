// Reglas del cambio de cuota que mantiene la fecha de renovación (sin cobrar otra vez el periodo pagado).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planificarCambioAlRenovar, type CuotaDelCambio, type PlanDelCambio } from './cambio-cuota.ts';

const cuota = (p: Partial<CuotaDelCambio> = {}): CuotaDelCambio => ({
  id: 'sus-1', socioId: 'soc-1', estado: 'ACTIVA', fechaFin: '2026-11-30', planId: 'plan-a', ...p,
});
const plan = (p: Partial<PlanDelCambio> & Pick<PlanDelCambio, 'id'>): PlanDelCambio => ({
  nombre: p.id, tipo: 'MENSUAL', precio: 49, activo: true, periodicidadMeses: 1, ...p,
});
const base = () => ({
  cuota: cuota(),
  planActual: plan({ id: 'plan-a', precio: 69 }),
  planNuevo: plan({ id: 'plan-b', precio: 49 }),
  socioId: 'soc-1', recibosSinCobrar: false, hoyISO: '2026-11-19',
});

test('bajar a una cuota más barata: hereda la fecha de renovación y no cobra nada hoy', () => {
  const r = planificarCambioAlRenovar(base());
  assert.deepEqual(r, { ok: true, fechaRenovacion: '2026-11-30' });
});

test('a igual precio también vale', () => {
  const r = planificarCambioAlRenovar({ ...base(), planNuevo: plan({ id: 'plan-b', precio: 69 }) });
  assert.equal(r.ok, true);
});

test('el último día del periodo todavía es periodo pagado', () => {
  const r = planificarCambioAlRenovar({ ...base(), hoyISO: '2026-11-30' });
  assert.equal(r.ok, true);
});

const rechazos: Array<[string, Partial<ReturnType<typeof base>>, string]> = [
  ['cuota de otra clienta (o de otro estudio: no se lee)', { cuota: null }, 'CUOTA_NO_ENCONTRADA'],
  ['cuota de otra socia', { socioId: 'soc-2' }, 'CUOTA_NO_ENCONTRADA'],
  ['cuota ya cancelada (reintento o cambio previo)', { cuota: cuota({ estado: 'CANCELADA' }) }, 'CUOTA_NO_ACTIVA'],
  ['cuota pausada', { cuota: cuota({ estado: 'PAUSADA' }) }, 'CUOTA_NO_ACTIVA'],
  ['cuota que cobra Stripe', { cuota: cuota({ stripeSubscriptionId: 'sub_x' }) }, 'CUOTA_EN_STRIPE'],
  ['cuota de cortesía (su ciclo no se pagó)', { cuota: cuota({ esCortesia: true }) }, 'CUOTA_DE_CORTESIA'],
  ['el plan actual es un bono', { planActual: plan({ id: 'plan-a', tipo: 'BONO' }) }, 'NO_ES_CUOTA'],
  ['el plan nuevo es un bono', { planNuevo: plan({ id: 'plan-b', tipo: 'BONO' }) }, 'PLAN_NO_VALIDO'],
  ['el plan nuevo no está a la venta', { planNuevo: plan({ id: 'plan-b', activo: false }) }, 'PLAN_NO_VALIDO'],
  ['el plan nuevo es trimestral', { planNuevo: plan({ id: 'plan-b', periodicidadMeses: 3 }) }, 'PLAN_NO_VALIDO'],
  ['el mismo plan', { planNuevo: plan({ id: 'plan-a', precio: 69 }) }, 'MISMO_PLAN'],
  ['subir de precio (se cobraría sin el aviso de subida)', { planNuevo: plan({ id: 'plan-b', precio: 99 }) }, 'SUBIDA_AL_RENOVAR'],
  ['la cuota actual reparte sesiones', { planActual: plan({ id: 'plan-a', precio: 69, conReparto: true }) }, 'CUOTA_CON_REPARTO'],
  ['la cuota nueva reparte sesiones', { planNuevo: plan({ id: 'plan-b', conReparto: true }) }, 'CUOTA_CON_REPARTO'],
  ['baja programada a fin de periodo', { cuota: cuota({ bajaAlVencer: true }) }, 'BAJA_PROGRAMADA'],
  ['baja con preaviso fuera de plazo', { cuota: cuota({ bajaEfectivaEn: '2026-12-31' }) }, 'BAJA_PROGRAMADA'],
  ['cuota sin fecha de fin', { cuota: cuota({ fechaFin: null }) }, 'CICLO_VENCIDO'],
  ['periodo ya vencido', { cuota: cuota({ fechaFin: '2026-11-18' }) }, 'CICLO_VENCIDO'],
  ['periodo con recibo sin cobrar', { recibosSinCobrar: true }, 'RECIBOS_SIN_COBRAR'],
];
for (const [nombre, cambio, codigo] of rechazos) {
  test(`rechaza: ${nombre}`, () => {
    const r = planificarCambioAlRenovar({ ...base(), ...cambio });
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.codigo, codigo);
  });
}

// La ruta y la función de base de datos: lo que no se puede probar sin servidor se fija en el código.
const leer = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');

test('la ruta exige mover dinero, toma el estudio de la sesión y anota la auditoría', () => {
  const ruta = leer('app/api/suscripciones/cambiar-al-renovar/route.ts');
  assert.match(ruta, /verificarSesionStaff\(req\)/);
  assert.match(ruta, /if \(!puedeMoverDinero\(sesion\.rol\)\)/);
  assert.match(ruta, /const studioId = sesion\.studioId/);
  assert.doesNotMatch(ruta, /cuerpo\?\.studioId|body\?\.studioId/);
  assert.match(ruta, /accion: 'CUOTA_CAMBIADA_AL_RENOVAR'/);
});

test('la función de base de datos: solo servidor, candado, revalida y no crea recibos', () => {
  const sql = leer('supabase/migrations/20261220130000_cambiar_cuota_al_renovar.sql');
  assert.match(sql, /for update;/);
  assert.match(sql, /revoke execute on function public\.cambiar_cuota_al_renovar[^;]*from anon;/);
  assert.match(sql, /revoke execute on function public\.cambiar_cuota_al_renovar[^;]*from authenticated;/);
  assert.match(sql, /grant execute on function public\.cambiar_cuota_al_renovar[^;]*to service_role;/);
  assert.match(sql, /has_function_privilege\('authenticated'/);
  assert.doesNotMatch(sql, /insert into public\.recibos/);
  assert.match(sql, /p_fecha_fin_esperada/);
  assert.match(sql, /'PENDIENTE', 'EN_CURSO', 'FALLIDO', 'DEVUELTO'/);
  assert.match(sql, /v_actual\.baja_efectiva_en is not null/);
  assert.match(sql, /v_plan\.precio > v_plan_actual\.precio/);
  assert.match(sql, /reparto_sesiones is not null/);
});
