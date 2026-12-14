#!/usr/bin/env node
import ts from 'typescript';
import { clasificarDependencia } from './dependency-classifier.mjs';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const configPath = ts.findConfigFile(root, ts.sys.fileExists, 'tsconfig.json');
if (!configPath) throw new Error('No se encuentra tsconfig.json');

const config = ts.readConfigFile(configPath, ts.sys.readFile);
if (config.error) throw new Error('No se puede leer tsconfig.json');

const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
if (parsed.errors.length) throw new Error('Configuración TypeScript inválida');

const files = parsed.fileNames
  .filter(f => /\.[cm]?[jt]sx?$/.test(f))
  .map(f => path.resolve(f));

const nodes = new Set(files);
const graph = new Map(files.map(f => [f, new Set()]));
const reverse = new Map(files.map(f => [f, new Set()]));
const reverseRuntime = new Map(files.map(f => [f, new Set()]));
const cache = ts.createModuleResolutionCache(root, f => f, parsed.options);

let resolvedEdges = 0;
const edgeKinds = { runtime: 0, type: 0, mixed: 0 };
let unresolvedInternal = 0;
let cssImports = 0;

function importsOf(file) {
  const source = ts.createSourceFile(
    file,
    fs.readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true
  );
  const imports = new Map();

  function register(specifier, kind) {
    const previous = imports.get(specifier);
    if (!previous) {
      imports.set(specifier, kind);
    } else if (previous !== kind) {
      imports.set(specifier, 'mixed');
    }
  }

  function walk(node) {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      register(node.moduleSpecifier.text, clasificarDependencia(node));
    }

    if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference) &&
      node.moduleReference.expression &&
      ts.isStringLiteral(node.moduleReference.expression)
    ) {
      register(node.moduleReference.expression.text, 'runtime');
    }

    if (
      ts.isCallExpression(node) &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0]) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
    ) {
      register(node.arguments[0].text, 'runtime');
    }

    ts.forEachChild(node, walk);
  }

  walk(source);
  return imports;
}

for (const file of files) {
  for (const [specifier, kind] of importsOf(file)) {
    const internal = specifier.startsWith('.') || specifier.startsWith('@/');
    if (!internal) continue;

    const resolved = ts.resolveModuleName(
      specifier, file, parsed.options, ts.sys, cache
    ).resolvedModule?.resolvedFileName;

    if (!resolved) {
      if (/\.css$/i.test(specifier)) {
        cssImports++;
        continue;
      }

      unresolvedInternal++;
      console.warn(
        '[SIN RESOLVER]',
        path.relative(root, file),
        '→',
        specifier
      );
      continue;
    }

    const target = path.resolve(resolved);
    if (!nodes.has(target) || target === file) continue;

    graph.get(file).add(target);
    reverse.get(target).add(file);
    if (kind !== 'type') reverseRuntime.get(target).add(file);
    resolvedEdges++;
    edgeKinds[kind]++;
  }
}

function dependentsOf(start, reverseMap = reverse) {
  const visited = new Set();
  const queue = [...(reverseMap.get(start) ?? [])];

  while (queue.length) {
    const current = queue.pop();
    if (visited.has(current) || current === start) continue;

    visited.add(current);
    queue.push(...reverseMap.get(current));
  }
  return visited;
}

function impactByDepth(start, reverseMap = reverse) {
  const visited = new Set([start]);
  let frontier = [start];
  const levels = [];

  while (frontier.length) {
    const next = new Set();

    for (const file of frontier) {
      for (const dependent of reverseMap.get(file) ?? []) {
        if (visited.has(dependent)) continue;
        visited.add(dependent);
        next.add(dependent);
      }
    }

    if (!next.size) break;

    levels.push([...next].sort());
    frontier = [...next];
  }

  return levels;
}

function cycles() {
  let index = 0;
  const stack = [];
  const onStack = new Set();
  const ids = new Map();
  const low = new Map();
  const groups = [];

  function visit(v) {
    ids.set(v, index);
    low.set(v, index++);
    stack.push(v);
    onStack.add(v);

    for (const w of graph.get(v)) {
      if (!ids.has(w)) {
        visit(w);
        low.set(v, Math.min(low.get(v), low.get(w)));
      } else if (onStack.has(w)) {
        low.set(v, Math.min(low.get(v), ids.get(w)));
      }
    }

    if (low.get(v) === ids.get(v)) {
      const group = [];
      let w;
      do {
        w = stack.pop();
        onStack.delete(w);
        group.push(w);
      } while (w !== v);

      if (group.length > 1) groups.push(group);
    }
  }

  for (const file of files) {
    if (!ids.has(file)) visit(file);
  }

  return groups;
}

const relative = f => path.relative(root, f);
const groups = cycles();
const requested = process.argv[2];

console.log('=== TENTARE DEPENDENCY GRAPH ===');
console.log('Archivos:', files.length);
console.log('Dependencias internas:', resolvedEdges);
console.log('Dependencias de ejecución:', edgeKinds.runtime);
console.log('Dependencias solo de tipos:', edgeKinds.type);
console.log('Dependencias mixtas:', edgeKinds.mixed);
console.log('Importaciones CSS fuera del grafo:', cssImports);
console.log('Importaciones internas sin resolver:', unresolvedInternal);
console.log('Grupos de dependencias circulares:', groups.length);

if (requested) {
  const target = path.resolve(root, requested);

  if (!nodes.has(target)) {
    console.error('Archivo no incluido en el proyecto:', requested);
    process.exitCode = 1;
  } else {
    const direct = [...reverse.get(target)].sort();
    const indirect = [...dependentsOf(target)].sort();

    console.log('\nArchivo:', relative(target));
    console.log('Dependientes directos:', direct.length);
    console.log('Dependientes totales:', indirect.length);
    console.log(
      'Impacto de ejecución:',
      dependentsOf(target, reverseRuntime).size
    );
    console.log(
      'Impacto de compilación:',
      dependentsOf(target, reverse).size
    );

    const levels = impactByDepth(target);
    console.log('\n=== IMPACTO POR DISTANCIA ===');

    levels.forEach((level, index) => {
      console.log(
        `Nivel ${index + 1}: ${level.length} archivos`
      );
    });

    console.log(
      'Total por niveles:',
      levels.reduce((sum, level) => sum + level.length, 0)
    );
    console.log('\n=== AMPLIFICADORES DIRECTOS ===');

    const amplifiers = direct.map(file => ({
      file: relative(file),
      reachable: dependentsOf(file).size
    })).sort((a, b) => b.reachable - a.reachable);

    for (const item of amplifiers) {
      console.log(
        `${item.reachable} dependientes desde ${item.file}`
      );
    }

    console.log('\nDependientes directos:');
    direct.slice(0, 40).forEach(f => console.log(' -', relative(f)));

    if (direct.length > 40) {
      console.log(` ... y ${direct.length - 40} más`);
    }
  }
}

console.log('\nPrimeros grupos circulares:');
groups.slice(0, 5).forEach((group, i) => {
  console.log(`${i + 1}. ${group.length} archivos`);
  group.slice(0, 5).forEach(f => console.log(' -', relative(f)));
});
