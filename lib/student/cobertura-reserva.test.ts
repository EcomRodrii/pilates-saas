import { test } from 'node:test';
import assert from 'node:assert/strict';
import { textoGastado, mismoPago, vistaCobertura, avisoDeEspera, type CoberturaReserva } from './cobertura-reserva.ts';

const p = { hora: '10:00', nombre: 'Mix 4', visto: 'cuota' as const };
const lista = (cobertura: CoberturaReserva) => vistaCobertura({ fase: 'lista', cobertura }, p);
const paga = (origen: 'bono' | 'cuota' | 'recuperacion' | 'ninguno', nombre?: string, quedan?: number | null) =>
  lista({ puede: true, estado: 'CONFIRMADA', paga: { origen, nombre, quedan } });

test('si paga un bono y no la cuota que se ve, se dice cuál, cuánto queda y el botón lo nombra', () => {
  assert.deepEqual(paga('bono', 'Bono 4', 4), {
    tipo: 'como', nombre: 'Bono 4', gratis: true,
    detalle: 'Tu cuota no paga esta clase. Gastas 1 clase de este bono: te quedarán 3 clases.', boton: 'Confirmar y gastar 1 de tu Bono 4',
  });
  assert.match((paga('bono', 'Bono 4', 2) as { detalle: string }).detalle, /te quedará 1 clase\./);
});

test('un tope, una pausa o una baja se dicen antes de confirmar, con el motivo del servidor', () => {
  assert.deepEqual(lista({ puede: false, codigo: 'limite-mensual', error: 'Has gastado las clases de este mes' }),
    { tipo: 'rechazo', mensaje: 'Has gastado las clases de este mes', codigo: 'limite-mensual' });
});

test('sin respuesta o mientras pregunta no se promete que salga gratis', () => {
  for (const fase of ['comprobando', 'sin-comprobar'] as const) {
    assert.equal((vistaCobertura({ fase }, p) as { gratis: boolean }).gratis, false);
  }
  assert.equal((vistaCobertura({ fase: 'sin-comprobar' }, p) as { detalle: string }).detalle, 'Se comprobará al confirmar.');
  assert.equal(vistaCobertura({ fase: 'no-procede' }, p), null);
  assert.equal(paga('ninguno'), null);
  assert.equal(paga('cuota', 'Mix 4'), null); // coincide con lo que ya se ve
});

test('tras confirmar se dice lo gastado, y nada si no consta', () => {
  assert.equal(textoGastado({ nombre: 'Bono 4', quedan: 3 }), 'Has gastado 1 clase de Bono 4. Te quedan 3 clases.');
  assert.equal(textoGastado({ nombre: 'Bono 4', quedan: null }), 'Has gastado 1 clase de Bono 4.');
  assert.equal(textoGastado(null), null);
});

test('al confirmar: cambia el pagador o el saldo y se enseña antes de enviar; el aforo solo, no', () => {
  const de = (paga: { origen: 'bono' | 'cuota' | 'ninguno'; nombre?: string; quedan?: number }, estado = 'CONFIRMADA') =>
    ({ fase: 'lista' as const, cobertura: { puede: true as const, estado, paga } });
  const cuota = de({ origen: 'cuota', nombre: 'Mix 4' });
  assert.equal(mismoPago(cuota, de({ origen: 'cuota', nombre: 'Mix 4' })), true);
  assert.equal(mismoPago(cuota, de({ origen: 'ninguno' }, 'LISTA_ESPERA')), true); // se llenó: nada nuevo que enseñar
  assert.equal(mismoPago(cuota, de({ origen: 'bono', nombre: 'Bono 4', quedan: 4 })), false);
  assert.equal(mismoPago(de({ origen: 'bono', nombre: 'Bono 4', quedan: 4 }), de({ origen: 'bono', nombre: 'Bono 4', quedan: 3 })), false);
  assert.equal(mismoPago(cuota, { fase: 'lista', cobertura: { puede: false, codigo: 'limite-mensual', error: 'x' } }), false);
});


test('lista de espera con la cuota agotada: se dice, y pide un segundo toque si aparece al confirmar', () => {
  const aviso: CoberturaReserva = { puede: true, estado: 'LISTA_ESPERA', paga: { origen: 'ninguno' }, avisoEspera: 'no se te asignará' };
  assert.equal((lista(aviso) as { detalle: string }).detalle, 'no se te asignará');
  assert.equal(mismoPago({ fase: 'lista', cobertura: { ...aviso, avisoEspera: undefined } }, { fase: 'lista', cobertura: aviso }), false);
  assert.equal(avisoDeEspera({ fase: 'lista', cobertura: aviso }), 'no se te asignará');
  assert.equal(avisoDeEspera({ fase: 'sin-comprobar' }), null);
});
