import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MARGEN_REPETICION_MS, aplicarDecision, aplicarDeshacer, comoRepeticionPropia, entradaApuntada, seCierraSolo } from './escaneo-reglas.ts';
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

test('releer el propio QR recién apuntado no alerta; otro aparato, otro QR, otra reserva o más tarde, sí', () => {
  const base = { motivo: 'RESERVA_CONFIRMADA', reservaId: 'res-1', asistenciaMarcada: true } as Parameters<typeof entradaApuntada>[1];
  const mia = entradaApuntada('QR-A', base, 1_000);
  const ya = { motivo: 'YA_ENTRO', reservaId: 'res-1', veredicto: 'PERMITIDO' } as Parameters<typeof comoRepeticionPropia>[2];
  assert.equal(comoRepeticionPropia(mia, 'QR-A', ya, 5_000).motivo, 'ENTRADA_REGISTRADA');
  assert.equal(comoRepeticionPropia(null, 'QR-A', ya, 5_000).motivo, 'YA_ENTRO', 'otro aparato no la conoce');
  assert.equal(comoRepeticionPropia(mia, 'QR-B', ya, 5_000).motivo, 'YA_ENTRO', 'otro QR');
  assert.equal(comoRepeticionPropia(mia, 'QR-A', { ...ya, reservaId: 'res-2' }, 5_000).motivo, 'YA_ENTRO', 'otra reserva');
  assert.equal(comoRepeticionPropia(mia, 'QR-A', ya, 1_001 + MARGEN_REPETICION_MS).motivo, 'YA_ENTRO', 'pasado el margen');
  // Lo que el servidor niega no se suaviza: un QR sustituido sigue diciéndolo.
  const revocado = { ...ya, motivo: 'QR_SUSTITUIDO', veredicto: 'DENEGADO' } as typeof ya;
  assert.equal(comoRepeticionPropia(mia, 'QR-A', revocado, 5_000).motivo, 'QR_SUSTITUIDO');
  // Lo que este aparato no apuntó no cuenta como suyo.
  assert.equal(entradaApuntada('QR-A', { ...base, asistenciaMarcada: false }, 1_000), null);
  assert.equal(entradaApuntada('QR-A', { ...base, motivo: 'YA_ENTRO' }, 1_000), null);
  assert.equal(seCierraSolo({ veredicto: 'PERMITIDO', motivo: 'ENTRADA_REGISTRADA', puerta: 'sin-kisi' }), true);
});

