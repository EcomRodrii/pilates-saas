import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { SupabaseClient } from '@supabase/supabase-js';
import { marcarCuotasSinPlaza } from './espera.ts';
import { catalogoTienda, textoBotonCompra } from '../student/tienda.ts';

/** Lo mínimo que lee la marca: qué cuotas tienen límite y cómo está cada una. */
function admin(limitadas: string[], llenas: string[], fallo?: 'lista' | 'rpc') {
  const preguntadas: string[] = [];
  const consulta = {
    select: () => consulta, eq: () => consulta, in: () => consulta, limit: () => Promise.resolve({ data: [], error: null }),
    or: () => Promise.resolve(fallo === 'lista' ? { data: null, error: new Error('caída') } : { data: limitadas.map((id) => ({ id })), error: null }),
  };
  const cliente = {
    from: () => consulta,
    rpc: (_n: string, a: { p_plan_id: string }) => {
      preguntadas.push(a.p_plan_id);
      if (fallo === 'rpc') return Promise.resolve({ data: null, error: new Error('caída') });
      const llena = llenas.includes(a.p_plan_id);
      return Promise.resolve({ data: [{ existe: true, cupo_maximo: 2, cupo_ocupadas: llena ? 2 : 1, capacidad_controlada: false }], error: null });
    },
  } as unknown as SupabaseClient;
  return { cliente, preguntadas };
}
const planes = [
  { id: 'cuota-llena', tipo: 'MENSUAL', nombre: 'Mensual 4', precio: 40, activo: true },
  { id: 'cuota-libre', tipo: 'MENSUAL', nombre: 'Mensual 8', precio: 70, activo: true },
  { id: 'cuota-sin-limite', tipo: 'MENSUAL', nombre: 'Libre', precio: 90, activo: true },
  { id: 'bono', tipo: 'BONO', nombre: 'Bono 5', precio: 50, activo: true },
];

test('solo se marca la cuota llena; las sin límite ni se preguntan', async () => {
  const { cliente, preguntadas } = admin(['cuota-llena', 'cuota-libre'], ['cuota-llena']);
  const r = await marcarCuotasSinPlaza(cliente, 'studio-1', planes, {});
  assert.deepEqual(r.filter((p) => p.agotada).map((p) => p.id), ['cuota-llena']);
  assert.equal(r.find((p) => p.id === 'cuota-llena')?.conEspera, undefined, 'con los avisos apagados no se ofrece la lista');
  assert.deepEqual(preguntadas.sort(), ['cuota-libre', 'cuota-llena']);
  const conAvisos = await marcarCuotasSinPlaza(cliente, 'studio-1', planes, { CUOTA_ESPERA_AVISOS_REALES: '1' });
  assert.equal(conAvisos.find((p) => p.id === 'cuota-llena')?.conEspera, true);
});

test('si no se puede saber, se ofrece y decide el cobro', async () => {
  for (const fallo of ['lista', 'rpc'] as const) {
    const { cliente } = admin(['cuota-llena'], ['cuota-llena'], fallo);
    const r = await marcarCuotasSinPlaza(cliente, 'studio-1', planes, {});
    assert.equal(r.some((p) => p.agotada), false, fallo);
  }
});

test('la tienda no ofrece pagar una cuota agotada', async () => {
  const boton = async (env: Record<string, string>) => {
    const { cliente } = admin(['cuota-llena'], ['cuota-llena']);
    const marcados = await marcarCuotasSinPlaza(cliente, 'studio-1', planes, env);
    return textoBotonCompra(catalogoTienda(marcados, []).find((p) => p.id === 'cuota-llena')!);
  };
  assert.equal(await boton({}), null);
  assert.equal(await boton({ CUOTA_ESPERA_AVISOS_REALES: '1' }), 'Avisarme cuando haya plaza');
  const fuente = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');
  // Las tres superficies que venden leen la marca: la hoja de la tienda, la lista del widget y las tarjetas públicas.
  assert.match(fuente('../../components/student/domain/HojaCompra.tsx'), /plan\?\.agotada\s+\? \{ fase: 'error'/);
  assert.match(fuente('../../components/checkout-widget/lista-planes.tsx'), /plan\.agotada \? <CuotaAgotada/);
  assert.equal(fuente('../../components/reservar/planes-publicos.tsx').match(/p\.agotada \? <CuotaAgotada/g)?.length, 2);
  assert.match(fuente('../../app/api/public/studio-data/route.ts'), /marcarCuotasSinPlaza\(admin, studio\.id/);
});
