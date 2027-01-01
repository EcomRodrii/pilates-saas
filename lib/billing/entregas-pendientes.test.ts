import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { repararEntregasPendientes } from './entregas-pendientes.ts';
import type { ResultadoRenovacion } from './renovacion-server.ts';

type Fila = { id: string; studio_id: string; estado: string; entrega_pendiente_desde: string };

/** Supabase de mentira: sirve los recibos marcados y apunta cómo se consulta y qué marcas se quitan. */
function fakeAdmin(filas: Fila[], errorLectura?: string) {
  const filtros: Array<[string, ...unknown[]]> = [];
  const quitadas: Array<{ id: string; valorLeido: unknown }> = [];
  const api = {
    from() {
      const consulta = {
        select() { return consulta; },
        not(...a: unknown[]) { filtros.push(['not', ...a]); return consulta; },
        eq(...a: unknown[]) { filtros.push(['eq', ...a]); return consulta; },
        is(...a: unknown[]) { filtros.push(['is', ...a]); return consulta; },
        order() { return consulta; },
        limit: () => Promise.resolve({ data: errorLectura ? null : filas, error: errorLectura ? { message: errorLectura } : null }),
        update(fila: Record<string, unknown>) {
          const eqs: Record<string, unknown> = {};
          const cadena = {
            eq(col: string, v: unknown) { eqs[col] = v; return cadena; },
            then: (ok: (v: unknown) => void) => {
              assert.deepEqual(fila, { entrega_pendiente_desde: null });
              quitadas.push({ id: eqs.id as string, valorLeido: eqs.entrega_pendiente_desde });
              ok({ error: null });
            },
          };
          return cadena;
        },
      };
      return consulta;
    },
  };
  return { admin: api as never, filtros, quitadas };
}

const AHORA = new Date('2026-12-21T12:00:00Z');
const hace = (horas: number) => new Date(AHORA.getTime() - horas * 3_600_000).toISOString();
const entregada: ResultadoRenovacion = { aplicada: true, tipo: 'MENSUAL', antes: null, despues: null };
const pendiente: ResultadoRenovacion = { aplicada: false, tipo: 'MENSUAL', antes: null, despues: null, pendiente: true };

test('solo mira los recibos MARCADOS: nunca infiere «pendiente» de un snapshot vacío', async () => {
  const { admin, filtros } = fakeAdmin([]);
  await repararEntregasPendientes(admin, { renovar: async () => entregada, ahora: () => AHORA });
  assert.deepEqual(filtros, [['not', 'entrega_pendiente_desde', 'is', null], ['not', 'entrega_pendiente_desde', 'is', null]],
    'un `entrega_tipo IS NULL` recogería recibos anteriores al snapshot y duplicaría periodos');
});

test('las más antiguas y las más recientes: el mismo recibo en las dos listas se repara una vez', async () => {
  const fila = { id: 'rec-1', studio_id: 's1', estado: 'COBRADO', entrega_pendiente_desde: hace(1) };
  const { admin } = fakeAdmin([fila]); // el doble devuelve la misma fila a las dos consultas
  let llamadas = 0;
  const r = await repararEntregasPendientes(admin, { renovar: async () => { llamadas++; return entregada; }, ahora: () => AHORA });
  assert.equal(llamadas, 1);
  assert.equal(r.revisadas, 1);
});

test('con studioId solo mira ese estudio', async () => {
  const { admin, filtros } = fakeAdmin([]);
  await repararEntregasPendientes(admin, { renovar: async () => entregada, ahora: () => AHORA }, { studioId: 's9' });
  assert.ok(filtros.some(f => f[0] === 'eq' && f[1] === 'studio_id' && f[2] === 's9'));
});

test('un recibo cobrado y marcado se entrega UNA vez y se le quita la marca leída', async () => {
  const fila = { id: 'rec-1', studio_id: 's1', estado: 'COBRADO', entrega_pendiente_desde: hace(1) };
  const { admin, quitadas } = fakeAdmin([fila]);
  const llamadas: string[] = [];
  const r = await repararEntregasPendientes(admin, {
    renovar: async (_a, p) => { llamadas.push(p.reciboId); return entregada; }, ahora: () => AHORA,
  });
  assert.deepEqual(llamadas, ['rec-1']);
  assert.equal(r.entregadas, 1);
  assert.deepEqual(quitadas, [{ id: 'rec-1', valorLeido: fila.entrega_pendiente_desde }],
    'compara con la marca leída: si otra la renovó entretanto, no se pierde');
});

test('si sigue sin poder decidirse, la marca se queda; pasado un día, se avisa', async () => {
  const filas = [
    { id: 'rec-reciente', studio_id: 's1', estado: 'COBRADO', entrega_pendiente_desde: hace(2) },
    { id: 'rec-vieja', studio_id: 's1', estado: 'COBRADO', entrega_pendiente_desde: hace(30) },
  ];
  const { admin, quitadas } = fakeAdmin(filas);
  const r = await repararEntregasPendientes(admin, { renovar: async () => pendiente, ahora: () => AHORA });
  assert.equal(r.siguenPendientes, 2);
  assert.deepEqual(r.atascadas, ['rec-vieja']);
  assert.equal(quitadas.length, 0);
});

test('un recibo devuelto o anulado ya no entrega nada: solo se cierra la marca', async () => {
  const { admin, quitadas } = fakeAdmin([
    { id: 'rec-dev', studio_id: 's1', estado: 'DEVUELTO', entrega_pendiente_desde: hace(1) },
  ]);
  let llamadas = 0;
  const r = await repararEntregasPendientes(admin, { renovar: async () => { llamadas++; return entregada; }, ahora: () => AHORA });
  assert.equal(llamadas, 0, 'el dinero ya no está');
  assert.equal(r.cerradas, 1);
  assert.equal(quitadas.length, 1);
});

test('decidida sin entrega (no aplicaba): se cierra la marca y no cuenta como entregada', async () => {
  const { admin, quitadas } = fakeAdmin([
    { id: 'rec-1', studio_id: 's1', estado: 'COBRADO', entrega_pendiente_desde: hace(1) },
  ]);
  const r = await repararEntregasPendientes(admin, {
    renovar: async () => ({ aplicada: false, tipo: 'NINGUNA', antes: null, despues: null }), ahora: () => AHORA,
  });
  assert.equal(r.cerradas, 1);
  assert.equal(r.entregadas, 0);
  assert.equal(quitadas.length, 1);
});

test('si no se pueden leer los pendientes, no hace nada y lo dice', async () => {
  const { admin } = fakeAdmin([], 'timeout');
  let llamadas = 0;
  const r = await repararEntregasPendientes(admin, { renovar: async () => { llamadas++; return entregada; }, ahora: () => AHORA });
  assert.equal(r.errorLectura, 'timeout');
  assert.equal(llamadas, 0);
});

test('el conciliador horario la llama antes de recorrer las cuentas de Stripe', () => {
  const src = readFileSync(new URL('../inngest/conciliar-cobros.ts', import.meta.url), 'utf8');
  const dispatcher = src.slice(src.indexOf('export const conciliarCobrosDispatcher'));
  assert.ok(dispatcher.includes('repararEntregasPendientes(admin)'));
  assert.ok(dispatcher.indexOf('repararEntregasPendientes(admin)') < dispatcher.indexOf('conciliarEstudio('),
    'va antes del recorrido por estudios con cuenta de Stripe');
});

test('decidida con fallo (cuota borrada, bono sin recargar): se avisa en `fallidas`, no se cuenta como cerrada', async () => {
  const { admin, quitadas } = fakeAdmin([
    { id: 'rec-f', studio_id: 's1', estado: 'COBRADO', entrega_pendiente_desde: hace(1) },
  ]);
  const r = await repararEntregasPendientes(admin, {
    renovar: async () => ({ aplicada: false, tipo: 'BONO', antes: null, despues: null, fallo: true }), ahora: () => AHORA,
  });
  assert.deepEqual(r.fallidas, ['rec-f']);
  assert.equal(r.cerradas, 0);
  assert.equal(quitadas.length, 1, 'la decisión está tomada: el reintento no la cambiaría');
});

test('ya decidida por otra vía: no cuenta como entregada en esta pasada', async () => {
  const { admin } = fakeAdmin([
    { id: 'rec-y', studio_id: 's1', estado: 'COBRADO', entrega_pendiente_desde: hace(1) },
  ]);
  const r = await repararEntregasPendientes(admin, {
    renovar: async () => ({ aplicada: true, tipo: 'MENSUAL', antes: null, despues: null, yaDecidida: true }), ahora: () => AHORA,
  });
  assert.equal(r.entregadas, 0);
  assert.equal(r.yaDecididas, 1);
});

// La marca que deja un cobro de diciembre registrado en enero (proceso muerto antes de entregar).
test('un cobro fechado atrás que se quedó a medias: una entrega, y la segunda pasada ya no lo encuentra', async () => {
  const filas = [{ id: 'rec-1', studio_id: 's1', estado: 'COBRADO', entrega_pendiente_desde: '2027-01-05T10:00:00.000Z' }];
  const { admin, quitadas } = fakeAdmin(filas);
  let entregas = 0;
  const deps = { renovar: async () => { entregas++; return entregada; }, ahora: () => new Date('2027-01-05T11:00:00Z') };
  const primera = await repararEntregasPendientes(admin, deps);
  assert.equal(primera.entregadas, 1);
  assert.equal(quitadas[0].valorLeido, '2027-01-05T10:00:00.000Z');
  filas.length = 0; // la marca quitada deja de salir en la consulta
  const segunda = await repararEntregasPendientes(admin, deps);
  assert.equal(segunda.revisadas, 0);
  assert.equal(entregas, 1);
});

test('el paso del conciliador no devuelve a Inngest los ids de recibo ni el error de la base', () => {
  const fuente = readFileSync(new URL('../inngest/conciliar-cobros.ts', import.meta.url), 'utf8');
  const devueltos = fuente.match(/return \{[^}]*\bsumup, packs, entregasPendientes[^}]*\}/g) ?? [];
  assert.equal(devueltos.length, 2);
  for (const d of devueltos) assert.match(d, /entregasPendientes: resumenEntregas\b/);
  for (const campo of ['atascadas: entregasPendientes.atascadas.length', 'fallidas: entregasPendientes.fallidas.length', 'errorLectura: Boolean(']) {
    assert.ok(fuente.includes(campo), campo);
  }
});
