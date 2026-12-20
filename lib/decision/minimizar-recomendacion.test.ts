import { test } from 'node:test';
import assert from 'node:assert/strict';
import { minimizarRecomendacion } from './minimizar-recomendacion.ts';
import { calcularExpiraciones } from './motor.ts';
import { detectarHechosPorFeedback } from './memoria.ts';
import type { Recomendacion } from './tipos.ts';

const base = {
  id: 'r1', studioId: 's1', dedupeKey: 'k1', tipo: 'RECUPERAR_SOCIA', estado: 'RECHAZADA',
  titulo: 'Escribe a Marta Pérez', motivo: 'Marta Pérez lleva 30 días sin venir',
  datosUsados: { nombre: 'Marta Pérez' },
  impacto: { valor: 50, unidad: 'EUR_MES', formula: 'cuota mensual de Marta Pérez (50€/mes) en riesgo' }, socioId: 'so1', resueltoEn: '2026-12-01T10:00:00Z',
  expiraEn: '2027-01-01T00:00:00Z',
  accion: { tipo: 'CONTACTO_MANUAL', canal: 'WHATSAPP', textoSugerido: 'Hola Marta' },
} as unknown as Recomendacion;

test('minimizarRecomendacion quita título, motivo, nombre y texto de la acción', () => {
  const m = minimizarRecomendacion(base);
  assert.equal(m.titulo, '');
  assert.equal(m.motivo, '');
  assert.deepEqual(m.datosUsados, {});
  assert.equal(m.impacto?.valor, 50);
  assert.deepEqual(m.accion, { tipo: 'CONTACTO_MANUAL' });
  assert.doesNotMatch(JSON.stringify(m), /Marta/);
  assert.equal(base.titulo, 'Escribe a Marta Pérez'); // no muta
});

test('el motor da el mismo resultado con recomendaciones minimizadas', () => {
  const otra = { ...base, id: 'r2', resueltoEn: '2026-12-05T10:00:00Z' } as Recomendacion;
  const now = new Date('2026-12-20T00:00:00Z');
  assert.deepEqual(
    detectarHechosPorFeedback([base, otra].map(minimizarRecomendacion), now),
    detectarHechosPorFeedback([base, otra], now),
  );
  assert.deepEqual(
    calcularExpiraciones([base].map(minimizarRecomendacion), [], now),
    calcularExpiraciones([base], [], now),
  );
});
