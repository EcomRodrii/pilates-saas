import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { desenlacesDeSusCanceladas } from './desenlaces-de-la-socia.ts';

const fila = (id: string, extra: Record<string, unknown> = {}) => ({
  id, sesion_id: `ses-${id}`, estado: 'CANCELADA', cancelada_tardia: false, cancelada_motivo: null, gasta_clase_cuota: false,
  cuota_suscripcion_id: 's', bono_suscripcion_id: null, bono_consumo_rastreado: true,
  bono_devuelto_en: null, bono_devolucion_debida_en: null, sesiones: { cancelada: false }, ...extra,
});
const conPlaza = (...ids: string[]) => ids.map(id => ({ reserva_id: id, antes: { estado: 'CONFIRMADA' } }));

type Respuesta = { data?: unknown[]; error?: unknown };
// Un cliente de mentira que apunta los filtros de cada consulta: lo que se prueba es que ninguna salga sin estudio y sin
// clienta. `reservas` se consulta dos veces: las canceladas y, después, las demás suyas de esas sesiones.
function cliente(tablas: { canceladas?: Respuesta; eventos?: Respuesta; cuotasVivas?: Respuesta; mismaSesion?: Respuesta }) {
  const consultas: { tabla: string; filtros: [string, unknown][] }[] = [];
  const from = (tabla: string) => {
    const filtros: [string, unknown][] = [];
    const respuesta = tabla === 'reservas_eventos' ? tablas.eventos : tabla === 'suscripciones' ? tablas.cuotasVivas
      : consultas.some(c => c.tabla === 'reservas') ? tablas.mismaSesion : tablas.canceladas;
    consultas.push({ tabla, filtros });
    const q: Record<string, unknown> = {
      select: () => q, order: () => q,
      eq: (c: string, v: unknown) => { filtros.push([c, v]); return q; },
      in: (c: string, v: unknown) => { filtros.push([c, v]); return q; },
      then: (ok: (r: unknown) => unknown) => ok({ data: respuesta?.data ?? [], error: respuesta?.error ?? null }),
    };
    return q;
  };
  return { admin: { from } as unknown as SupabaseClient, consultas };
}
const pedir = (admin: SupabaseClient, reservaIds: string[]) =>
  desenlacesDeSusCanceladas(admin, { studioId: 'st', socioId: 'so', reservaIds, conRecuperacionSinDevolver: new Set() });

test('toda consulta va acotada a su estudio y a ella, y manda la última cancelación', async () => {
  const c = cliente({
    canceladas: { data: [fila('a'), fila('b'), fila('c')] },
    // Del más nuevo al más antiguo: «a» tenía plaza la última vez aunque antes estuviera en espera. Un cambio de sitio
    // sobre una fila ya cancelada no cuenta como cancelación.
    eventos: { data: [
      { reserva_id: 'b', antes: { estado: 'CANCELADA' } },
      { reserva_id: 'a', antes: { estado: 'CONFIRMADA' } },
      { reserva_id: 'a', antes: { estado: 'LISTA_ESPERA' } },
      { reserva_id: 'b', antes: { estado: 'LISTA_ESPERA' } },
    ] },
    cuotasVivas: { data: [{ id: 's' }] },
  });
  assert.deepEqual([...(await pedir(c.admin, ['a', 'b', 'c']))], [
    ['a', 'Sesión devuelta a tu cuota · a tiempo'],
    ['b', 'No tenías plaza: no gastaste ninguna sesión'],
    ['c', 'Cancelada · a tiempo'],
  ]);
  assert.equal(c.consultas.length, 4);
  for (const q of c.consultas) {
    assert.deepEqual(q.filtros.filter(([k]) => k === 'studio_id' || k === 'socio_id'), [['studio_id', 'st'], ['socio_id', 'so']], q.tabla);
  }
});

test('de su cuota solo se habla si sigue viva y ninguna otra reserva suya cuenta ya esa sesión', async () => {
  const c = cliente({
    canceladas: { data: [
      fila('muerta', { cuota_suscripcion_id: 'baja' }), fila('viva-de-nuevo'), fila('gastada-antes'), fila('soltada-antes'),
    ] },
    eventos: { data: conPlaza('muerta', 'viva-de-nuevo', 'gastada-antes', 'soltada-antes') },
    cuotasVivas: { data: [{ id: 's' }] },
    mismaSesion: { data: [
      { id: 'x1', sesion_id: 'ses-viva-de-nuevo', estado: 'CONFIRMADA', gasta_clase_cuota: false },
      { id: 'x2', sesion_id: 'ses-gastada-antes', estado: 'CANCELADA', gasta_clase_cuota: true },
      { id: 'x3', sesion_id: 'ses-soltada-antes', estado: 'CANCELADA', gasta_clase_cuota: false },
    ] },
  });
  assert.deepEqual(Object.fromEntries(await pedir(c.admin, ['muerta', 'viva-de-nuevo', 'gastada-antes', 'soltada-antes'])), {
    muerta: 'Cancelada · a tiempo',
    'viva-de-nuevo': 'Cancelada · a tiempo',
    'gastada-antes': 'Cancelada · a tiempo',
    'soltada-antes': 'Sesión devuelta a tu cuota · a tiempo',
  });
});

test('si algo no se puede leer no se dice nada, y sin canceladas no se consulta', async () => {
  const falla = { error: { message: 'x' } };
  for (const roto of [{ canceladas: falla }, { eventos: falla }, { cuotasVivas: falla }, { mismaSesion: falla }]) {
    const c = cliente({ canceladas: { data: [fila('a')] }, ...roto });
    assert.equal((await pedir(c.admin, ['a'])).size, 0, Object.keys(roto)[0]);
  }
  const vacio = cliente({});
  assert.equal((await pedir(vacio.admin, [])).size, 0);
  assert.equal(vacio.consultas.length, 0);
});
