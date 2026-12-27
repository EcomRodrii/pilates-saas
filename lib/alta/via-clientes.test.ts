import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rutaDeVia, viaElegida } from './via-clientes.ts';

// A qué pantalla lleva luego «Trae a tus clientes» del panel.

test('la plantilla se sube en Clientes › Importar; lo demás, en la Migración Mágica', () => {
  assert.equal(rutaDeVia('plantilla'), '/clientas/importar');
  assert.equal(rutaDeVia('magia'), '/migracion');
  assert.equal(rutaDeVia('programa'), '/migracion');
  assert.equal(rutaDeVia(null), '/migracion');
});

test('sin almacenamiento (o sin haber elegido) vale la que le toca por lo que contestó', () => {
  // En Node no hay `window`: el mismo camino que un navegador con los datos del sitio bloqueados.
  assert.equal(viaElegida('studio-x', null), null);
});

test('lo que eligió en el alta de antes, en este navegador, manda, y un valor raro no', () => {
  const datos = new Map<string, string>();
  const g = globalThis as { window?: unknown };
  g.window = { localStorage: { getItem: (k: string) => datos.get(k) ?? null } };
  try {
    datos.set('tentare-alta-via:studio-x', 'plantilla');
    assert.equal(viaElegida('studio-x', null), 'plantilla');
    assert.equal(viaElegida('studio-y', null), null, 'la de un estudio no vale para otro');
    for (const k of datos.keys()) datos.set(k, 'inventada');
    assert.equal(viaElegida('studio-x', null), null);
  } finally {
    delete g.window;
  }
});
