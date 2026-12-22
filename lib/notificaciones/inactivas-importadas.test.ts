import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inactivasQueAvisar } from './bonos-inactivas-cron.ts';

const AHORA = Date.parse('2026-07-10T12:00:00Z');
const hace = (d: number) => AHORA - d * 86400000;
const CLASES = new Map([5, 40, 50].map(d => [`hace-${d}`, { inicio: new Date(hace(d)).toISOString(), fin: new Date(hace(d) + 3600000).toISOString() }]));
const reserva = (socio_id: string | null, d: number, apuntadaHace: number) =>
  ({ socio_id, sesion_id: `hace-${d}`, creado_en: new Date(hace(apuntadaHace)).toISOString() });

test('campana de la propietaria: avisa de la inactiva de Tentare y no de las que trae una importación', () => {
  const reservas = [
    reserva('nativa', 50, 60), reserva('nativa', 40, 60),
    ...Array.from({ length: 30 }, (_, i) => reserva(`importada${i}`, 40, 2)),
    reserva('volvio', 40, 2), reserva('volvio', 5, 6),
    // Última clase con Tentare, aunque también traiga historial importado.
    reserva('mixta', 50, 2), reserva('mixta', 40, 41),
    reserva(null, 40, 60),
  ];
  assert.deepEqual([...inactivasQueAvisar(reservas, CLASES, hace(30))], [['nativa', hace(40)], ['mixta', hace(40)]]);
});
