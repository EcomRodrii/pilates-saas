// Lo que la clienta lee nada más pagar, de punta a punta: la ruta REAL (`/api/public/estado-pago`) contra una base en
// memoria → el JSON que viaja → `leerEstadoCompra` → `resumenDeCompra`. Las dos mitades tenían sus pruebas y las dos
// pasaban: el servidor mandaba «8 clases al mes», la app lo tiraba al leerlo y decía «clases ilimitadas».
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { arrancarArnes, baseEnMemoria, comoAlumna, fueraDeLocal, usarBase } from '../billing/stripe-mock-arnes.ts';
import { leerEstadoCompra, resumenDeCompra } from './estado-compra-reglas.ts';

const STUDIO = 'studio-contrato';
const SOCIA = 'soc-contrato';
const PI = 'pi_3ContratoCompra01';

let pedir: () => Promise<Response>;
let ids: { reciboId: string; suscripcionId: string };
before(async () => {
  await arrancarArnes();
  comoAlumna({ userId: 'u-contrato', email: 'clienta@example.com' });
  const { NextRequest } = await import('next/server.js');
  const { GET } = await import('../../app/api/public/estado-pago/route.ts');
  ids = (await import('../billing/entregar-plan-comprado.ts')).idsDe(PI);
  pedir = () => GET(new NextRequest(`http://localhost:3001/api/public/estado-pago?pi=${PI}&studioId=${STUDIO}`, {
    headers: { authorization: 'Bearer token-de-prueba' },
  }));
});

type Fila = Record<string, unknown>;
async function trasPagar(plan: Fila | null, { restantes = null as number | null, porTipo = [] as Fila[], faltan = [] as string[] } = {}) {
  usarBase(baseEnMemoria({
    socios: [{ id: SOCIA, studio_id: STUDIO, auth_user_id: 'u-contrato', borrado_en: null }],
    recibos: [{ id: ids.reciboId, stripe_payment_intent_id: PI, studio_id: STUDIO, socio_id: SOCIA, fecha_cobro: '2027-01-04' }],
    suscripciones: [{
      id: ids.suscripcionId, studio_id: STUDIO, socio_id: SOCIA, plan_id: 'plan-1', estado: 'ACTIVA',
      sesiones_restantes: restantes, fecha_fin: null,
    }],
    planes_tarifa: plan ? [{ id: 'plan-1', studio_id: STUDIO, nombre: 'Mensual', tipo: 'MENSUAL', ...plan }] : [],
    plan_tipos_clase: porTipo.map(f => ({ plan_id: 'plan-1', studio_id: STUDIO, ...f })),
    tipos_clase: [{ id: 't-yoga', studio_id: STUDIO, nombre: 'Yoga' }],
  }, {}, { faltan }));
  const res = await pedir();
  const cuerpo = await res.json() as { compra?: unknown };
  const leido = leerEstadoCompra(res.status, null, cuerpo);
  assert.equal(leido.tipo, 'entregada', JSON.stringify(cuerpo));
  if (leido.tipo !== 'entregada') throw new Error('inalcanzable');
  assert.deepEqual(leido.compra, cuerpo.compra, 'la app no pierde nada de lo que manda el servidor');
  return resumenDeCompra(leido.compra);
}

test('una cuota con topes dice sus topes, nunca «ilimitadas»', async () => {
  assert.equal(await trasPagar({ limite_mensual: 8 }), 'Mensual activo · 8 clases al mes');
  assert.equal(await trasPagar({ limite_semanal: 2, limite_mensual: 8 }), 'Mensual activo · 2 clases a la semana · 8 clases al mes');
  assert.equal(await trasPagar({}, { porTipo: [{ tipo_clase_id: 't-yoga', limite_semanal: 1 }] }), 'Mensual activo · Yoga: 1 a la semana');
});

test('una cuota sin ningún tope sí dice «ilimitadas»', async () => {
  assert.equal(await trasPagar({}), 'Mensual activo · clases ilimitadas');
  // Cubrir solo algunas actividades no es un máximo.
  assert.equal(await trasPagar({}, { porTipo: [{ tipo_clase_id: 't-yoga', limite_semanal: null }] }), 'Mensual activo · clases ilimitadas');
});

test('un bono de pago único dice lo que le queda: ni «al mes» ni «ilimitadas»', async () => {
  assert.equal(await trasPagar({ nombre: 'Bono 8', tipo: 'BONO', sesiones: 8 }, { restantes: 8 }), 'Bono 8 activo · te quedan 8 clases');
  assert.equal(await trasPagar({ nombre: 'Clase suelta', tipo: 'PUNTUAL', sesiones: 1 }, { restantes: 1 }), 'Clase suelta activo · te queda 1 clase');
  // Un bono sin número de sesiones no es una cuota: la tienda tampoco lo vende como ilimitado.
  assert.equal(await trasPagar({ nombre: 'Bono anual', tipo: 'BONO', sesiones: null }), 'Bono anual activo');
});

test('si no se ha podido leer la tarifa o sus topes, no se promete nada', async () => {
  assert.equal(await trasPagar(null), 'Tu bono activo');
  assert.equal(await trasPagar({}, { faltan: ['plan_tipos_clase'] }), 'Mensual activo');
  assert.equal(await trasPagar({}, { faltan: ['planes_tarifa'] }), 'Tu bono activo');
  // Un tope que sí se leyó se dice aunque falle la otra lectura.
  assert.equal(await trasPagar({ limite_mensual: 8 }, { faltan: ['plan_tipos_clase'] }), 'Mensual activo · 8 clases al mes');
});

test('un servidor que aún no manda `ilimitada`, o la manda rara, no se lee como «ilimitadas»', () => {
  for (const ilimitada of [undefined, false, 'true', 1]) {
    const leido = leerEstadoCompra(200, null, { compra: { entregada: true, plan: 'Mensual', sesionesRestantes: null, fechaFin: null, ilimitada } });
    assert.equal(leido.tipo === 'entregada' && resumenDeCompra(leido.compra), 'Mensual activo');
  }
  assert.deepEqual(fueraDeLocal(), [], 'nada ha salido de este ordenador');
});
