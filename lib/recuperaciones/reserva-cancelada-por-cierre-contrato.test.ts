import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// La marca positiva de «lo canceló el cierre» (migración 20261221220000). Es lo único que distingue una reserva que
// quitó el cierre de una que la alumna soltó antes; el barrido no concede nada sin ella. El comportamiento real, contra
// una base de datos, está en `supabase/tests/rls-cierre-marca-reserva.test.ts`; esto fija la forma del código.
const sql = readFileSync(new URL('../../supabase/migrations/20261221220000_reserva_cancelada_por_cierre.sql', import.meta.url), 'utf8')
  .replace(/--.*$/gm, '');

test('el CHECK de reservas.cancelada_motivo admite cierre_centro sin perder plaza_fija_retirada', () => {
  assert.match(sql, /check \(cancelada_motivo is null or cancelada_motivo in \('plaza_fija_retirada', 'cierre_centro'\)\)/);
  assert.match(sql, /set lock_timeout = '5s'/);
});

test('la marca la pone SOLO la operación de cierre, en el mismo UPDATE que cancela, y nunca un trigger genérico', () => {
  // Sin trigger que la deduzca (tenía una carrera: la alumna cancelaba entre «clase marcada» y la llamada).
  assert.ok(!/create trigger/i.test(sql), 'no debe haber trigger que deduzca la marca');
  assert.match(sql, /drop trigger if exists trg_marcar_reserva_cancelada_por_cierre/);
  // Se decide con la clase ya bloqueada, por el motivo de la clase Y el motivo de la llamada.
  assert.match(sql, /select ss\.cancelada, ss\.cancelada_motivo into v_cancelada, v_motivo_sesion/);
  assert.match(sql, /v_por_cierre := coalesce\(v_motivo_sesion = 'cierre_centro' and p_motivo = 'estudio_cancela_clase', false\)/);
  // La marca viaja en el UPDATE que cancela, solo para la plaza CONFIRMADA y sin pisar otro motivo.
  assert.match(sql, /set estado = 'CANCELADA', posicion_espera = null,\s+cancelada_motivo = case\s+when v_por_cierre and v_r\.estado = 'CONFIRMADA' then coalesce\(rs\.cancelada_motivo, 'cierre_centro'\)\s+else rs\.cancelada_motivo\s+end/);
  // Sigue siendo solo del servidor.
  assert.match(sql, /revoke all on function public\.cancelar_reservas_de_sesion\(text, text, text\) from public, anon, authenticated/);
  assert.match(sql, /grant execute on function public\.cancelar_reservas_de_sesion\(text, text, text\) to service_role/);
});

test('el cierre marca la CLASE antes de cancelar sus reservas y llama con el motivo que activa la marca', () => {
  const f = readFileSync(new URL('../db/supabase-data-admin.ts', import.meta.url), 'utf8');
  const cuerpo = f.slice(f.indexOf('export async function cancelarSesionPorMinimoNoAlcanzado'));
  assert.ok(cuerpo.indexOf(".update({ cancelada: true, cancelada_motivo: motivo })") < cuerpo.indexOf('cancelarReservasDeSesion(admin'));
  assert.match(cuerpo, /motivo: motivo === 'minimo_no_alcanzado' \? 'minimo_asistentes' : 'estudio_cancela_clase'/);
});

test('ningún otro camino de servidor cancela reservas de una clase con el motivo del cierre', () => {
  const f = readFileSync(new URL('../db/supabase-data-admin.ts', import.meta.url), 'utf8');
  // `estudio_cancela_clase` también lo usan otros llamadores, pero solo marcan si la CLASE lleva `cierre_centro`, y
  // esa marca de clase solo la escribe `cancelarSesionPorMinimoNoAlcanzado`.
  const escrituras = [...f.matchAll(/cancelada_motivo: ['"]cierre_centro['"]|cancelada_motivo: motivo/g)];
  assert.equal(escrituras.length, 1, 'la clase solo se marca como cierre_centro en un sitio');
});
