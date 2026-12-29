import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { reactivarSuscripcionServidor, type DepsReactivar, type PeticionReactivarTx, type ResultadoReactivarTx } from './reactivar-servidor.ts';
import type { PlanCortesia } from './cortesia-servidor.ts';
import { ACCIONES } from '../auditoria-estudio.ts';

// Regresión de `/api/suscripciones/reactivar` ejecutando su lógica de verdad. Lo que
// se cobra lo decide la base (`reactivar_suscripcion`, probado en supabase/tests):
// aquí, quién puede, el ciclo nuevo que se propone y el paso consultar → confirmar.
// Datos ficticios.

const CUOTA: PlanCortesia = { id: 'plan-cuota', nombre: 'Mensual', tipo: 'MENSUAL', activo: true, precio: 69, sesiones: null, validezDias: null, periodicidadMeses: 1, matricula: 0 };
const BONO: PlanCortesia = { id: 'plan-bono', nombre: 'Bono 10', tipo: 'BONO', activo: true, precio: 120, sesiones: 10, validezDias: 90, periodicidadMeses: null, matricula: 0 };

function deps(o: { plan?: PlanCortesia; cortesia?: boolean; ajuste?: boolean | null; tx?: ResultadoReactivarTx; proporcional?: boolean } = {}) {
  const peticiones: PeticionReactivarTx[] = [];
  const d: DepsReactivar = {
    ajusteRecepcion: async () => (o.ajuste === undefined ? false : o.ajuste),
    cobroProporcional: async () => ({ activo: o.proporcional === true, diasMinimos: 3 }),
    leerPlan: async () => o.plan ?? CUOTA,
    leerParaReactivar: async (_s, id) => (id === 'sus-x' ? { socio_id: 'soc-1', plan_id: (o.plan ?? CUOTA).id, es_cortesia: o.cortesia === true } : null),
    reactivarTx: async p => {
      peticiones.push(p);
      return o.tx ?? { ok: true, caso: 'NUEVO_CICLO', importe: p.ciclo.importe, reciboId: p.confirmar ? p.reciboId : null, fechaFin: p.ciclo.fecha_fin, sesionesRestantes: p.ciclo.sesiones_restantes, cicloNuevo: true };
    },
    nuevoId: () => 'abcdef123456',
    ahoraISO: () => '2026-12-19T10:00:00.000Z',
    hoy: () => '2026-12-19',
  };
  return { d, peticiones };
}
const sesion = (rol: string) => ({ userId: 'u-1', studioId: 'studio-1', rol });

test('reactivar: solo quien puede mover dinero; sin permiso no se llama a la base', async () => {
  for (const [rol, esperado] of [['PROPIETARIO', 200], ['RECEPCION', 200], ['MANAGER', 403], ['INSTRUCTOR', 403]] as const) {
    const { d, peticiones } = deps();
    const r = await reactivarSuscripcionServidor(d, sesion(rol), { suscripcionId: 'sus-x' });
    assert.equal(r.status, esperado, rol);
    assert.equal(peticiones.length, esperado === 200 ? 1 : 0, rol);
  }
});

test('reactivar: consultar no confirma; confirmar exige el importe que se vio', async () => {
  const { d, peticiones } = deps();
  const c = await reactivarSuscripcionServidor(d, sesion('RECEPCION'), { suscripcionId: 'sus-x' });
  assert.equal(c.status, 200);
  assert.equal(peticiones[0].confirmar, false);
  assert.equal(peticiones[0].importeEsperado, null);
  assert.equal(c.body.importe, 69);
  assert.equal((await reactivarSuscripcionServidor(d, sesion('RECEPCION'), { suscripcionId: 'sus-x', confirmar: true })).status, 400, 'sin importe');
  assert.equal((await reactivarSuscripcionServidor(d, sesion('RECEPCION'), { suscripcionId: 'sus-x', confirmar: true, importeEsperado: -1, casoEsperado: 'NUEVO_CICLO' })).status, 400);
  assert.equal((await reactivarSuscripcionServidor(d, sesion('RECEPCION'), { suscripcionId: 'sus-x', confirmar: true, importeEsperado: 69 })).status, 400, 'sin el caso que vio');
  assert.equal((await reactivarSuscripcionServidor(d, sesion('RECEPCION'), { suscripcionId: 'sus-x', confirmar: true, importeEsperado: 69, casoEsperado: 'OTRO' })).status, 400);
  assert.equal(peticiones.length, 1, 'nada de eso llega a la base');
  const ok = await reactivarSuscripcionServidor(d, sesion('RECEPCION'), { suscripcionId: 'sus-x', confirmar: true, importeEsperado: 69, casoEsperado: 'NUEVO_CICLO' });
  assert.equal(ok.status, 200);
  assert.equal(peticiones[1].confirmar, true);
  assert.equal(peticiones[1].importeEsperado, 69);
  assert.equal(peticiones[1].ciclo.caso_esperado, 'NUEVO_CICLO', 'la base compara el caso que vio recepción');
  assert.deepEqual(ok.body.recibo, { id: 'rec-react-abcdef123456', suscripcionId: 'sus-x', concepto: 'Mensual', importe: 69, fechaVencimiento: '2026-12-19' });
});

test('reactivar: el ciclo nuevo es el de un alta del mismo plan (bono: sus sesiones y validez)', async () => {
  const { d, peticiones } = deps({ plan: BONO });
  await reactivarSuscripcionServidor(d, sesion('PROPIETARIO'), { suscripcionId: 'sus-x' });
  assert.deepEqual(peticiones[0].ciclo, { fecha_fin: '2027-03-19', sesiones_restantes: 10, importe: 120, concepto: 'Bono 10' });
});

test('reactivar: una cortesía solo con el permiso de cortesías (recepción, según el ajuste del estudio)', async () => {
  for (const [rol, ajuste, autorizada] of [['PROPIETARIO', false, true], ['RECEPCION', false, false], ['RECEPCION', true, true]] as const) {
    const { d, peticiones } = deps({ cortesia: true, ajuste });
    await reactivarSuscripcionServidor(d, sesion(rol), { suscripcionId: 'sus-x' });
    assert.equal(peticiones[0].cortesiaAutorizada, autorizada, `${rol} ${ajuste}`);
  }
  const { d, peticiones } = deps();
  await reactivarSuscripcionServidor(d, sesion('RECEPCION'), { suscripcionId: 'sus-x' });
  assert.equal(peticiones[0].cortesiaAutorizada, false, 'una suscripción de pago no pide permiso de cortesías');
});

test('reactivar: los rechazos de la base llegan con su mensaje (Stripe sin recibo local, pausada, duplicada, importe cambiado)', async () => {
  for (const [codigo, status, texto] of [
    ['CUOTA_STRIPE', 409, /Stripe/], ['CUOTA_PAUSADA', 409, /Reanudar/], ['CUOTA_DUPLICADA', 409, /otra cuota/],
    ['REACTIVACION_CAMBIADA', 409, /importe ha cambiado/], ['SIN_PERMISO_CORTESIA', 403, /cortesía/],
    ['RECIBO_IMPAGADO', 409, /impagado/], ['REVISAR_PAGO', 409, /Revisa/],
    ['BONO_COMBINADO_SALDO_PARCIAL', 409, /qué actividad.*bono nuevo/],
  ] as const) {
    const { d } = deps({ tx: { ok: false, codigo, mensaje: codigo } });
    const r = await reactivarSuscripcionServidor(d, sesion('PROPIETARIO'), { suscripcionId: 'sus-x', confirmar: true, importeEsperado: 69, casoEsperado: 'NUEVO_CICLO' });
    assert.equal(r.status, status, codigo);
    assert.match(String(r.body.error), texto, codigo);
    assert.equal(r.body.codigo, codigo);
  }
  const { d } = deps();
  assert.equal((await reactivarSuscripcionServidor(d, sesion('PROPIETARIO'), { suscripcionId: 'otra' })).status, 404);
  assert.equal((await reactivarSuscripcionServidor(d, sesion('PROPIETARIO'), { suscripcionId: 'mal id' })).status, 400);
});

test('reactivar: la decisión de cobrar vive en la base, y el panel ya no reactiva por su cuenta', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261220203152_membresias_altas_y_bajas_en_servidor.sql', import.meta.url), 'utf8');
  assert.match(sql, /create or replace function public\.reactivar_suscripcion\(/);
  for (const caso of ['PERIODO_PAGADO', 'RECIBO_PENDIENTE', 'NUEVO_CICLO', 'CORTESIA']) assert.match(sql, new RegExp(`v_caso := '${caso}'`));
  assert.match(sql, /raise exception 'REACTIVAR_POR_SERVIDOR'/);
  assert.ok('SUSCRIPCION_REACTIVADA' in ACCIONES, 'la acción de auditoría tiene su texto');
  const ctx = readFileSync(new URL('../studio-context.tsx', import.meta.url), 'utf8');
  const cuerpo = ctx.slice(ctx.indexOf('async function reactivarSuscripcion('), ctx.indexOf('Cancelar ESTA suscripción'));
  assert.doesNotMatch(cuerpo, /dbUpdateSuscripcion/);
});
