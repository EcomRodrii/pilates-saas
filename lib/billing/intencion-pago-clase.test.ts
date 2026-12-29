import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  decidirIntencion, esSuCobro, estadoDeCobroPagado, estadoDeTarjetaSinPagar, loEmpezo, MENSAJE_PAGO_SIN_DEMOSTRAR, MINUTOS_ENTREGA_CON_PLAZA, SEGUNDOS_DE_TURNO,
  SIN_DEMOSTRAR, turnoOcupado, type EstadoDelCobro, type Titularidad,
} from './intencion-pago-clase.ts';
import { MINUTOS_3DS_ABANDONADO } from './pago-anterior.ts';

const AHORA = Date.parse('2026-12-29T10:00:00Z');
const hace = (s: number) => new Date(AHORA - s * 1000).toISOString();
const ESTADOS: EstadoDelCobro[] = ['libre', 'pagable', 'a-medias', 'en-curso', 'devolucion-sin-confirmar', 'no-se-sabe'];

test('lo empezó ella: su navegador, su ficha, su página o el secreto entero; nunca por lo demás', () => {
  const cobro = { id: 'pi_1', client_secret: 'pi_1_secret_abc', metadata: { intento: 'hash-a' } };
  const con = (t: Partial<Titularidad>, c: Parameters<typeof loEmpezo>[1] = cobro) => loEmpezo({ ...SIN_DEMOSTRAR, ...t }, c);
  assert.deepEqual([con({ intento: 'hash-a' }), con({ pagina: 'pi_1' }), con({ secreto: 'pi_1_secret_abc' }), con({ socioId: 's1' }, { id: 'pi_1', metadata: { socioId: 's1' } })], [true, true, true, true]);
  for (const t of [{}, { intento: 'hash-b' }, { pagina: 'pi_2' }, { secreto: 'pi_1' }, { secreto: 'pi_1_secret_' }, { secreto: 'pi_1_secret_abcd' }, { socioId: 's1' }]) assert.equal(con(t), false, JSON.stringify(t));
  assert.equal(con({ socioId: 's2' }, { id: 'pi_1', metadata: { socioId: 's1' } }), false);
  // Dos «sin marca» no son lo mismo: ni el cobro de antes de llevarla, ni una página, que no tiene secreto.
  for (const vacio of [null, '']) {
    assert.equal(con({ intento: vacio, secreto: vacio, pagina: vacio, socioId: vacio }, { id: 'cs_1', client_secret: vacio, metadata: {} }), false);
    assert.equal(con({ intento: vacio, secreto: vacio, pagina: vacio, socioId: vacio }, { id: 'cs_1' }), false);
  }
});

test('con su correo confirmado puede cerrar lo que se empezó con él, pero no lo empezó ella; y el de una ficha es de esa ficha', () => {
  const t = { ...SIN_DEMOSTRAR, correo: 'Persona@example.com ' };
  const sinFicha = { id: 'cs_1', customer_email: 'persona@example.com', metadata: { intento: 'el-de-otro-navegador' } };
  const conTarjeta = { id: 'pi_1', metadata: { socioEmail: 'persona@example.com' } };
  for (const cobro of [sinFicha, conTarjeta]) assert.deepEqual([esSuCobro(t, cobro), loEmpezo(t, cobro)], [true, false]);
  assert.equal(esSuCobro(t, { ...sinFicha, metadata: { socioId: 's1' } }), false);
  assert.equal(esSuCobro({ ...t, socioId: 's1' }, { ...sinFicha, metadata: { socioId: 's1' } }), true);
  // Con otro correo, o sin saber con cuál (no se ha podido leer): no es suyo.
  assert.equal(esSuCobro({ ...t, correo: 'otra@example.com' }, sinFicha), false);
  for (const correo of [t.correo, '', null]) for (const cobro of [{ id: 'cs_1' }, { id: 'cs_1', customer_email: '', metadata: { socioEmail: '' } }]) assert.equal(esSuCobro({ ...t, correo }, cobro), false);
  // El que demuestra con un código se suma al de su sesión: valen los dos, y ninguno abre el de una ficha.
  const conLosDos = { ...SIN_DEMOSTRAR, correo: 'otra@example.com', correoConCodigo: 'persona@example.com' };
  for (const cobro of [sinFicha, conTarjeta, { id: 'cs_2', customer_email: 'otra@example.com' }]) assert.deepEqual([esSuCobro(conLosDos, cobro), loEmpezo(conLosDos, cobro)], [true, false]);
  assert.equal(esSuCobro(conLosDos, { id: 'cs_3', customer_email: 'tercera@example.com' }), false);
  assert.equal(esSuCobro(conLosDos, { ...sinFicha, metadata: { socioId: 's1' } }), false);
  assert.equal(esSuCobro(SIN_DEMOSTRAR, sinFicha), false);
  assert.equal(esSuCobro({ ...SIN_DEMOSTRAR, socioId: 's1' }, sinFicha), false, 'su ficha sola no demuestra un correo');
});

test('sin demostrarlo se contesta lo mismo esté como esté, diga lo que diga; y sin saber cómo está, no se sigue para nadie', () => {
  for (const abandona of [true, false]) {
    for (const estado of ESTADOS) {
      const ajeno = decidirIntencion(estado, { suyo: false, abandona });
      assert.equal(ajeno, estado === 'libre' ? 'seguir' : estado === 'no-se-sabe' ? 'no-se-sabe' : 'ajena', estado);
    }
    assert.equal(decidirIntencion('no-se-sabe', { suyo: true, abandona }), 'no-se-sabe');
  }
});

test('el suyo: se cierra si nadie lo ha pagado, a medias en el banco solo si lo deja, y pagado nunca', () => {
  const suyo = (estado: EstadoDelCobro, abandona = false) => decidirIntencion(estado, { suyo: true, abandona });
  assert.deepEqual([suyo('libre'), suyo('pagable'), suyo('a-medias'), suyo('a-medias', true)], ['seguir', 'cerrar-y-seguir', 'a-medias', 'cerrar-y-seguir']);
  for (const abandona of [true, false]) {
    assert.equal(suyo('en-curso', abandona), 'en-curso');
    assert.equal(suyo('devolucion-sin-confirmar', abandona), 'devolucion-sin-confirmar');
  }
});

test('cómo está una tarjeta sin cobrar: la verificación del banco cuenta un rato, y un estado desconocido no se interpreta', () => {
  const e = (status: string, en: string | null = hace(30)) => estadoDeTarjetaSinPagar(status, en, AHORA);
  assert.deepEqual([e('canceled'), e('requires_payment_method'), e('requires_confirmation'), e('processing'), e('requires_capture')], ['libre', 'pagable', 'pagable', 'en-curso', 'en-curso']);
  assert.equal(e('requires_action'), 'a-medias');
  assert.equal(e('requires_action', hace(MINUTOS_3DS_ABANDONADO * 60 + 1)), 'pagable');
  assert.equal(e('uno_nuevo'), 'no-se-sabe');
});

test('un cobro pagado ocupa la clase mientras su plaza viva o acabe de entregarse; cancelada, o entregado sin plaza, no', () => {
  const s = AHORA / 1000;
  const e = (plaza: string | null, entregado: boolean, pagadoEnS: number | null) => estadoDeCobroPagado({ plaza, entregado, pagadoEnS }, AHORA);
  assert.equal(e('CONFIRMADA', true, s - 86_400), 'en-curso');
  assert.equal(e('CANCELADA', true, s - 60), 'libre');
  assert.equal(e(null, false, s - 86_400), 'en-curso', 'pagado y sin entregar todavía: es suyo');
  assert.equal(e(null, true, s - 60), 'en-curso', 'la plaza se da justo después del recibo');
  assert.equal(e(null, true, s - MINUTOS_ENTREGA_CON_PLAZA * 60 - 1), 'libre');
});

test('el turno: libre si nadie lo tiene, ocupado mientras dura, y caduca solo', () => {
  const o = (turno: string | null, turno_en: string | null) => turnoOcupado({ turno, turno_en }, AHORA);
  assert.deepEqual([o(null, null), o('t', hace(1)), o('t', hace(SEGUNDOS_DE_TURNO - 1)), o('t', hace(SEGUNDOS_DE_TURNO + 1))], [false, true, true, false]);
  // De sobra para una petición normal. A la que tarde más ya no le deja anclar su cobro: se cancela.
  assert.ok(SEGUNDOS_DE_TURNO >= 60 && SEGUNDOS_DE_TURNO <= 180);
});

test('el texto dice que hay uno empezado y qué hacer, no cómo va ni de quién es', () => {
  assert.doesNotMatch(MENSAJE_PAGO_SIN_DEMOSTRAR, /ya has pagado|ya pagaste|verificaci|a medias|tarjeta|bizum/i);
  assert.match(MENSAJE_PAGO_SIN_DEMOSTRAR, /En este intento no te hemos cobrado nada/);
});
