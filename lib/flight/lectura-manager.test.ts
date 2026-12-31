import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHmac } from 'node:crypto';
import { crearFlight, type Flight } from './operacion.ts';
import { destinoSentryFlight } from './sentry.ts';
import { ejecutarLecturaManager } from './lectura-manager.ts';
const clave = 'synthetic-manager-key-not-for-production';

test('apagado: devuelve el mismo objeto y propaga exactamente el mismo error', async () => {
  const value = { count: 4 }; let calls = 0;
  assert.equal(await ejecutarLecturaManager(undefined, 'studio-a', async () => { calls++; return value; }), value);
  assert.equal(calls, 1);
  const error = new Error('original');
  await assert.rejects(ejecutarLecturaManager(undefined, 'studio-a', async () => { throw error; }), e => e === error);
});
test('dos GET del mismo estudio reciben identidades distintas, sin ID del navegador', async () => {
  const factory = crearFlight({ clave }); const operations: Flight[] = [];
  const flight = { iniciar(input: Parameters<typeof factory.iniciar>[0]) {
    assert.equal(input.operacionId, undefined);
    const op = factory.iniciar(input); operations.push(op); return op;
  } };
  for (let n = 0; n < 2; n++) await ejecutarLecturaManager(flight, 'studio-a', async () => n);
  const records = operations.map(op => op.estado().registro!);
  assert.notEqual(records[0].id, records[1].id);
  assert.equal(records[0].estudio, records[1].estudio);
  assert.deepEqual(records[0].hitos.map(h => h.nombre), ['accepted', 'authorized', 'loaded', 'completed']);
});
test('contexto de request concurrente: Flight no cambia el padre y cada cierre conserva su traza', async () => {
  // Prueba del contrato del adaptador, NO ejecución del SDK11 instalado.
  const context = new AsyncLocalStorage<string>();
  const spans: { parent: string | undefined; attrs?: Record<string, string | number>; ended: boolean }[] = [];
  const sdk = { startInactiveSpan(options: { onlyIfParent: boolean }) {
    assert.equal(options.onlyIfParent, true);
    const span = { parent: context.getStore(), attrs: undefined as Record<string, string | number> | undefined, ended: false };
    spans.push(span);
    return { setAttributes(data: Record<string, string | number>) { span.attrs = data; }, setStatus() {}, end() { span.ended = true; } };
  } };
  const factory = crearFlight({ clave, muestreo: 0.01, destino: destinoSentryFlight(sdk) });
  const flight = { iniciar(input: Parameters<typeof factory.iniciar>[0]) {
    // IDs sintéticos elegidos para cubrir la rama muestreada, sin tocar UUID de producción.
    for (let n = 0; n < 100_000; n++) {
      const id = `fixture-${n}`;
      const hash = createHmac('sha256', clave).update(JSON.stringify([input.estudioId, input.operacion, id])).digest('hex');
      if (parseInt(hash.slice(0, 8), 16) / 2 ** 32 < 0.01) return factory.iniciar({ ...input, operacionId: id });
    }
    throw new Error('fixture');
  } };
  let release!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  const a = context.run('trace-a', () => ejecutarLecturaManager(flight, 'studio-a', async () => {
    await blocked; assert.equal(context.getStore(), 'trace-a'); return 'a';
  }));
  const b = context.run('trace-b', () => ejecutarLecturaManager(flight, 'studio-b', async () => {
    assert.equal(context.getStore(), 'trace-b'); return 'b';
  }));
  assert.equal(await b, 'b'); release(); assert.equal(await a, 'a');
  assert.deepEqual(spans.map(s => s.parent), ['trace-a', 'trace-b']);
  assert.ok(spans.every(s => s.ended));
  assert.notEqual(spans[0].attrs?.['flight.studio'], spans[1].attrs?.['flight.studio']);
  assert.equal(context.getStore(), undefined);
});
test('un reintento interno no abre otra operación ni altera la excepción terminal', async () => {
  const factory = crearFlight({ clave }); const ops: Flight[] = [];
  const flight = { iniciar(input: Parameters<typeof factory.iniciar>[0]) { const op = factory.iniciar(input); ops.push(op); return op; } };
  let attempts = 0;
  assert.equal(await ejecutarLecturaManager(flight, 'studio-a', async () => {
    // Simula un retry que YA existe en el consumidor, no añadido por Flight.
    try { attempts++; throw new Error('temporary'); } catch { attempts++; return 7; }
  }), 7);
  assert.equal(attempts, 2); assert.equal(ops.length, 1);
  const original = new Error('terminal');
  await assert.rejects(ejecutarLecturaManager(flight, 'studio-a', async () => { throw original; }), e => e === original);
  assert.equal(ops[1].estado().registro?.resultado, 'exception');
});
