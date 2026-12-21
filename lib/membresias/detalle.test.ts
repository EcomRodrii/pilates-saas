import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Reserva, Sesion } from '../types.ts';
import type { MovimientoBonoVista } from '../student/movimientos-bono.ts';
import { AVISO_HISTORIAL, COBERTURA_TEXTO, coberturaDe, estadoHistorial, estadoReservaTexto, reservasDeMembresia, textoMovimientoEquipo } from './detalle.ts';

const AHORA = Date.parse('2026-12-21T10:00:00Z');
const sus = { id: 'sus-bono', socioId: 'soc-ana' };
const tipos = [{ id: 'tc-ref', nombre: 'Reformer' }];
const ses = (id: string, inicio: string, extra: Partial<Sesion> = {}) => ({ id, inicio, tipoClaseId: 'tc-ref', cancelada: false, ...extra }) as Sesion;
const res = (id: string, sesionId: string, extra: Partial<Reserva> = {}) =>
  ({ id, sesionId, socioId: 'soc-ana', estado: 'CONFIRMADA', bonoSuscripcionId: null, ...extra }) as Reserva;

test('coberturaDe: esta membresía, otro bono o, si no consta el bono, cobertura no identificada', () => {
  assert.equal(coberturaDe({ bonoSuscripcionId: 'sus-bono' }, 'sus-bono'), 'esta');
  assert.equal(coberturaDe({ bonoSuscripcionId: 'sus-otro' }, 'sus-bono'), 'otro-bono');
  assert.equal(coberturaDe({ bonoSuscripcionId: null }, 'sus-bono'), 'no-identificada');
  assert.equal(coberturaDe({}, 'sus-bono'), 'no-identificada');
});

test('próximas: solo las suyas, vivas, de clases no canceladas y en orden', () => {
  const sesiones = [
    ses('s1', '2026-12-23T09:00:00Z'), ses('s2', '2026-12-22T09:00:00Z'), ses('s3', '2026-12-24T09:00:00Z', { cancelada: true }),
    ses('s4', '2026-12-25T09:00:00Z'), ses('s5', '2026-12-26T09:00:00Z'),
  ];
  const reservas = [
    res('r1', 's1', { bonoSuscripcionId: 'sus-bono' }),
    res('r2', 's2', { estado: 'LISTA_ESPERA' }),
    res('r3', 's3', { bonoSuscripcionId: 'sus-bono' }), // clase cancelada
    res('r4', 's4', { estado: 'CANCELADA', bonoSuscripcionId: 'sus-bono' }), // ya cancelada
    res('r5', 's5', { socioId: 'soc-otra', bonoSuscripcionId: 'sus-bono' }), // de otra persona
  ];
  const { proximas } = reservasDeMembresia({ suscripcion: sus, reservas, sesiones, tiposClase: tipos, ahoraMs: AHORA });
  assert.deepEqual(proximas.map(p => [p.id, p.cubre]), [['r2', 'no-identificada'], ['r1', 'esta']]);
  assert.equal(proximas[0].clase, 'Reformer');
});

test('gastadas: solo las pasadas que gastaron de esta membresía, la más reciente primero y con tope', () => {
  const sesiones = Array.from({ length: 7 }, (_, i) => ses(`p${i}`, `2026-12-0${i + 1}T09:00:00Z`));
  const reservas = [
    ...sesiones.map((s, i) => res(`g${i}`, s.id, { estado: 'ASISTIDA', bonoSuscripcionId: 'sus-bono' })),
    res('cuota', 'p0', { estado: 'ASISTIDA', bonoSuscripcionId: null }),
  ];
  const { gastadas, proximas } = reservasDeMembresia({ suscripcion: sus, reservas, sesiones, tiposClase: [], ahoraMs: AHORA, maxGastadas: 3 });
  assert.equal(proximas.length, 0);
  assert.deepEqual(gastadas.map(g => g.id), ['g6', 'g5', 'g4']);
  assert.equal(gastadas[0].clase, 'Clase');
});

test('una reserva de una sesión que no está cargada no se inventa', () => {
  const { proximas, gastadas } = reservasDeMembresia({ suscripcion: sus, reservas: [res('r1', 'no-existe')], sesiones: [], tiposClase: [], ahoraMs: AHORA });
  assert.equal(proximas.length + gastadas.length, 0);
});

const mov = (extra: Partial<MovimientoBonoVista>): MovimientoBonoVista => ({ id: 'm', clase: 'consumo', delta: -1, saldoDespues: 7, fecha: '2026-12-20T10:00:00Z', ...extra });

test('textos del libro para el equipo, en tercera persona', () => {
  assert.deepEqual(textoMovimientoEquipo(mov({ clase: 'compra', delta: 10 })), { cifra: '+10', titulo: 'Bono activado', detalle: null });
  assert.equal(textoMovimientoEquipo(mov({ clase: 'apertura', delta: 4 })).cifra, '4');
  const c = textoMovimientoEquipo(mov({ estadoReserva: 'NO_ASISTIO', claseInfo: { nombre: 'Reformer', inicio: '2026-12-18T09:00:00Z', fecha: '2026-12-18' } }));
  assert.equal(c.cifra, '−1');
  assert.match(c.titulo, /^Reformer · /);
  assert.equal(c.detalle, 'No asistió');
  assert.equal(textoMovimientoEquipo(mov({ clase: 'devolucion', delta: 1, claseCancelada: true })).titulo, 'Devuelta: se canceló la clase');
  assert.equal(textoMovimientoEquipo(mov({ clase: 'devolucion', delta: 1, estadoReserva: 'CANCELADA', canceladaTarde: false })).titulo, 'Devuelta: cancelada a tiempo');
  assert.equal(textoMovimientoEquipo(mov({ clase: 'ajuste', delta: 2 })).titulo, 'Ajuste del saldo');
});

test('estadoReservaTexto distingue la cancelación fuera de plazo', () => {
  assert.equal(estadoReservaTexto('CANCELADA', true), 'Cancelada fuera de plazo');
  assert.equal(estadoReservaTexto('CANCELADA', null), 'Cancelada');
  assert.equal(estadoReservaTexto('OTRO', null), null);
});

test('un bono con saldo y sin movimientos no se presenta como cero: es «sin registro»', () => {
  // Caso real de la auditoría del motor: bonos vivos con saldo y ningún movimiento (ledger_conciliacion con fila).
  const e = estadoHistorial({ movimientosCargados: 0, hayMas: false, cuadra: false, historialCompleto: true });
  assert.equal(e, 'sin-registro');
  assert.match(AVISO_HISTORIAL[e]!, /no cero/);
});

test('historial que no suma el saldo vigente: avisa sin pedir que se ajuste para cuadrar', () => {
  const e = estadoHistorial({ movimientosCargados: 2, hayMas: false, cuadra: false, historialCompleto: true });
  assert.equal(e, 'no-explica');
  assert.match(AVISO_HISTORIAL[e]!, /Vale el saldo vigente/);
  // También si empieza con apertura: el descuadre manda sobre el «parcial».
  assert.equal(estadoHistorial({ movimientosCargados: 2, hayMas: false, cuadra: false, historialCompleto: false }), 'no-explica');
});

test('historial con apertura que cuadra es «parcial»; el que cuadra entero, «completo»', () => {
  assert.equal(estadoHistorial({ movimientosCargados: 3, hayMas: false, cuadra: true, historialCompleto: false }), 'parcial');
  assert.equal(estadoHistorial({ movimientosCargados: 3, hayMas: false, cuadra: true, historialCompleto: true }), 'completo');
  // Una primera página vacía con más detrás no es «sin registro».
  assert.equal(estadoHistorial({ movimientosCargados: 0, hayMas: true, cuadra: true, historialCompleto: true }), 'completo');
  assert.equal(AVISO_HISTORIAL.completo, null);
});

test('nunca se afirma «sin gastar saldo»: sin bono registrado, la cobertura no está identificada', () => {
  assert.equal(COBERTURA_TEXTO[coberturaDe({ bonoSuscripcionId: null }, 'sus-bono')], 'Cobertura no identificada');
  assert.ok(!Object.values(COBERTURA_TEXTO).some(t => /sin gastar/i.test(t)));
});

test('gastadas: una cancelación (devuelta o no consta) y una clase cancelada no figuran como consumo neto', () => {
  const sesiones = [
    ses('c1', '2026-12-01T09:00:00Z'), ses('c2', '2026-12-02T09:00:00Z'), ses('c3', '2026-12-03T09:00:00Z', { cancelada: true }),
    ses('c4', '2026-12-04T09:00:00Z'), ses('c5', '2026-12-05T09:00:00Z'),
  ];
  const reservas = [
    res('a-tiempo', 'c1', { estado: 'CANCELADA', bonoSuscripcionId: 'sus-bono' }),
    res('tarde', 'c2', { estado: 'CANCELADA', canceladaTardia: true, bonoSuscripcionId: 'sus-bono' } as Partial<Reserva>),
    res('clase-cancelada', 'c3', { estado: 'ASISTIDA', bonoSuscripcionId: 'sus-bono' }),
    res('no-vino', 'c4', { estado: 'NO_ASISTIO', bonoSuscripcionId: 'sus-bono' }),
    res('asistio', 'c5', { estado: 'ASISTIDA', bonoSuscripcionId: 'sus-bono' }),
  ];
  const { gastadas } = reservasDeMembresia({ suscripcion: sus, reservas, sesiones, tiposClase: [], ahoraMs: AHORA });
  assert.deepEqual(gastadas.map(g => g.id), ['asistio', 'no-vino']);
});
