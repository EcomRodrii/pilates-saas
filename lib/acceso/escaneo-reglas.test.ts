import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aplicarDecision, aplicarDeshacer, aplicarMarcado, entradaPrevia, seCierraSolo } from './escaneo-reglas.ts';
import type { RespuestaDecision, RespuestaEscaneo } from './escanear-servidor.ts';

const base: RespuestaEscaneo = {
  escaneoId: 11, veredicto: 'REVISAR', motivo: 'PENDIENTE_APROBACION', alumna: { nombre: 'María', foto: null },
  clase: null, otraClase: null, candidatas: [], tipoAcceso: 'RESERVA', plazaFija: null, estadoReserva: 'PENDIENTE',
  reservaId: 'res-1', avisos: [], yaEntroEn: null, asistenciaMarcada: false, asistenciaAlTerminar: false,
  errorAsistencia: null, puerta: 'sin-kisi', acciones: ['APROBAR', 'NO_PERMITIR'], claseEmpezada: false,
};

test('seCierraSolo: solo un 🟢 sin «ya había entrado» y sin puerta por abrir', () => {
  assert.equal(seCierraSolo({ veredicto: 'PERMITIDO', motivo: 'RESERVA_CONFIRMADA', puerta: 'sin-kisi' }), true);
  assert.equal(seCierraSolo({ veredicto: 'PERMITIDO', motivo: 'RESERVA_CONFIRMADA', puerta: 'abierta' }), true);
  assert.equal(seCierraSolo({ veredicto: 'PERMITIDO', motivo: 'YA_ENTRO', puerta: 'sin-kisi' }), false);
  assert.equal(seCierraSolo({ veredicto: 'PERMITIDO', motivo: 'RESERVA_CONFIRMADA', puerta: 'disponible' }), false);
  // La puerta no respondió: hay que leerlo y poder reintentar.
  assert.equal(seCierraSolo({ veredicto: 'PERMITIDO', motivo: 'RESERVA_CONFIRMADA', puerta: 'fallo' }), false);
  assert.equal(seCierraSolo({ veredicto: 'REVISAR', motivo: 'PENDIENTE_APROBACION', puerta: 'sin-kisi' }), false);
  assert.equal(seCierraSolo({ veredicto: 'DENEGADO', motivo: 'RESERVA_CANCELADA', puerta: 'sin-kisi' }), false);
});

test('aplicarDecision: dejar pasar marcando asistencia la deja ASISTIDA y quita las acciones', () => {
  const d: RespuestaDecision = {
    escaneoId: 12, veredicto: 'PERMITIDO', motivo: 'RESERVA_CONFIRMADA', asistenciaMarcada: true,
    asistenciaAlTerminar: false, errorAsistencia: null, puerta: 'disponible',
  };
  const r = aplicarDecision(base, d);
  assert.equal(r.escaneoId, 12);
  assert.equal(r.veredicto, 'PERMITIDO');
  assert.equal(r.estadoReserva, 'ASISTIDA');
  assert.equal(r.puerta, 'disponible');
  assert.deepEqual(r.acciones, []);
  assert.equal(r.alumna?.nombre, 'María');
});

test('aplicarDecision: dejar pasar en una clase sin lista la deja CONFIRMADA', () => {
  const r = aplicarDecision(base, {
    escaneoId: 12, veredicto: 'PERMITIDO', motivo: 'RESERVA_CONFIRMADA', asistenciaMarcada: false,
    asistenciaAlTerminar: true, errorAsistencia: null, puerta: 'sin-kisi',
  });
  assert.equal(r.estadoReserva, 'CONFIRMADA');
  assert.equal(r.asistenciaAlTerminar, true);
});

test('aplicarDecision: «No permitir acceso» conserva el estado de la reserva', () => {
  const r = aplicarDecision(base, {
    escaneoId: 12, veredicto: 'DENEGADO', motivo: 'PENDIENTE_APROBACION', asistenciaMarcada: false,
    asistenciaAlTerminar: false, errorAsistencia: null, puerta: 'sin-kisi',
  });
  assert.equal(r.veredicto, 'DENEGADO');
  assert.equal(r.estadoReserva, 'PENDIENTE');
  assert.deepEqual(r.acciones, []);
});

test('aplicarDeshacer: sin marcar y con la reserva confirmada', () => {
  const r = aplicarDeshacer({ ...base, veredicto: 'PERMITIDO', asistenciaMarcada: true, estadoReserva: 'ASISTIDA' });
  assert.equal(r.asistenciaMarcada, false);
  assert.equal(r.estadoReserva, 'CONFIRMADA');
  assert.equal(r.veredicto, 'PERMITIDO');
  assert.equal(r.reservaId, 'res-1', 'sigue siendo la misma reserva (por si se vuelve a marcar)');
  assert.equal(r.escaneoId, 11);
});

test('aplicarDecision: si no se pudo marcar, la tarjeta lo dice y la reserva sigue CONFIRMADA', () => {
  const r = aplicarDecision(base, {
    escaneoId: 12, veredicto: 'PERMITIDO', motivo: 'RESERVA_CONFIRMADA', asistenciaMarcada: false,
    asistenciaAlTerminar: false, errorAsistencia: 'La reserva no está confirmada', puerta: 'sin-kisi',
  });
  assert.equal(r.errorAsistencia, 'La reserva no está confirmada');
  assert.equal(r.estadoReserva, 'CONFIRMADA');
  assert.deepEqual(r.acciones, []);
});

test('entradaPrevia: sin lista vale cualquier entrada admitida; con lista, solo la que marcó asistencia', () => {
  const fallida = { ocurrido_en: '2026-09-29T15:50:00Z', asistencia_marcada: false };
  const marcada = { ocurrido_en: '2026-09-29T15:52:00Z', asistencia_marcada: true };
  assert.equal(entradaPrevia([], false), null);
  assert.equal(entradaPrevia([fallida, marcada], false), fallida.ocurrido_en);
  // La asistencia falló: releer es como se reintenta.
  assert.equal(entradaPrevia([fallida], true), null);
  // Marcada y luego deshecha: la reserva vuelve a CONFIRMADA, pero ya entró.
  assert.equal(entradaPrevia([fallida, marcada], true), marcada.ocurrido_en);
});

test('con la asistencia por marcar la tarjeta espera; al confirmarla queda marcada y la puerta como estaba', () => {
  const r = { veredicto: 'PERMITIDO', motivo: 'RESERVA_CONFIRMADA', puerta: 'sin-kisi', porMarcar: true, asistenciaMarcada: false, estadoReserva: 'CONFIRMADA' } as const;
  assert.equal(seCierraSolo(r), false);
  const tras = aplicarMarcado(r as unknown as Parameters<typeof aplicarMarcado>[0]);
  assert.equal(tras.porMarcar, false);
  assert.equal(tras.asistenciaMarcada, true);
  assert.equal(tras.estadoReserva, 'ASISTIDA');
  assert.equal(tras.puerta, 'sin-kisi');
});
