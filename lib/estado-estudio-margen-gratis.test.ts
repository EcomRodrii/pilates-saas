import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { leerMargenGratisDias } from './estado-estudio-servidor.ts';

// La cuenta atrás del Centro de control. Con una cuenta vinculada, al final el cierre depende del aviso de 48 h:
// no se enseña un número que puede no ser cierto. Datos inventados; reloj fijo.
const AHORA = new Date('2026-12-27T12:00:00Z');
type Fila = Record<string, unknown>;

function base(tablas: Record<string, Fila[]>, falla: string[] = []) {
  return {
    from(tabla: string) {
      const filtros: ((f: Fila) => boolean)[] = [];
      const resuelve = (una = false) => {
        if (falla.includes(tabla)) return Promise.resolve({ data: null, error: { message: 'caída' } });
        const hay = (tablas[tabla] ?? []).filter(f => filtros.every(x => x(f)));
        return Promise.resolve({ data: una ? hay[0] ?? null : hay, error: null });
      };
      const q: Record<string, unknown> = {
        then: (si: (r: unknown) => unknown, no: (e: unknown) => unknown) => resuelve().then(si, no),
        single: () => resuelve(true), maybeSingle: () => resuelve(true),
        eq: (c: string, v: unknown) => { filtros.push(f => f[c] === v); return q; },
        is: (c: string, v: unknown) => { filtros.push(f => (f[c] ?? null) === v); return q; },
        in: (c: string, v: unknown[]) => { filtros.push(f => v.includes(f[c])); return q; },
      };
      for (const m of ['select', 'neq', 'or', 'order', 'limit', 'gt', 'lt', 'not']) q[m] = () => q;
      return q;
    },
  } as unknown as SupabaseClient;
}

const estudio = (id: string, duena = 'duena'): Fila => ({ id, owner_auth_user_id: duena, subscription_status: 'gratis' });
const uso = (studio_id: string, excedido_desde: string): Fila => ({
  studio_id, alumnas_activas: 1, reservas_30_dias: 200, excedido_desde, medido_en: AHORA.toISOString(), creado_en: '2026-11-01T00:00:00Z',
});
const vinculo = (studio_id: string): Fila => ({ studio_id, vinculado_id: 'ajeno', cuenta: true, descartado_en: null });
const tablas = (desde: string, vinculos: Fila[] = []) => ({
  studios: [estudio('st-1'), estudio('st-2'), estudio('ajeno', 'otra')],
  // Todas con cifras (también la ajena): sin las de alguna no hay fase, y «sin número» saldría por el motivo equivocado.
  uso_plan_gratis: [uso('st-1', desde), ...['st-2', 'ajeno'].map(id => ({ ...uso(id, desde), excedido_desde: null, reservas_30_dias: 0 }))],
  vinculos_cuentas_gratis: vinculos,
});
const dias = (t: ReturnType<typeof tablas>, falla: string[] = []) => leerMargenGratisDias(base(t, falla), 'st-1', 'PROPIETARIO', AHORA);

const MANANA = '2026-12-21'; // margen de 7 días: acaba el 28
const EN_CINCO = '2026-12-25';

test('sin cuenta vinculada, la cuenta atrás de siempre', async () => {
  assert.equal(await dias(tablas(MANANA)), 1);
});

test('con cuenta vinculada y el margen casi agotado no se enseña un número', async () => {
  assert.equal(await dias(tablas(MANANA, [vinculo('st-1')])), null);
  assert.equal(await dias(tablas(MANANA, [vinculo('st-2')])), null, 'el vínculo cuelga de otra sede suya');
});

test('si no se pueden leer los vínculos, tampoco', async () => {
  assert.equal(await dias(tablas(MANANA), ['vinculos_cuentas_gratis']), null);
});

test('lejos del final, la cuenta atrás se enseña también con vínculo', async () => {
  assert.equal(await dias(tablas(EN_CINCO, [vinculo('st-1')])), 5);
});

test('quien no es propietaria no la ve', async () => {
  assert.equal(await leerMargenGratisDias(base(tablas(MANANA)), 'st-1', 'RECEPCION', AHORA), undefined);
});
