import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

// `sr-only` deja las cosas en 1 px, pero una <table> no baja de lo que mide su texto: en Safari sobresale y la página se puede arrastrar
// de lado (Informes a 320 px, 26-dic-2026). Chrome no lo cuenta, así que la prueba de anchos de Chromium no lo ve.
test('ninguna tabla lleva `sr-only`: se oculta la caja que la contiene', () => {
  const malas: string[] = [];
  for (const raiz of ['app', 'components']) {
    for (const f of readdirSync(raiz, { recursive: true, encoding: 'utf8' })) {
      if (!f.endsWith('.tsx')) continue;
      const ruta = join(raiz, f);
      if (/<table\b[^>]*\bsr-only\b/.test(readFileSync(ruta, 'utf8'))) malas.push(ruta);
    }
  }
  assert.deepEqual(malas, []);
});
