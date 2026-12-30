// I-079: bajar de plan se pide a soporte, con la regla de devolución decidida el 30-dic-2026.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tarjetaDePlan } from '../alta/bienvenida.ts';
import { TEXTO_BAJAR_DE_PLAN } from './texto-bajada-de-plan.ts';

const leer = (ruta: string) => readFileSync(new URL(`../../${ruta}`, import.meta.url), 'utf8').replace(/\s+/g, ' ');
const SOPORTE = /bajar de plan, escríbenos a soporte@tentare\.app/;

test('la regla: antes de renovar se revisa la devolución; después, siguiente factura', () => {
  assert.match(TEXTO_BAJAR_DE_PLAN, SOPORTE);
  assert.match(TEXTO_BAJAR_DE_PLAN, /antes de renovar y ya se te ha cobrado el plan anterior, revisamos tu caso/);
  assert.match(TEXTO_BAJAR_DE_PLAN, /si lo pides después, se aplica desde la siguiente factura/);
});

test('precios, ayuda y «Mi suscripción» usan ese mismo texto', () => {
  for (const ruta of ['app/precios/page.tsx', 'components/ayuda/articulos/empezar-crear-tu-cuenta.tsx', 'components/billing/suscripcion-vista.tsx']) {
    assert.match(leer(ruta), /(\+ |\{)TEXTO_BAJAR_DE_PLAN( \+|\})/, ruta);
  }
});

test('la bienvenida no promete bajar de plan desde Configuración', () => {
  const { pie } = tarjetaDePlan('BASE', { gratis: true });
  assert.match(pie, /subir de plan cuando quieras, en Configuración; para bajar, escríbenos a soporte@tentare\.app\.$/);
});
