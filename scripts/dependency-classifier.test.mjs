import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { clasificarDependencia } from './dependency-classifier.mjs';

const casos = [
  ["import type { Reserva } from './x';", 'type'],
  ["import { type Reserva } from './x';", 'type'],
  ["import type Reserva from './x';", 'type'],
  ["import type * as Tipos from './x';", 'type'],
  ["import { crear, type Reserva } from './x';", 'mixed'],
  ["import Crear, { type Reserva } from './x';", 'mixed'],
  ["import { crear } from './x';", 'runtime'],
  ["import Crear from './x';", 'runtime'],
  ["import * as Modulo from './x';", 'runtime'],
  ["import './x';", 'runtime'],
  ["export type { Reserva } from './x';", 'type'],
  ["export { type Reserva } from './x';", 'type'],
  ["export { crear, type Reserva } from './x';", 'mixed'],
  ["export { crear } from './x';", 'runtime'],
  ["export * from './x';", 'runtime'],
  ["export type * from './x';", 'type']
];

test('clasifica declaraciones de TypeScript', () => {
  for (const [codigo, esperado] of casos) {
    const source = ts.createSourceFile(
      'ejemplo.ts',
      codigo,
      ts.ScriptTarget.Latest,
      true
    );

    assert.equal(source.parseDiagnostics.length, 0, codigo);

    assert.equal(
      clasificarDependencia(source.statements[0]),
      esperado,
      codigo
    );
  }
});
