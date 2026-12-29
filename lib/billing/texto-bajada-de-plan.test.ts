// I-079: bajar de plan no se hace desde la app, se pide a soporte. Los textos que hablan de cambiar de plan lo dicen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tarjetaDePlan } from '../alta/bienvenida.ts';

const leer = (ruta: string) => readFileSync(new URL(`../../${ruta}`, import.meta.url), 'utf8').replace(/\s+/g, ' ');
const SOPORTE = /bajar de plan, escríbenos a soporte@tentare\.app/;

test('precios y ayuda dicen que para bajar de plan se escribe a soporte', () => {
  assert.match(leer('app/precios/page.tsx'), SOPORTE);
  assert.match(leer('components/ayuda/articulos/empezar-crear-tu-cuenta.tsx'), SOPORTE);
});

test('la bienvenida no promete bajar de plan desde Configuración', () => {
  const { pie } = tarjetaDePlan('BASE', { gratis: true });
  assert.match(pie, /subir de plan cuando quieras, en Configuración; para bajar, escríbenos a soporte@tentare\.app\.$/);
});
