import test from 'node:test';
import assert from 'node:assert/strict';
import { comoVieneSinBono, notaSinBono } from './como-se-paga.ts';
import { cuotaSinPagarDeLaClase, sinBonoDeClase, textoCuotaSinPagar } from './como-viene-sin-bono.ts';
import type { Bono, Pago } from './tipos.ts';
import { proyectarClases, type PayloadMin } from './mapeo.ts';
import { seReservaSinNadaQueCobrar } from './formato.ts';
import type { PlanTarifa } from '../types.ts';

// P01 (6-oct-2026): sin nada que cubra la clase, la hoja sabe ANTES de pulsar
// cuál de los cuatro casos es. Antes ofrecía «Confirmar · 15 €», el servidor
// contestaba «Necesitas un plan o bono» y la mandaba a Perfil → Comprar.

const base = { pagosOnline: true, desde: 15, precioEspecial: false, importeEnEstudio: 15 };

test('matriz: exige plan × pagos online × algo a la venta', () => {
  assert.deepEqual(comoVieneSinBono({ ...base, exigePlan: true }), { caso: 'PAGA_AQUI', desde: 15 });
  assert.deepEqual(comoVieneSinBono({ ...base, exigePlan: true, pagosOnline: false }), { caso: 'PIDE_BONO_EN_ESTUDIO', motivo: 'sin-pagos-online' });
  assert.deepEqual(comoVieneSinBono({ ...base, exigePlan: true, desde: null }), { caso: 'PIDE_BONO_EN_ESTUDIO', motivo: 'nada-a-la-venta' });
  assert.deepEqual(comoVieneSinBono({ ...base, exigePlan: true, precioEspecial: true }), { caso: 'PIDE_BONO_EN_ESTUDIO', motivo: 'precio-especial' });
  // Sin exigir plan: se reserva y se paga en el estudio (lo que cobra el mostrador), o sin pagar si no hay precio.
  assert.deepEqual(comoVieneSinBono({ ...base, exigePlan: false }), { caso: 'PAGA_EN_ESTUDIO', importe: 15 });
  assert.deepEqual(comoVieneSinBono({ ...base, exigePlan: false, pagosOnline: false }), { caso: 'PAGA_EN_ESTUDIO', importe: 15 });
  assert.deepEqual(comoVieneSinBono({ ...base, exigePlan: false, importeEnEstudio: null }), { caso: 'RESERVA_SIN_PAGAR' });
  // Sin saber el ajuste no se inventa un muro: decide el servidor.
  assert.deepEqual(comoVieneSinBono({ ...base, exigePlan: null }), { caso: 'RESERVA_SIN_PAGAR' });
});

test('la nota de cada caso: muro, coste o la de siempre', () => {
  assert.equal(notaSinBono({ caso: 'PIDE_BONO_EN_ESTUDIO', motivo: 'sin-pagos-online' }, false)?.texto,
    'Para esta clase necesitas un bono. Este estudio no vende online: pídelo en recepción.');
  assert.equal(notaSinBono({ caso: 'PIDE_BONO_EN_ESTUDIO', motivo: 'sin-pagos-online' }, false)?.tono, 'bloqueo');
  assert.match(notaSinBono({ caso: 'PIDE_BONO_EN_ESTUDIO', motivo: 'sin-pagos-online' }, true)!.texto, /^Tu bono no incluye este tipo de clase\./);
  assert.match(notaSinBono({ caso: 'PIDE_BONO_EN_ESTUDIO', motivo: 'precio-especial' }, false)!.texto, /precio especial/);
  assert.equal(notaSinBono({ caso: 'PAGA_EN_ESTUDIO', importe: 15 }, false)?.texto, 'Pagas 15,00 € en el estudio, el día de la clase.');
  assert.match(notaSinBono({ caso: 'PAGA_AQUI', desde: 12 }, false)!.texto, /desde 12,00 €/);
  // Antes `null`, y la hoja caía en «Esta clase solo se reserva con bono o cuota» sobre «Confirmar 10:00» (6-oct-2026).
  assert.deepEqual(notaSinBono({ caso: 'RESERVA_SIN_PAGAR' }, false), { texto: 'Reservas sin pagar nada ahora.', tono: 'ok' });
  assert.deepEqual(notaSinBono({ caso: 'RESERVA_SIN_PAGAR' }, true), { texto: 'Reservas sin pagar nada ahora.', tono: 'ok' });
});

const SUELTA = { id: 'suelta', studioId: 'st', nombre: 'Clase suelta', tipo: 'PUNTUAL', sesiones: 1, precio: 15, activo: true } as PlanTarifa;
const BONO = { id: 'bono8', studioId: 'st', nombre: 'Bono 8', tipo: 'BONO', sesiones: 8, precio: 96, activo: true } as PlanTarifa;
const PRUEBA = { id: 'prueba', studioId: 'st', nombre: 'Prueba', tipo: 'PUNTUAL', sesiones: 1, precio: 5, activo: true, esPrueba: true } as PlanTarifa;

function payload(o: { exigeEstudio?: boolean | null; exigeTipo?: boolean | null; planes?: PlanTarifa[]; precioPuntual?: number | null }): PayloadMin {
  return {
    studio: { reservaExigirPlan: o.exigeEstudio },
    sesiones: [{ id: 's1', inicio: '2026-10-07T10:00:00+02:00', fin: '2026-10-07T10:50:00+02:00', aforoMaximo: 10, tipoClaseId: 'tc', salaId: 'sa', instructorId: 'in', cancelada: false, precioPuntual: o.precioPuntual ?? null }],
    tiposClase: [{ id: 'tc', nombre: 'Reformer', reservaExigirPlan: o.exigeTipo ?? null }],
    salas: [{ id: 'sa', nombre: 'Sala' }],
    planesTarifa: o.planes ?? [SUELTA, BONO],
  } as unknown as PayloadMin;
}

test('la proyección resuelve «exige plan» como el servidor: el tipo hereda del estudio y hace falta algo que contratar', () => {
  assert.equal(proyectarClases(payload({ exigeEstudio: true }))[0].exigePlan, true);
  assert.equal(proyectarClases(payload({ exigeEstudio: true, exigeTipo: false }))[0].exigePlan, false);
  assert.equal(proyectarClases(payload({ exigeEstudio: false, exigeTipo: true }))[0].exigePlan, true);
  // Solo la prueba a la venta: exigir plan sería un callejón sin salida (`hayAlgoQueContratar`).
  assert.equal(proyectarClases(payload({ exigeEstudio: true, planes: [PRUEBA] }))[0].exigePlan, false);
  // Un payload sin el ajuste: no se sabe.
  assert.equal(proyectarClases(payload({ exigeEstudio: null }))[0].exigePlan, null);
  assert.equal(proyectarClases(payload({ exigeEstudio: true, precioPuntual: 25 }))[0].precioPuntual, 25);
});

test('sinBonoDeClase: monta el caso con las opciones y lo que cobra el mostrador', () => {
  const [c] = proyectarClases(payload({ exigeEstudio: true }));
  assert.deepEqual(sinBonoDeClase(c, [SUELTA, BONO], true)?.caso, { caso: 'PAGA_AQUI', desde: 15 });
  assert.deepEqual(sinBonoDeClase(c, [SUELTA, BONO], false)?.caso, { caso: 'PIDE_BONO_EN_ESTUDIO', motivo: 'sin-pagos-online' });
  const [especial] = proyectarClases(payload({ exigeEstudio: true, precioPuntual: 25 }));
  assert.deepEqual(sinBonoDeClase(especial, [SUELTA, BONO], true)?.caso, { caso: 'PIDE_BONO_EN_ESTUDIO', motivo: 'precio-especial' });
  const [libre] = proyectarClases(payload({ exigeEstudio: false }));
  assert.deepEqual(sinBonoDeClase(libre, [SUELTA, BONO], true)?.caso, { caso: 'PAGA_EN_ESTUDIO', importe: 15 });
  assert.deepEqual(sinBonoDeClase(libre, [BONO], true)?.caso, { caso: 'RESERVA_SIN_PAGAR' });
  const [nose] = proyectarClases(payload({ exigeEstudio: null }));
  assert.equal(sinBonoDeClase(nose, [SUELTA, BONO], true), null);
});

test('paridad: la fila del horario dice «Sin pagar» EXACTAMENTE cuando la ficha y la hoja ven RESERVA_SIN_PAGAR sin precio suelto', () => {
  // La fila no tiene los planes ni los pagos online: decide con `exigePlan` y `sinPrecioSuelto`, que ya trae la clase. Si
  // esto se separa, el horario vuelve a decir una cosa y la ficha otra.
  const GRATIS_SUELTA = { ...SUELTA, id: 'gratis', precio: 0 } as PlanTarifa;
  for (const exigeEstudio of [true, false, null]) {
    for (const exigeTipo of [true, false, null]) {
      for (const planes of [[SUELTA, BONO], [BONO], [PRUEBA], [], [GRATIS_SUELTA, BONO]]) {
        for (const precioPuntual of [null, 25, 0]) {
          const [c] = proyectarClases(payload({ exigeEstudio, exigeTipo, planes, precioPuntual }));
          const ficha = sinBonoDeClase(c, planes, true);
          const filaSinPagar = seReservaSinNadaQueCobrar(c);
          const fichaSinPagarSinPrecio = ficha?.caso.caso === 'RESERVA_SIN_PAGAR' && c.sinPrecioSuelto === true;
          assert.equal(filaSinPagar, fichaSinPagarSinPrecio, JSON.stringify({ exigeEstudio, exigeTipo, planes: planes.map((p) => p.id), precioPuntual }));
        }
      }
    }
  }
});

// I-018: una clase que solo cubren cuotas se decía «no se vende ninguno que sirva», con la tienda vendiéndolas.
const CUOTA = { id: 'mensual', studioId: 'st', nombre: 'Fuerza 4', tipo: 'MENSUAL', sesiones: null, precio: 60, activo: true } as unknown as PlanTarifa;
const TRIMESTRE = { ...CUOTA, id: 'trimestre', precio: 150, periodicidadMeses: 3 } as PlanTarifa;

test('si solo se vende cuota, se dice cuota y desde cuánto', () => {
  const [c] = proyectarClases(payload({ exigeEstudio: true, planes: [CUOTA] }));
  const r = sinBonoDeClase(c, [TRIMESTRE, CUOTA], true)!;
  assert.deepEqual(r.caso, { caso: 'PAGA_AQUI', desde: 60, cuotaCadaMeses: 1 });
  assert.equal(notaSinBono(r.caso, false).texto, 'Para esta clase necesitas una cuota. Puedes contratarla aquí, desde 60,00 € al mes.');
  assert.match(notaSinBono(r.caso, true).texto, /^Tu bono no incluye este tipo de clase\. Puedes contratar una cuota aquí/);
  assert.deepEqual(r.opciones.opciones.map((o) => o.planId), ['mensual', 'trimestre']);
  assert.match(notaSinBono(sinBonoDeClase(c, [TRIMESTRE], true)!.caso, false).texto, /desde 150,00 € cada 3 meses\.$/);
});

test('habiendo suelta o bono no cambia nada, y sin pago online o con precio especial tampoco', () => {
  const [c] = proyectarClases(payload({ exigeEstudio: true }));
  const con = sinBonoDeClase(c, [SUELTA, BONO, CUOTA], true)!;
  assert.deepEqual(con.caso, { caso: 'PAGA_AQUI', desde: 15 });
  assert.deepEqual(con.opciones.opciones.map((o) => o.planId), ['suelta', 'bono8']);
  assert.deepEqual(sinBonoDeClase(c, [CUOTA], false)!.caso, { caso: 'PIDE_BONO_EN_ESTUDIO', motivo: 'sin-pagos-online' });
  const [especial] = proyectarClases(payload({ exigeEstudio: true, precioPuntual: 25 }));
  assert.deepEqual(sinBonoDeClase(especial, [CUOTA], true)!.caso, { caso: 'PIDE_BONO_EN_ESTUDIO', motivo: 'precio-especial' });
});

test('no se ofrece una cuota que el cobro rechazaría: otra viva o en pausa, o la clase llena', () => {
  const [c] = proyectarClases(payload({ exigeEstudio: true, planes: [CUOTA] }));
  const planes = [CUOTA, { ...CUOTA, id: 'otra', tiposClaseIds: ['yoga'] } as PlanTarifa];
  const con = (planId: string, estado: string, fechaFin: string | null) =>
    sinBonoDeClase(c, planes, true, { suscripciones: [{ planId, estado, fechaFin }], hoy: '2026-10-01' })!.caso.caso;
  // Otra mensual activa o en pausa, también pasada de fecha: el cobro contesta `cuota-ya-activa`.
  for (const [estado, fin] of [['ACTIVA', null], ['PAUSADA', null], ['ACTIVA', '2026-09-01']] as const) {
    assert.equal(con('otra', estado, fin), 'PIDE_BONO_EN_ESTUDIO', `${estado} ${fin}`);
  }
  // La misma con la fecha pasada sí se puede volver a comprar; vigente, no.
  assert.equal(con('mensual', 'ACTIVA', '2026-09-01'), 'PAGA_AQUI');
  assert.equal(con('mensual', 'ACTIVA', '2026-10-31'), 'PIDE_BONO_EN_ESTUDIO');
  assert.equal(con('otra', 'CANCELADA', null), 'PAGA_AQUI');
  assert.equal(sinBonoDeClase({ ...c, plazasLibres: 0 }, planes, true)!.caso.caso, 'PIDE_BONO_EN_ESTUDIO');
});

test('cuota sin pagar que no cubre la clase: se cuenta solo si la única forma de venir era otra cuota (I-018)', () => {
  const mensual = (id: string, tipo: string) => ({ id, studioId: 's', nombre: id, tipo: 'MENSUAL', sesiones: null, precio: 42, activo: true, tiposClaseIds: [tipo] } as PlanTarifa);
  const planes = [mensual('yoga', 'tc-yoga'), mensual('fuerza', 'tc-fuerza')];
  const bono = (estado: string) => ({ id: 'sus', nombre: 'Cuota Yoga', tipoPlan: 'MENSUAL', tiposClaseIds: ['tc-yoga'], estado }) as unknown as Bono;
  const debido = [{ id: 'rec', bonoId: 'sus', estado: 'failed', importe: 42, concepto: 'Cuota', cobro: { como: 'APP' } }] as unknown as Pago[];
  const fuerza = { tipoClaseId: 'tc-fuerza', precioPuntual: null };
  const de = (o: { bonos?: Bono[]; pagos?: Pago[]; clase?: typeof fuerza & { plazasLibres?: number }; planes?: PlanTarifa[] } = {}) =>
    cuotaSinPagarDeLaClase(o.pagos ?? debido, o.bonos ?? [bono('expirado')], '2026-10-01', o.clase ?? fuerza, o.planes ?? planes);

  const c = de()!;
  assert.equal(c.noCubre, true);
  assert.equal(textoCuotaSinPagar(c, { conPago: true }).replace(/\s/g, ' '),
    'Tu Cuota Yoga está sin pagar (42,00 €) y no cubre esta clase. Con un recibo pendiente no puedes contratar otra cuota. Puedes pagarlo en Pagos. Para venir a esta clase, habla con el estudio.');
  assert.doesNotMatch(textoCuotaSinPagar(c), /Pagos/);
  // La que cubre la clase: la de siempre.
  const suya = de({ clase: { tipoClaseId: 'tc-yoga', precioPuntual: null } })!;
  assert.equal(suya.noCubre, undefined);
  assert.match(textoCuotaSinPagar(suya), /Hasta que se pague no puedes reservar con ella\.$/);
  // Sin deuda (la otra cuota al día), con la clase llena o con suelta a la venta: nada que explicar.
  assert.equal(de({ bonos: [bono('activo')], pagos: [] }), null);
  assert.equal(de({ clase: { ...fuerza, plazasLibres: 0 } }), null);
  assert.equal(de({ planes: [...planes, { id: 'suelta', studioId: 's', nombre: 'Suelta', tipo: 'PUNTUAL', sesiones: 1, precio: 15, activo: true } as PlanTarifa] }), null);
});
