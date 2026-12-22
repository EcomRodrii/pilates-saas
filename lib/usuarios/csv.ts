/** CSV para Excel en español (`;`), con las celdas que empiezan como fórmula neutralizadas. */
export function csv(filas: readonly (readonly string[])[]): string {
  const celda = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replaceAll('"', '""')}"`;
  return filas.map(f => f.map(celda).join(';')).join('\r\n');
}

export function descargarCsv(nombre: string, filas: readonly (readonly string[])[]): void {
  const url = URL.createObjectURL(new Blob(['﻿', csv(filas)], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  a.click();
  URL.revokeObjectURL(url);
}
