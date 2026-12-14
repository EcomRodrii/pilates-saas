import ts from 'typescript';

export function clasificarDependencia(node) {
  if (
    ts.isImportDeclaration(node) ||
    ts.isExportDeclaration(node)
  ) {
    const clause = ts.isImportDeclaration(node)
      ? node.importClause
      : node;

    if (clause?.isTypeOnly) return 'type';

    const bindings = ts.isImportDeclaration(node)
      ? node.importClause?.namedBindings
      : node.exportClause;

    const elements =
      bindings &&
      (ts.isNamedImports(bindings) ||
       ts.isNamedExports(bindings))
        ? bindings.elements
        : [];

    const tieneValor =
      Boolean(ts.isImportDeclaration(node) &&
        node.importClause?.name) ||
      Boolean(ts.isImportDeclaration(node) &&
        bindings &&
        ts.isNamespaceImport(bindings));

    if (
      elements.length > 0 &&
      !tieneValor &&
      elements.every(x => x.isTypeOnly)
    ) {
      return 'type';
    }

    if (elements.some(x => x.isTypeOnly)) {
      return 'mixed';
    }

    return 'runtime';
  }

  return 'runtime';
}
