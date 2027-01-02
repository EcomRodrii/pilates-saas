import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { esperaGestoria, leerPendientesSellado, leerSupresionesPendientes, type CandidatoSupresion } from './supresion-factura-pendiente.ts';
import { construirEstadoEstudio } from '../estado-estudio.ts';
import { contarConteosEstudio } from '../estado-estudio-servidor.ts';

const candidato: CandidatoSupresion = {
  id: 'rec-1', studio_id: 'e1', metodo_cobro: 'TARJETA', conciliado_por: null,
  socios: { studio_id: 'e1', borrado_en: '2027-01-01' },
};

function falsa({ reserva = false, error = false, modo = 'facturas', automatico = true } = {}) {
  const filtros: [string, unknown][] = [];
  const admin = {
    async rpc() { return { data: {}, error: null }; },
    from(tabla: string) {
      const local: [string, unknown][] = [];
      const q = {
        select() { return q; },
        eq(k: string, v: unknown) { local.push([k, v]); filtros.push([k, v]); return q; },
        not(k: string, _op: string, v: unknown) { filtros.push([k, v]); return q; },
        order() { return q; }, range() { return q; }, limit() { return q; }, in() { return q; },
        async maybeSingle() {
          if (error) return { data: null, error: { message: 'lectura fallida' } };
          if (tabla === 'studios') return { data: { nif: '41725836X', modo_facturacion: modo, facturar_automatico: automatico }, error: null };
          return { data: reserva && local.some(([k, v]) => k === 'recibo_id' && v === candidato.id) ? { id: 'fac-1' } : null, error: null };
        },
        then(ok: (r: unknown) => unknown) {
          const estudio = local.find(([k]) => k === 'studio_id')?.[1];
          const data = tabla === 'recibos' && estudio === 'e1' ? [candidato]
            : tabla === 'facturas' && reserva ? [{ id: 'fac-1', recibo_id: 'rec-1' }] : [];
          return Promise.resolve({ data, error: null }).then(ok);
        },
      };
      return q;
    },
  } as unknown as SupabaseClient;
  return { admin, filtros };
}

test('solo la supresión del mismo estudio sin reserva espera gestoría', async () => {
  assert.equal(await esperaGestoria(falsa().admin, candidato), true);
  assert.equal(await esperaGestoria(falsa().admin, { ...candidato, socios: { studio_id: 'e2', borrado_en: '2027-01-01' } }), false);
  assert.equal(await esperaGestoria(falsa().admin, { ...candidato, socios: null }), false);
  assert.equal(await esperaGestoria(falsa({ reserva: true }).admin, candidato), false);
  assert.equal(await esperaGestoria(falsa({ error: true }).admin, candidato), false);
  assert.equal(await esperaGestoria(falsa({ modo: 'sin_facturas' }).admin, candidato), false);
  assert.equal(await esperaGestoria(falsa({ automatico: false }).admin, candidato), false);
});

test('un fallo del embed conserva el barrido original y avisa sin datos', async (t) => {
  const columnas: string[] = [];
  const avisos = t.mock.method(console, 'warn', () => {});
  const admin = {
    from() {
      const q = {
        select(c: string) { columnas.push(c); return q; },
        eq() { return q; }, or() { return q; }, order() { return q; },
        async limit() {
          return columnas.length === 1
            ? { data: null, error: { message: 'FK no encontrada' } }
            : { data: [{ id: 'rec-1', studio_id: 'e1', metodo_cobro: 'TARJETA', conciliado_por: null }], error: null };
        },
      };
      return q;
    },
  } as unknown as SupabaseClient;
  assert.deepEqual(await leerPendientesSellado(admin, '2027-01-01'), [{ ...candidato, socios: null }]);
  assert.equal(columnas.length, 2);
  assert.ok(!columnas[1].includes('socios'));
  assert.equal(avisos.mock.callCount(), 1);
});

test('solo la propietaria recibe el aviso en la bandeja del estudio', async () => {
  for (const rol of ['PROPIETARIO', 'MANAGER', 'RECEPCION', 'INSTRUCTOR'] as const) {
    const { admin } = falsa();
    const conteos = await contarConteosEstudio(admin, { studioId: 'e1', rol, userId: 'u1', ahora: new Date('2027-01-01T10:00:00Z') });
    assert.equal(conteos.facturasPorResolverSupresion, rol === 'PROPIETARIO' ? 1 : undefined, rol);
  }
});

test('el aviso se acota al estudio y no incluye datos de la ficha', async () => {
  const { admin, filtros } = falsa();
  assert.equal(await leerSupresionesPendientes(admin, 'e1'), true);
  assert.equal(await leerSupresionesPendientes(admin, 'e2'), false);
  assert.equal(await leerSupresionesPendientes(falsa({ reserva: true }).admin, 'e1'), false);
  assert.ok(filtros.some(([k, v]) => k === 'socios.studio_id' && v === 'e1'));
  assert.ok(filtros.some(([k, v]) => k === 'factura_pendiente_sellar' && v === true));
  const linea = construirEstadoEstudio({ facturasPorResolverSupresion: 1 }).decidir[0];
  assert.equal(linea.href, '/cobros?tab=facturas');
  assert.match(linea.texto, /gestoría/);
});
