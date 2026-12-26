import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plazaPorDelante, tienePlaza } from './plaza.ts';
import { disponibilidad } from './maquina-reserva.ts';
import { claseDelMomento, clasesConPlazaProximas } from './momento-inicio.ts';
import { diasConReserva, primerDiaConClases } from './horario-dias.ts';
import { reservadasConBono } from './bonos-vista.ts';
import { decidirOrdenAviso } from './accion-pendiente.ts';
import type { Clase, EstadoReserva, Reserva } from './tipos.ts';

// Incidencia del 26-dic-2026: recepción pulsa «Vino» y la clase desaparece de la app de la alumna, aunque su reserva
// sigue viva. Se pasa lista desde una hora antes de empezar, así que pasa con la clase todavía por darse.
const hoy = '2026-12-28';
const clase = {
  id: 'cl1', nombre: 'Reformer', fecha: hoy, hora: '18:00', duracionMin: 55,
  inicio: '2026-12-28T17:00:00Z', fin: '2026-12-28T17:55:00Z',
  plazasLibres: 3, plazasTotales: 8, instructoraId: 'i1', tipoClaseId: 't1', sala: 'Sala 1',
} as Clase;
const reserva = (estado: EstadoReserva) => [{ id: 'res1', claseId: 'cl1', alumnaId: 's1', estado, bonoId: 'b1' }] as Reserva[];
const enMin = (m: number) => Date.parse(clase.inicio) + m * 60_000;

const pantallas = (estado: EstadoReserva, ahoraMs: number) => {
  const r = reserva(estado);
  return {
    porDelante: plazaPorDelante(estado, clase, hoy, ahoraMs),
    inicio: claseDelMomento(r, [clase], hoy, ahoraMs)?.cuando ?? null,
    horario: disponibilidad(clase, r, true),
    ofrecidaComoHueco: clasesConPlazaProximas([clase], r, hoy, ahoraMs).total,
    diaMarcado: diasConReserva(r, [clase]).has(hoy),
    conSuBono: reservadasConBono(r, [clase], 'b1', ahoraMs, hoy).length,
  };
};

test('pasar lista no cambia lo que ve la alumna antes ni durante la clase', () => {
  for (const min of [-60, -20, 0, 20, 54]) {
    assert.deepEqual(pantallas('asistida', enMin(min)), pantallas('confirmada', enMin(min)), `minuto ${min}`);
  }
  assert.deepEqual(pantallas('asistida', enMin(-20)), {
    porDelante: true, inicio: 'hoy', horario: 'reservada', ofrecidaComoHueco: 0, diaMarcado: true, conSuBono: 1,
  });
});

test('al terminar deja de ser «próxima»', () => {
  assert.equal(plazaPorDelante('asistida', clase, hoy, enMin(55)), false);
  assert.equal(claseDelMomento(reserva('asistida'), [clase], hoy, enMin(55)), null);
});

test('deshacer «Vino» la deja como estaba, y «No vino» y cancelada no tienen plaza', () => {
  assert.equal(tienePlaza('confirmada'), true);
  for (const e of ['no-asistida', 'cancelada', 'en-espera'] as const) {
    assert.equal(tienePlaza(e), false, e);
    assert.equal(plazaPorDelante(e, clase, hoy, enMin(-20)), false, e);
  }
});

test('sin reloj todavía, una asistida de hoy no asoma como próxima', () => {
  assert.equal(plazaPorDelante('asistida', clase, hoy, null), false);
  assert.equal(plazaPorDelante('confirmada', clase, hoy, null), true);
});

test('el horario se queda en hoy mientras se da la suya, aunque ya le hayan pasado lista', () => {
  const manana = { ...clase, id: 'cl2', fecha: '2026-12-29', inicio: '2026-12-29T17:00:00Z', fin: '2026-12-29T17:55:00Z' };
  assert.deepEqual(primerDiaConClases([clase, manana], { hoy, ahoraMs: enMin(20), reservas: reserva('asistida') }), { dia: hoy, saltado: false });
});

test('«No puedo ir» desde un aviso, con la lista pasada: se le explica, ni cancela ni dice que no tiene reserva', () => {
  const r = decidirOrdenAviso({ tipo: 'no-puedo-ir', sesionId: 'cl1', slug: 'alma' }, reserva('asistida'), enMin(-20));
  assert.deepEqual(r, { tipo: 'aviso', texto: 'El estudio ya ha anotado que has venido a esa clase.' });
});
