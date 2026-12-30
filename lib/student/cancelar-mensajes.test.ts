import { test } from 'node:test';
import assert from 'node:assert/strict';
import { admiteDevolucion, avisoAntesDeCancelar, gastaClaseSiEsTarde, mensajeTrasCancelar, pagoDeReserva } from './cancelar-mensajes.ts';
import { pierdeBonoAlCancelar } from '../reservar/mis-reservas.ts';
import { bonoDeSuscripcion } from './mapeo.ts';

const fechaCorta = (iso: string) => `el ${iso.slice(8)}/${iso.slice(5, 7)}`;
const normal = { esClaseFija: false, fechaCorta };
const fija = { esClaseFija: true, fechaCorta };

test('salir de la lista de espera no es cancelar una clase, sea fija o no', () => {
  assert.equal(mensajeTrasCancelar({ eraConfirmada: false }, normal), 'Has salido de la lista de espera');
  assert.equal(mensajeTrasCancelar({ eraConfirmada: false }, fija), 'Has salido de la lista de espera');
  // Pendiente del visto bueno del estudio: no estaba en la lista de espera.
  assert.equal(mensajeTrasCancelar({ eraConfirmada: false }, { ...normal, porAprobar: true }), 'Reserva cancelada ✓');
});

test('una clase normal: dice lo que hizo el servidor con la sesión, como siempre', () => {
  assert.equal(mensajeTrasCancelar({ eraConfirmada: true, bonoDevuelto: true }, normal), 'Cancelada · sesión devuelta a tu bono ✓');
  assert.equal(mensajeTrasCancelar({ eraConfirmada: true }, normal), 'Cancelada: la sesión no se devuelve');
  assert.equal(
    mensajeTrasCancelar({ eraConfirmada: true, recuperacionCreada: true, recuperacionCaducaEl: '2026-10-31' }, normal),
    'Cancelada · tienes una clase para recuperar hasta el el 31/10 ✓',
  );
});

test('una clase fija: nunca habla de «sesión devuelta» ni de «no se devuelve», dice que su clase fija sigue', () => {
  const sinNada = mensajeTrasCancelar({ eraConfirmada: true }, fija);
  assert.equal(sinNada, 'Cancelada solo esta semana · tu clase fija sigue activa ✓');
  assert.doesNotMatch(sinNada, /devuel/);
  // Aunque una respuesta rara trajera `bonoDevuelto`, una clase fija no toca el bono.
  assert.doesNotMatch(mensajeTrasCancelar({ eraConfirmada: true, bonoDevuelto: true }, fija), /bono/);
});

test('una clase fija cancelada a tiempo con cuota limitada: se guarda una recuperación y lo dice', () => {
  assert.equal(
    mensajeTrasCancelar({ eraConfirmada: true, recuperacionCreada: true, recuperacionCaducaEl: '2026-10-31' }, fija),
    'Cancelada solo esta semana · tienes una clase para recuperar hasta el el 31/10 ✓',
  );
  assert.match(
    mensajeTrasCancelar({ eraConfirmada: true, recuperacionAlCerrarSemana: true }, fija),
    /^Cancelada solo esta semana · si no usas ese hueco esta semana/,
  );
});

test('«la semana es la ventana»: no hay recuperación, y se le dice que puede reservar otra clase hasta el domingo', () => {
  const normalConVentana = mensajeTrasCancelar({ eraConfirmada: true, recuperacionSoloEstaSemana: true }, normal);
  assert.equal(normalConVentana, 'Cancelada · puedes reservar otra clase de esta semana, hasta el domingo ✓');
  assert.equal(
    mensajeTrasCancelar({ eraConfirmada: true, recuperacionSoloEstaSemana: true }, fija),
    'Cancelada solo esta semana · puedes reservar otra clase de esta semana, hasta el domingo ✓',
  );
  assert.doesNotMatch(normalConVentana, /recuperar ✓|tienes una clase/);
});

const pase = (id: string, o: Partial<Parameters<typeof pagoDeReserva>[1][number]> = {}) =>
  ({ id, estado: 'activo' as const, tipoPlan: 'MENSUAL' as const, creditosTotales: Infinity, ...o });
const bonoDe = (id: string) => pase(id, { tipoPlan: 'BONO', creditosTotales: 8 });

test('con qué se pagó: manda lo que guarda la reserva', () => {
  assert.equal(pagoDeReserva('b', [pase('c'), bonoDe('b')]), 'bono');
  // Un bono ya gastado sigue constando como el que la pagó.
  assert.equal(pagoDeReserva('b', [pase('b', { tipoPlan: 'BONO', creditosTotales: 8, estado: 'agotado' })]), 'bono');
  assert.equal(pagoDeReserva('c', [pase('c'), bonoDe('b')]), 'sin-sesion');
  // Apunta a un pase que no viaja: no se sabe qué era.
  assert.equal(pagoDeReserva('otro', [pase('c', { limiteSemanal: 2 }), bonoDe('b')]), 'sin-sesion');
});

test('sin apunte no se infiere que gastara un bono', () => {
  assert.equal(pagoDeReserva(null, [bonoDe('b')]), 'sin-sesion');
  assert.equal(pagoDeReserva(undefined, [pase('b', { tipoPlan: 'BONO', creditosTotales: 8, estado: 'expirado' })]), 'sin-sesion');
  assert.equal(pagoDeReserva(null, [pase('c'), bonoDe('b')]), 'sin-sesion');
  assert.equal(pagoDeReserva(null, []), 'sin-sesion');
});

test('el cupo solo se menciona con cuotas vivas, con tope y que cubren esa clase', () => {
  assert.equal(pagoDeReserva(null, [pase('c', { limiteSemanal: 2 })], 'reformer'), 'cuota-con-tope');
  assert.equal(pagoDeReserva(null, [pase('c', { limitePorTipo: { reformer: 1 } })], 'reformer'), 'cuota-con-tope');
  // De otra actividad o ya caducada: no es la que cubre esta clase.
  assert.equal(pagoDeReserva(null, [pase('c', { limitePorTipo: { yoga: 1 } })], 'reformer'), 'sin-sesion');
  assert.equal(pagoDeReserva(null, [pase('y', { limiteSemanal: 2, tiposClaseIds: ['yoga'] })], 'reformer'), 'sin-sesion');
  assert.equal(pagoDeReserva(null, [pase('c', { limiteSemanal: 2, estado: 'expirado' })], 'reformer'), 'sin-sesion');
  // Dos que la cubren y solo una con tope: no se sabe cuál fue.
  assert.equal(pagoDeReserva(null, [pase('c', { limiteMensual: 8 }), pase('d')], 'reformer'), 'sin-sesion');
});

const NI_UNA = { devuelveBono: false, gastaClase: false, devolucionPosible: true };
const LAS_DOS = { devuelveBono: true, gastaClase: true, devolucionPosible: true };

test('el aviso previo distingue ilimitada, cuota con tope y bono', () => {
  for (const aTiempo of [true, false]) {
    assert.match(avisoAntesDeCancelar('bono', aTiempo, 12, NI_UNA).texto, /sesión/);
    for (const pago of ['sin-sesion', 'cuota-con-tope'] as const) {
      const a = avisoAntesDeCancelar(pago, aTiempo, 12, NI_UNA);
      assert.doesNotMatch(a.texto + a.boton, /bono|sesión/);
    }
    assert.match(avisoAntesDeCancelar('cuota-con-tope', aTiempo, 12, NI_UNA).texto, /cupo/);
    assert.doesNotMatch(avisoAntesDeCancelar('sin-sesion', aTiempo, 12, NI_UNA).texto, /cupo/);
  }
  assert.match(avisoAntesDeCancelar('sin-sesion', false, 8, NI_UNA).texto, /^Quedan menos de 8 h/);
});

test('con la regla decidida no se habla de probabilidades, y cada estudio oye la suya (I-017)', () => {
  const tarde = (pago: 'bono' | 'cuota-con-tope', regla: typeof NI_UNA) => avisoAntesDeCancelar(pago, false, 8, regla).texto;
  assert.equal(tarde('bono', NI_UNA), 'Quedan menos de 8 h: la sesión de tu bono no se devuelve.');
  assert.equal(tarde('bono', LAS_DOS), 'Quedan menos de 8 h, pero la sesión se devuelve a tu bono.');
  assert.equal(tarde('cuota-con-tope', NI_UNA), 'Quedan menos de 8 h: esta clase no cuenta en el cupo de tu cuota.');
  assert.equal(tarde('cuota-con-tope', LAS_DOS), 'Quedan menos de 8 h: esta clase cuenta igualmente en el cupo de tu cuota.');
  for (const pago of ['bono', 'cuota-con-tope'] as const) {
    for (const aTiempo of [true, false]) assert.doesNotMatch(avisoAntesDeCancelar(pago, aTiempo, 8, NI_UNA).texto, /probable|deber|puede/);
  }
  // Para el bono, la misma respuesta que la web (`pierdeBonoAlCancelar`).
  const inicio = '2026-11-05T18:00:00Z';
  for (const horasAntes of [1, 7.9, 9, 30]) {
    for (const devuelve of [true, false]) {
      const ahora = new Date(Date.parse(inicio) - horasAntes * 36e5);
      const texto = avisoAntesDeCancelar('bono', horasAntes >= 8, 8, { ...NI_UNA, devuelveBono: devuelve }).texto;
      assert.equal(/no se devuelve/.test(texto), pierdeBonoAlCancelar('CONFIRMADA', inicio, ahora, 8, devuelve), `${horasAntes} h, devuelve ${devuelve}`);
    }
  }
});

test('gasta cupo solo la cuota que lo tiene puesto, y nunca lo que pagó un bono o una recuperación', () => {
  const gasta = pase('c', { gastaClaseSiCancelaTarde: true } as never);
  assert.equal(gastaClaseSiEsTarde(null, [gasta], 'reformer'), true);
  assert.equal(gastaClaseSiEsTarde(null, [pase('c')], 'reformer'), false);
  assert.equal(gastaClaseSiEsTarde('b', [gasta], 'reformer'), false);
  // Pagada con recuperación: no se habla de cupo ni de bono.
  assert.equal(pagoDeReserva(null, [pase('c', { limiteSemanal: 2 })], 'reformer', true), 'sin-sesion');
  assert.equal(pagoDeReserva('b', [bonoDe('b')], 'reformer', true), 'bono');
  assert.equal(gastaClaseSiEsTarde(null, [{ ...gasta, tiposClaseIds: ['yoga'] }], 'reformer'), false);
  assert.equal(gastaClaseSiEsTarde(null, [{ ...gasta, estado: 'expirado' as const }], 'reformer'), false);
  // El ajuste de la tarifa llega hasta el pase de la app.
  const sus = { id: 's', socioId: 'so', studioId: 'st', planId: 'p', estado: 'ACTIVA', fechaInicio: '2026-01-01', fechaFin: null, sesionesRestantes: null };
  const plan = { id: 'p', nombre: 'Mix 4', sesiones: null, precio: 60, tipo: 'MENSUAL', limiteMensual: 4 };
  const de = (extra: object) => bonoDeSuscripcion(sus as never, { ...plan, ...extra } as never, Date.parse('2026-09-01'));
  assert.equal(gastaClaseSiEsTarde(null, [de({ cancelacionTardiaGastaClase: true })], 'reformer'), true);
  assert.equal(gastaClaseSiEsTarde(null, [de({})], 'reformer'), false);
});

test('tras cancelar, a quien no gasta sesiones no se le dice que «no se devuelve»', () => {
  assert.equal(mensajeTrasCancelar({ eraConfirmada: true }, { ...normal, pago: 'sin-sesion' }), 'Cancelada ✓');
  assert.equal(mensajeTrasCancelar({ eraConfirmada: true }, { ...normal, pago: 'bono' }), 'Cancelada: la sesión no se devuelve');
  // Si el servidor sí devolvió una sesión, se dice aunque el cálculo previo fuera otro.
  assert.equal(mensajeTrasCancelar({ eraConfirmada: true, bonoDevuelto: true }, { ...normal, pago: 'sin-sesion' }), 'Cancelada · sesión devuelta a tu bono ✓');
});

test('no se promete la devolución que el servidor no va a hacer: bono renovado, caducado o borrado', () => {
  const b = (o: object = {}) => [{ id: 'b', estado: 'activo' as const, tipoPlan: 'BONO' as const, creditosTotales: 10, creditosUsados: 8, sesionesDelPlan: 10, ...o }];
  assert.equal(admiteDevolucion('b', b()), true);
  assert.equal(admiteDevolucion('b', b({ estado: 'agotado', creditosUsados: 10 })), true);
  // Renovado: quedan 12 de un plan de 10, y `devolver_sesion_bono_por_reserva` no suma.
  assert.equal(admiteDevolucion('b', b({ creditosTotales: 12, creditosUsados: 0 })), false);
  assert.equal(admiteDevolucion('b', b({ creditosUsados: 0 })), false);
  assert.equal(admiteDevolucion('b', b({ estado: 'expirado' })), false);
  assert.equal(admiteDevolucion('b', b({ tipoPlan: null })), false);
  assert.equal(admiteDevolucion('otro', b()), false);
  const sin = { ...NI_UNA, devolucionPosible: false };
  assert.equal(avisoAntesDeCancelar('bono', true, 8, sin).texto, 'Estás dentro del plazo de cancelación.');
  assert.equal(avisoAntesDeCancelar('bono', false, 8, { ...sin, devuelveBono: true }).texto, 'Quedan menos de 8 h: estás fuera del plazo.');
  assert.equal(avisoAntesDeCancelar('bono', false, 8, sin).texto, 'Quedan menos de 8 h: la sesión de tu bono no se devuelve.');
});

test('con una cuota repartida y otra que no coinciden no se sabe cuál se apuntó', () => {
  const gasta = pase('c', { limiteSemanal: 2, gastaClaseSiCancelaTarde: true } as never);
  const repartida = pase('r', { reparto: [{ id: 'g', sesiones: 4, tipos: ['reformer'] }] } as never);
  assert.equal(gastaClaseSiEsTarde(null, [gasta, repartida], 'reformer'), null);
  assert.equal(gastaClaseSiEsTarde(null, [gasta, pase('d')], 'reformer'), true);
  assert.equal(avisoAntesDeCancelar('cuota-con-tope', false, 8, { ...NI_UNA, gastaClase: null }).texto, 'Quedan menos de 8 h: estás fuera del plazo.');
});
