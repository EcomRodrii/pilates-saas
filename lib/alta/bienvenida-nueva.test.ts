import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ENTRADA_PRIMERA_CLASE, PROGRAMAS, PROGRAMAS_RECONOCIDOS, nacioConAltaNueva, origenDeSoftware, viaRecomendada } from './bienvenida-nueva.ts';
import { VERSIONES_ALTA } from './embudo.ts';
import { OPCIONES_SOFTWARE } from '../onboarding/asistente-rapido.ts';
import { analizarDeterminista } from '../migracion/clasificador.ts';
import { EJEMPLOS } from '../migracion/ejemplos.ts';

test('la ve quien se registró con el alta nueva (v2 o la de prueba), nunca una sede creada después', () => {
  assert.equal(nacioConAltaNueva('v2', null), true);
  assert.equal(nacioConAltaNueva('v2_prueba', null), true);
  assert.equal(nacioConAltaNueva('v1', null), false);
  assert.equal(nacioConAltaNueva(null, null), false);
  assert.equal(nacioConAltaNueva('v2', 'cadena-1'), false, 'una sede de cadena sigue con la de siempre');
  // Las versiones son las del CHECK de la migración del embudo.
  for (const v of ['v2', 'v2_prueba']) assert.ok((VERSIONES_ALTA as readonly string[]).includes(v), v);
});

test('al volver, lo contestado sale marcado (también lo del asistente de siempre)', () => {
  assert.equal(origenDeSoftware(null), null);
  assert.deepEqual(origenDeSoftware('Todavía ninguno')?.origen, 'cero');
  assert.deepEqual(origenDeSoftware('Excel o Google Sheets')?.origen, 'hoja');
  assert.deepEqual(origenDeSoftware('Papel o libreta')?.origen, 'papel');
  assert.deepEqual(origenDeSoftware('Eversports'), { origen: 'programa', programa: 'Eversports' });
  assert.deepEqual(origenDeSoftware('Bonsai'), { origen: 'programa', programa: 'Otro' });
});

test('⚠️ cada programa que decimos reconocer tiene un export con sus columnas que el clasificador lee solo', () => {
  // Momence y Eversports: sus ejemplos con los nombres de columna reales
  // (lib/migracion/ejemplos.ts). Mindbody: la forma del export de clientas de
  // la evaluación del 13-sep (lib/migracion/mindbody-saldos.test.ts).
  const MINDBODY = [
    'Client ID,First Name,Last Name,Email,Mobile Phone,Birth Date,Pricing Option,Remaining,Expiration Date,Last Visit',
    '10021,Ana,Ejemplo,ana@example.com,612345001,1984-03-12,10 Class Pack Reformer,6,2026-11-30,2026-09-10',
  ].join('\n');
  const archivos: Record<string, { nombre: string; contenido: string }[]> = {
    Momence: EJEMPLOS.find(e => e.id === 'momence')!.archivos,
    Eversports: EJEMPLOS.find(e => e.id === 'eversports')!.archivos,
    Mindbody: [{ nombre: 'clients.csv', contenido: MINDBODY }],
  };
  for (const programa of PROGRAMAS_RECONOCIDOS) {
    const plan = analizarDeterminista(archivos[programa]);
    assert.ok(plan.archivos.some(a => a.entidad === 'socias' && a.origen === 'auto' && a.ok > 0), `${programa}: no se reconocen sus clientes`);
  }
});

test('la vía que le toca según con qué lo lleva; empezar de cero no recomienda ninguna', () => {
  assert.equal(viaRecomendada('programa'), 'programa');
  assert.equal(viaRecomendada('hoja'), 'magia');
  assert.equal(viaRecomendada('papel'), 'plantilla');
  assert.equal(viaRecomendada('cero'), null);
  assert.equal(viaRecomendada(null), null);
});

test('cada programa de la lista existe en la del asistente: /interno los cuenta juntos', () => {
  for (const p of PROGRAMAS) assert.ok((OPCIONES_SOFTWARE as readonly string[]).includes(p.valor), p.valor);
});

test('la dirección de la primera clase no cambia: la llevan correos ya enviados', () => {
  assert.equal(ENTRADA_PRIMERA_CLASE, '/calendario?primera=1');
});
