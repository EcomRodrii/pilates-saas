import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CAPTURAS_APP, rutaCapturaApp } from '../components/web/home/capturas-app.ts';

// Las capturas de la app del cliente solo se nombran en `capturas-app.ts`: un nombre escrito a mano en otra pantalla
// se queda con la versión vieja cuando se rehacen (le pasó a /estudios, con `-v3` meses después de salir `-v4`).

const FUENTE = join('components', 'web', 'home', 'capturas-app.ts');
// #3430 reescribe este fichero y ya no nombra la captura (hoy apunta a la vigente, v4). Quitar al fusionarlo.
const LO_CAMBIA_3430 = join('components', 'configuracion', 'escaparate', 'mi-app-escaparate.tsx');

test('ninguna pantalla escribe a mano la ruta de una captura de la app', () => {
  const sueltas = ['app', 'components', 'lib'].flatMap((raiz) => (readdirSync(raiz, { recursive: true }) as string[])
    .map((f) => join(raiz, f))
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.ts$/.test(f) && f !== FUENTE && f !== LO_CAMBIA_3430)
    .filter((f) => /landing\/capturas\/app-alumna|['"`]app-alumna-[a-z-]+-v\d/.test(readFileSync(f, 'utf8'))));
  assert.deepEqual(sueltas, []);
});

test('cada captura de la fuente tiene sus cuatro ficheros', () => {
  for (const { n } of Object.values(CAPTURAS_APP)) {
    for (const ancho of [390, 780] as const) {
      for (const ext of ['avif', 'webp'] as const) assert.ok(existsSync(join('public', rutaCapturaApp(n, ancho, ext))), rutaCapturaApp(n, ancho, ext));
    }
  }
});
