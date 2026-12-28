import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { SupabaseClient } from '@supabase/supabase-js';
import { yaApuntada } from './ya-apuntada.ts';
import { previsualizarReservaPublica } from '../db/supabase-data-admin.ts';

/** Base de mentira: `reservas` devuelve `filas`; lo demás, vacío. `evaluar_reserva` dice «sin-plan», como con el bono a 0. */
function base(filas: { estado: string; oferta_expira_en?: string | null }[], error: { message: string } | null = null) {
  const tabla = (nombre: string) => {
    let estados: string[] | null = null;
    let uno = false;
    const resultado = () => {
      if (nombre === 'sesiones') return { data: uno ? { inicio: '2030-01-10T10:00:00Z', tipo_clase_id: 'tc' } : [], error: null };
      if (nombre === 'studios') return { data: uno ? { id: 'st' } : [], error: null };
      if (nombre !== 'reservas') return { data: uno ? null : [], error: null, count: 0 };
      const data = filas.filter((f) => !estados || estados.includes(f.estado));
      return { data: error ? null : data, error, count: data.length };
    };
    const c: unknown = new Proxy({}, {
      get: (_, metodo: string) => {
        if (metodo === 'then') return (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(resultado()).then(ok, ko);
        return (col?: string, val?: unknown) => {
          if (metodo === 'maybeSingle' || metodo === 'single') uno = true;
          if (col === 'estado') estados = Array.isArray(val) ? val as string[] : [val as string];
          return c;
        };
      },
    });
    return c;
  };
  return {
    from: tabla,
    rpc: async (fn: string) => fn === 'evaluar_reserva'
      ? { data: { puede: false, codigo: 'sin-plan', detalle: 'SIN_ENTITLEMENT' }, error: null }
      : { data: null, error: null },
  } as unknown as SupabaseClient;
}
const p = { studioId: 'st', sesionId: 'ses', socioId: 'so' };

test('estados que cuentan como apuntada, y el mensaje de la espera', async () => {
  for (const estado of ['CONFIRMADA', 'ASISTIDA', 'PENDIENTE_APROBACION']) {
    assert.equal((await yaApuntada(base([{ estado }]), p))?.error, 'Ya tienes una reserva en esta clase', estado);
  }
  assert.equal((await yaApuntada(base([{ estado: 'LISTA_ESPERA' }]), p))?.error, 'Ya estás en la lista de espera de esta clase');
  assert.equal(await yaApuntada(base([{ estado: 'CANCELADA' }]), p), null);
  assert.equal(await yaApuntada(base([{ estado: 'CONFIRMADA' }], { message: 'caída' }), p), null);
});

test('vista previa con la clase ya reservada y el bono a 0: no pide plan ni bono', async () => {
  const c = await previsualizarReservaPublica(base([{ estado: 'CONFIRMADA' }]), p);
  assert.deepEqual(c, { puede: false, codigo: 'ya-reservada', error: 'Ya tienes una reserva en esta clase' });
});

test('vista previa en lista de espera y sin nada: sigue la rama de la espera', async () => {
  const c = await previsualizarReservaPublica(base([{ estado: 'LISTA_ESPERA', oferta_expira_en: null }]), p);
  assert.equal(c.puede && c.estado, 'LISTA_ESPERA');
});

test('vista previa sin reserva: el rechazo por plan de siempre', async () => {
  const c = await previsualizarReservaPublica(base([]), p);
  assert.equal(!c.puede && c.codigo, 'sin-plan');
});

const fuente = readFileSync(new URL('../db/supabase-data-admin.ts', import.meta.url), 'utf8');

test('la reserva mira antes si ya estaba y no lo anota como intento fallido', () => {
  const cuerpo = fuente.slice(fuente.indexOf('export async function crearReservaPublica('));
  assert.match(cuerpo.slice(0, cuerpo.indexOf('topesDeReservaTS(')), /const ya = await yaApuntada\(admin, params\);\s+if \(ya\) return ya;\s+const combinado = rechazoDeBonoCombinado\([\s\S]{0,300}?registrarIntentoFallido\(/);
  assert.match(cuerpo, /includes\('SIN_ENTITLEMENT'\)\) \{\s+const ya = await yaApuntada\(admin, params\);\s+if \(ya\) return ya;\s+registrarIntentoFallido\(/);
});

test('al aceptar una oferta, el máximo mensual no se cuenta como semanal', () => {
  const texto = fuente.slice(fuente.indexOf("resultado === 'LIMITE_SEMANAL' || resultado === 'LIMITE_SEMANAL_ACTIVIDAD'"));
  assert.match(texto.slice(0, 2500), /resultado === 'LIMITE_MENSUAL' && sesionId\s*\?\s*`\$\{await mensajeLimiteMensual\(/);
});
