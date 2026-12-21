import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// La marca positiva de «lo canceló el cierre» (migración 20261221220000). Es lo único que distingue una reserva que
// quitó el cierre de una que la alumna soltó antes; el barrido no concede nada sin ella.
const sql = readFileSync(new URL('../../supabase/migrations/20261221220000_reserva_cancelada_por_cierre.sql', import.meta.url), 'utf8')
  .replace(/--.*$/gm, '');

test('el CHECK de reservas.cancelada_motivo admite cierre_centro sin perder plaza_fija_retirada', () => {
  assert.match(sql, /check \(cancelada_motivo is null or cancelada_motivo in \('plaza_fija_retirada', 'cierre_centro'\)\)/);
});

test('el trigger marca solo en la transición CONFIRMADA → CANCELADA, sin motivo previo y con la clase YA cancelada por el cierre', () => {
  assert.match(sql, /new\.estado is distinct from 'CANCELADA' or old\.estado is distinct from 'CONFIRMADA'/);
  assert.match(sql, /set lock_timeout = '5s'/);
  assert.match(sql, /if new\.cancelada_motivo is not null then\s+return new;/);
  assert.match(sql, /ss\.cancelada is true and ss\.cancelada_motivo = 'cierre_centro'/);
  assert.match(sql, /new\.cancelada_motivo := 'cierre_centro'/);
  assert.match(sql, /create trigger trg_marcar_reserva_cancelada_por_cierre\s+before update on public\.reservas/);
  // No reescribe `cancelar_reservas_de_sesion` ni toca saldos.
  assert.ok(!/cancelar_reservas_de_sesion/.test(sql));
});

test('el cierre marca la CLASE antes de cancelar sus reservas (de ello depende la marca)', () => {
  const f = readFileSync(new URL('../db/supabase-data-admin.ts', import.meta.url), 'utf8');
  const cuerpo = f.slice(f.indexOf('export async function cancelarSesionPorMinimoNoAlcanzado'));
  assert.ok(cuerpo.indexOf(".update({ cancelada: true, cancelada_motivo: motivo })") < cuerpo.indexOf('cancelarReservasDeSesion(admin'));
});
