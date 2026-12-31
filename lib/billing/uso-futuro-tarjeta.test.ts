import test from 'node:test';
import assert from 'node:assert/strict';
import { guardadoSegunIdentidad, setupFutureUsageCheckout } from './uso-futuro-tarjeta.ts';

// Tabla de verdad de "¿este pago autoriza cargos futuros?" — decide tanto el
// texto legal que Stripe pinta en el Payment Element como si el webhook
// guarda la tarjeta (metodoReutilizableDe exige 'off_session').

test('MENSUAL: la renovación automática necesita la tarjeta off-session', () => {
  assert.equal(setupFutureUsageCheckout('MENSUAL'), 'off_session');
});

test('PUNTUAL (clase suelta): sin cargos futuros, sin texto legal de más', () => {
  assert.equal(setupFutureUsageCheckout('PUNTUAL'), undefined);
});

test('BONO: se consume por sesiones, no se renueva solo', () => {
  assert.equal(setupFutureUsageCheckout('BONO'), undefined);
});

test('sin titular demostrada no se promete un guardado que se va a descartar', () => {
  const cuota = { usoFuturo: 'off_session' as const, avisar: false };
  const donde = 'https://ejemplo.test/portal/x/perfil/pago';
  const conFicha = guardadoSegunIdentidad(cuota, { hayFicha: true, titularDemostrada: false, dondeGuardarla: donde });
  assert.equal(conFicha.usoFuturo, undefined);
  assert.match(conFicha.aviso!, /no guarda tu tarjeta.*perfil\/pago/);
  // Invitada sin ficha: su ficha puede nacer de este pago, así que se pide y se avisa de la condición.
  const invitada = guardadoSegunIdentidad(cuota, { hayFicha: false, titularDemostrada: false, dondeGuardarla: donde });
  assert.equal(invitada.usoFuturo, 'off_session');
  assert.match(invitada.aviso!, /Si ya tenías ficha/);
  assert.deepEqual(guardadoSegunIdentidad(cuota, { hayFicha: true, titularDemostrada: true, dondeGuardarla: donde }), cuota);
  // Un bono no anunciaba guardado: sigue sin aviso.
  const bono = { usoFuturo: undefined, avisar: false };
  assert.deepEqual(guardadoSegunIdentidad(bono, { hayFicha: true, titularDemostrada: false, dondeGuardarla: donde }), bono);
});
