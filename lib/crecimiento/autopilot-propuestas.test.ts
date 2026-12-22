import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { esPropuestaDeAutopilot, type RecomendacionParaAutopilot } from './autopilot-propuestas.ts';
import type { TipoRecomendacion } from '../decision/tipos.ts';

// Datos ficticios con la forma que devuelve /api/decisiones: el tipo de la
// recomendación y su acción, como los generan los especialistas del motor.
const rec = (tipo: TipoRecomendacion, accion: string, socioId: string | null = 'socia-ficticia-1'): RecomendacionParaAutopilot =>
  ({ tipo, accion: { tipo: accion }, socioId });

test('los avisos de impago no aparecen en Autopilot, aunque escriban a una clienta', () => {
  // Ingresos I3 / Finanzas: reclamar un recibo es CONTACTO_MANUAL con clienta.
  assert.equal(esPropuestaDeAutopilot(rec('COBRAR_PENDIENTE', 'CONTACTO_MANUAL')), false);
  assert.equal(esPropuestaDeAutopilot(rec('COBRAR_PENDIENTE', 'ENVIAR_EMAIL')), false);
  assert.equal(esPropuestaDeAutopilot(rec('RECUPERAR_PAGOS', 'COBRAR_RECIBOS')), false);
});

test('las propuestas de crecimiento siguen visibles', () => {
  for (const r of [
    rec('RECUPERAR_SOCIA', 'CONTACTO_MANUAL'),
    rec('ENVIAR_REACTIVACION', 'ENVIAR_EMAIL'),
    rec('CONVERTIR_PRUEBA', 'CONTACTO_MANUAL'),
    rec('CONTACTAR_LEAD', 'CONTACTO_MANUAL'),
    rec('PROPONER_RENOVACION_BONO', 'CONTACTO_MANUAL'),
    rec('PROPONER_SUSCRIPCION_MENSUAL', 'CONTACTO_MANUAL'),
    rec('IMPULSAR_ONBOARDING', 'CONTACTO_MANUAL'),
  ]) assert.equal(esPropuestaDeAutopilot(r), true, r.tipo);
});

test('fuera lo que no escribe a una clienta concreta', () => {
  assert.equal(esPropuestaDeAutopilot(rec('RECUPERAR_SOCIA', 'CONTACTO_MANUAL', null)), false);
  assert.equal(esPropuestaDeAutopilot(rec('PREPARAR_CAMPANA', 'MARCAR_GESTIONADO')), false);
  assert.equal(esPropuestaDeAutopilot(rec('REVISAR_PRECIO', 'MARCAR_GESTIONADO')), false);
});

test('una lista mezclada se queda solo con las de crecimiento, en su orden', () => {
  const lista = [
    { ...rec('COBRAR_PENDIENTE', 'CONTACTO_MANUAL', 'socia-ficticia-1'), id: 'impago' },
    { ...rec('CONVERTIR_PRUEBA', 'CONTACTO_MANUAL', 'socia-ficticia-2'), id: 'prueba' },
    { ...rec('RECUPERAR_PAGOS', 'COBRAR_RECIBOS', 'socia-ficticia-3'), id: 'reintento' },
    { ...rec('ENVIAR_REACTIVACION', 'ENVIAR_EMAIL', 'socia-ficticia-4'), id: 'reactivacion' },
  ];
  assert.deepEqual(lista.filter(esPropuestaDeAutopilot).map(r => r.id), ['prueba', 'reactivacion']);
});

test('la pestaña Autopilot filtra con esta función y no con una copia propia', () => {
  const tab = readFileSync(new URL('../../components/rendimiento/usar-situaciones.ts', import.meta.url), 'utf8');
  assert.match(tab, /\.filter\(r => esPropuestaDeAutopilot\(r, autonomia\.config\?\.modos\)\)/);
  assert.doesNotMatch(tab, /COBRAR_PENDIENTE/);
});

test('lo que la propietaria dejó en «No permitido» no se le propone; lo demás, sí', () => {
  const modos = { SEGUIMIENTOS: 'NO', INVITAR_CLASES: 'APROBACION', RIESGO: 'AUTO', OFERTAS: 'APROBACION' } as const;
  assert.equal(esPropuestaDeAutopilot(rec('CONVERTIR_PRUEBA', 'CONTACTO_MANUAL'), modos), false);
  assert.equal(esPropuestaDeAutopilot(rec('ENVIAR_REACTIVACION', 'ENVIAR_EMAIL'), modos), true);
  // Una reactivación con descuento con ofertas en «No» tampoco.
  const conDescuento = { ...rec('ENVIAR_REACTIVACION', 'ENVIAR_EMAIL'), datosUsados: { descuentoPct: 15 } };
  assert.equal(esPropuestaDeAutopilot(conDescuento, { ...modos, OFERTAS: 'NO' }), false);
  // Pasada tal cual a filter, el índice no se toma por modos.
  assert.deepEqual([rec('CONVERTIR_PRUEBA', 'CONTACTO_MANUAL'), rec('CONVERTIR_PRUEBA', 'CONTACTO_MANUAL')].filter(esPropuestaDeAutopilot).length, 2);
});
