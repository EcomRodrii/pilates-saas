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

const YO = { studioId: 'st-1', socioId: 'so-1', claseId: 'ses-1' };

test('reservar sola: sin una compra previa en este navegador, nada', () => {
  assert.equal(tomarReservaSola(YO, 1_000, memoria()), false);
});

test('reservar sola: un solo uso (un segundo intento o una recarga ya no vale)', () => {
  const a = memoria();
  anotarReservaSola(YO, 1_000, a);
  anotarReservaSola(YO, 1_001, a); // dos toques en el botón: sigue siendo una
  assert.equal(tomarReservaSola(YO, 2_000, a), true);
  assert.equal(tomarReservaSola(YO, 2_000, a), false);
});

test('reservar sola: de otra cuenta, estudio o clase no vale, y queda gastada', () => {
  for (const otra of [{ socioId: 'so-2' }, { studioId: 'st-2' }, { claseId: 'ses-2' }, { socioId: '' }]) {
    const a = memoria();
    anotarReservaSola(YO, 1_000, a);
    assert.equal(tomarReservaSola({ ...YO, ...otra }, 2_000, a), false, JSON.stringify(otra));
    assert.equal(tomarReservaSola(YO, 2_000, a), false, 'ya gastada');
  }
});

test('reservar sola: caduca, y un reloj hacia atrás no la alarga', () => {
  for (const ahora of [1_000 + VIDA_AUTO_MS, 999]) {
    const a = memoria();
    anotarReservaSola(YO, 1_000, a);
    assert.equal(tomarReservaSola(YO, ahora, a), false);
  }
});

test('un almacén roto no rompe nada: sin marca', () => {
  const roto = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); }, removeItem: () => { throw new Error('x'); } };
  anotarBonoParaEspera('st', 'ses', 'pi', 1, roto);
  assert.equal(bonoParaEsperaPendiente('st', 'ses', 2, roto), null);
  assert.equal(tomarReservaSola(YO, 2, roto), false);
});
