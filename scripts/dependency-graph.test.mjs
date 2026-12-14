import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const analyzer = fileURLToPath(new URL('./dependency-graph.mjs', import.meta.url));

test('resuelve dependencias, ciclos y alcance inverso', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'tentare-graph-'));

  try {
    mkdirSync(path.join(dir, 'src'));

    const files = {
      'tsconfig.json': JSON.stringify({
        compilerOptions: {
          module: 'ESNext',
          moduleResolution: 'Bundler',
          target: 'ES2022',
          baseUrl: '.',
          paths: { '@/*': ['./src/*'] }
        },
        include: ['src/**/*.ts']
      }),
      'src/a.ts': "import { b } from '@/b'; export const a = b;",
      'src/b.ts': "import { c } from './c'; export const b = c; export type B = number;",
      'src/c.ts': "import { b } from './b'; export const c = 1;",
      'src/d.ts': "import { c } from './c'; export const d = c;",
      'src/e.ts': "import type { B } from './b'; export type E = B;",
      'src/f.ts': "import { b, type B } from './b'; export const f: B = b;"
    };

    for (const [file, content] of Object.entries(files)) {
      writeFileSync(path.join(dir, file), content);
    }

    const output = execFileSync(
      process.execPath,
      [analyzer, 'src/b.ts'],
      {
        cwd: dir,
        encoding: 'utf8',
        env: {
          ...process.env,
          NO_COLOR: '1',
          FORCE_COLOR: '0'
        }
      }
    );

    assert.match(output, /^Archivos: 6$/m);
    assert.match(output, /^Dependencias internas: 6$/m);
    assert.match(output, /^Importaciones internas sin resolver: 0$/m);
    assert.match(output, /^Dependencias de ejecución: 4$/m);
    assert.match(output, /^Dependencias solo de tipos: 1$/m);
    assert.match(output, /^Dependencias mixtas: 1$/m);
    assert.match(output, /^Grupos de dependencias circulares: 1$/m);
    assert.match(output, /^Dependientes directos: 4$/m);
    assert.match(output, /^Dependientes totales: 5$/m);
    assert.match(output, /src\/a\.ts/);
    assert.match(output, /src\/c\.ts/);

  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('separa impacto de ejecución y compilación', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'tentare-impact-'));

  try {
    mkdirSync(path.join(dir, 'src'));

    const files = {
      'tsconfig.json': JSON.stringify({
        compilerOptions: {
          module: 'ESNext',
          moduleResolution: 'Bundler',
          target: 'ES2022',
          paths: { '@/*': ['./src/*'] }
        },
        include: ['src/**/*.ts']
      }),
      'src/base.ts': 'export type T = number; export const valor = 1;',
      'src/tipos.ts': "import type { T } from './base'; export type U = T;",
      'src/consumidor.ts': "import type { U } from './tipos'; export type V = U;",
      'src/runtime.ts': "import { valor } from './base'; export const resultado = valor;"
    };

    for (const [file, content] of Object.entries(files)) {
      writeFileSync(path.join(dir, file), content);
    }

    const output = execFileSync(
      process.execPath,
      [analyzer, 'src/base.ts'],
      {
        cwd: dir,
        encoding: 'utf8',
        env: {
          ...process.env,
          NO_COLOR: '1',
          FORCE_COLOR: '0'
        }
      }
    );

    assert.match(output, /^Archivos: 4$/m);
    assert.match(output, /^Dependencias solo de tipos: 2$/m);
    assert.match(output, /^Impacto de ejecución: 1$/m);
    assert.match(output, /^Impacto de compilación: 3$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
