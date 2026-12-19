import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  VIDA_AUTO_MS, VIDA_ESPERA_MS, anotarBonoParaEspera, anotarReservaSola, bonoParaEsperaPendiente, olvidarBonoParaEspera,
  tomarReservaSola,
} from './marcas-reserva.ts';

const memoria = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } };
};

test('bono para la espera: solo para la misma clase y estudio, y caduca', () => {
  const a = memoria();
  anotarBonoParaEspera('st-1', 'ses-1', 'pi_1', 1_000, a);
  assert.equal(bonoParaEsperaPendiente('st-1', 'ses-1', 2_000, a), 'pi_1');
  assert.equal(bonoParaEsperaPendiente('st-1', 'ses-2', 2_000, a), null, 'otra clase');
  assert.equal(bonoParaEsperaPendiente('st-2', 'ses-1', 2_000, a), null, 'otro estudio');
  assert.equal(bonoParaEsperaPendiente('st-1', 'ses-1', 1_000 + VIDA_ESPERA_MS, a), null, 'caducada');
  assert.equal(bonoParaEsperaPendiente('st-1', 'ses-1', 2_000, a), null, 'la caducada se borra');
  anotarBonoParaEspera('st-1', 'ses-1', 'pi_2', 1_000, a);
  olvidarBonoParaEspera(a);
  assert.equal(bonoParaEsperaPendiente('st-1', 'ses-1', 2_000, a), null);
});

test('reservar sola: un solo uso, de la misma clase y reciente; sin marca, nada', () => {
  const a = memoria();
  assert.equal(tomarReservaSola('ses-1', 1_000, a), false, 'un enlace con ?reservar=auto no basta');
  anotarReservaSola('ses-1', 1_000, a);
  assert.equal(tomarReservaSola('ses-2', 2_000, a), false, 'otra clase (y la gasta)');
  assert.equal(tomarReservaSola('ses-1', 2_000, a), false, 'ya gastada');
  anotarReservaSola('ses-1', 1_000, a);
  assert.equal(tomarReservaSola('ses-1', 1_000 + VIDA_AUTO_MS, a), false, 'caducada');
  anotarReservaSola('ses-1', 1_000, a);
  assert.equal(tomarReservaSola('ses-1', 2_000, a), true);
  assert.equal(tomarReservaSola('ses-1', 2_000, a), false, 'una sola vez');
});

test('un almacén roto no rompe nada: sin marca', () => {
  const roto = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); }, removeItem: () => { throw new Error('x'); } };
  anotarBonoParaEspera('st', 'ses', 'pi', 1, roto);
  assert.equal(bonoParaEsperaPendiente('st', 'ses', 2, roto), null);
  assert.equal(tomarReservaSola('ses', 2, roto), false);
});
