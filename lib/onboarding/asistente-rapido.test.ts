import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POR_DEFECTO, OPCIONES_SOFTWARE } from './asistente-rapido.ts';
import { interpretarRespuestasWizard, planificarConfiguracion, planVacio, TIPOS_CLASE_SUGERIDOS, OPCIONES_SALAS, OPCIONES_AFORO, OPCIONES_DURACION } from './plan-configuracion.ts';

test('los valores por defecto son opciones reales del asistente (no etiquetas sueltas)', () => {
  assert.ok((OPCIONES_SALAS as readonly string[]).includes(POR_DEFECTO.salas!));
  for (const a of POR_DEFECTO.aforos!) assert.ok((OPCIONES_AFORO as readonly string[]).includes(a));
  assert.ok((OPCIONES_DURACION as readonly string[]).includes(POR_DEFECTO.duracion!));
  for (const c of POR_DEFECTO.clases!) assert.ok((TIPOS_CLASE_SUGERIDOS as readonly string[]).includes(c));
});

test('con los valores por defecto sale un estudio MONTADO: sala, aforo, duración y clases', () => {
  const plan = planificarConfiguracion(interpretarRespuestasWizard({ ...POR_DEFECTO, aforos: [...POR_DEFECTO.aforos], clases: [...POR_DEFECTO.clases] }));
  assert.equal(planVacio(plan), false);
  assert.equal(plan.salas.length, 1);
  assert.equal(plan.salas[0].capacidad, 8);
  assert.deepEqual(plan.tiposClase.map((t) => t.nombre), ['Reformer', 'Mat']);
});

test('«Excel o Google Sheets» sigue siendo una respuesta posible', () => {
  assert.ok((OPCIONES_SOFTWARE as readonly string[]).includes('Excel o Google Sheets'));
});
