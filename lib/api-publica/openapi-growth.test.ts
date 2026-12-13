import test from 'node:test';
import assert from 'node:assert/strict';
import { documentoOpenApi, RUTAS } from './openapi.ts';
import { LEGAL } from '../legal-info.ts';

test('la API publica operaciones identificables sin cambiar rutas, permisos ni respuestas', () => {
  const doc = documentoOpenApi(LEGAL.url);
  const ids = new Set<string>();
  for (const [path, methods] of Object.entries(RUTAS)) {
    for (const [method, operation] of Object.entries(methods as Record<string, Record<string, unknown>>)) {
      if (!['get', 'post', 'put', 'patch', 'delete'].includes(method)) continue;
      const actual = doc.paths[path][method] as Record<string, unknown>;
      const { operationId, ...rest } = actual;
      assert.deepEqual(rest, operation);
      assert.equal(typeof operationId, 'string');
      assert.ok(!ids.has(operationId as string), `operationId duplicado: ${operationId}`);
      ids.add(operationId as string);
    }
  }
  assert.ok(ids.size > 10);
  assert.equal(doc.externalDocs.url, `${LEGAL.url}/desarrolladores`);
});
