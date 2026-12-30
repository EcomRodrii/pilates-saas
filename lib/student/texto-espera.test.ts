import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { proyectarClases } from './mapeo';
import { textoEsperaConBono, textoListaEspera } from './texto-espera';

test('sin plazo, la plaza entra sola: no se le pide aceptar nada', () => {
  for (const sin of [0, null, undefined]) assert.doesNotMatch(textoListaEspera(sin), /aceptar/);
});

test('con plazo se le dice cuánto tiene y qué pasa si no llega', () => {
  assert.match(textoListaEspera(30), /tienes 30 minutos para aceptarla; si no, pasa/);
  assert.match(textoListaEspera(60), /tienes 1 hora para/);
  assert.match(textoListaEspera(90), /tienes 1 hora y 30 minutos para/);
});

test('el plazo llega a la clase con la herencia del servidor: tipo, luego estudio, y si no, ninguno', () => {
  const de = (estudio: number | null, tipo: number | null) => proyectarClases({
    studio: { listaEsperaPlazoAceptacionMinutos: estudio },
    tiposClase: [{ id: 't', nombre: 'Reformer', listaEsperaPlazoAceptacionMinutos: tipo }],
    sesiones: [{ id: 's', inicio: '2030-01-07T09:00:00Z', fin: '2030-01-07T10:00:00Z', aforoMaximo: 4, tipoClaseId: 't', salaId: 'a' }],
  } as unknown as Parameters<typeof proyectarClases>[0])[0].plazoEsperaMin;
  assert.equal(de(60, 30), 30);
  assert.equal(de(60, null), 60);
  assert.equal(de(60, 0), 0);
  assert.equal(de(null, null), 0);
});

test('la lista blanca pública deja pasar el plazo del estudio', () => {
  assert.match(readFileSync('lib/db/supabase-data-admin.ts', 'utf8'), /listaEsperaPlazoAceptacionMinutos: r\.lista_espera_plazo_aceptacion_minutos \?\? 0/);
});

test('con bono: con plazo se le ofrece; sin plazo entra sola', () => {
  assert.match(textoEsperaConBono(120), /tienes 2 horas para aceptarla/);
  assert.doesNotMatch(textoEsperaConBono(120), /entras sola/);
  assert.match(textoEsperaConBono(0), /entras sola/);
});

test('si el estudio aprueba cada reserva, nadie entra solo: la plaza la da él', () => {
  for (const plazo of [0, null, 120]) {
    for (const texto of [textoListaEspera(plazo, true), textoEsperaConBono(plazo, true)]) {
      assert.match(texto, /el estudio aprueba cada reserva/);
      assert.doesNotMatch(texto, /entras sola|se libera una plaza|siguiente persona/);
      assert.equal(/para aceptarla/.test(texto), Boolean(plazo), texto);
    }
  }
  // Sin el ajuste, los textos de siempre.
  assert.equal(textoListaEspera(0, false), textoListaEspera(0));
  assert.equal(textoEsperaConBono(120, null), textoEsperaConBono(120));
});
