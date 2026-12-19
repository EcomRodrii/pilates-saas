import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as Sentry from '@sentry/node';
import { sanearEventoSentry } from './sentry-scrub.ts';

// Las trazas salen saneadas solo si el SDK llama a `beforeSendTransaction`. Sentry 11 las manda por defecto
// span a span y entonces NO lo llama: hace falta `traceLifecycle: 'static'` en las tres configuraciones.

const CONFIGURACIONES = ['sentry.server.config.ts', 'sentry.edge.config.ts', 'lib/sentry-cliente.ts'];

test('las tres configuraciones de Sentry sanean las trazas y piden el envío por transacción', () => {
  for (const fichero of CONFIGURACIONES) {
    const codigo = readFileSync(new URL(`../${fichero}`, import.meta.url), 'utf8');
    assert.match(codigo, /beforeSendTransaction: sanearEventoSentry,/, fichero);
    assert.match(codigo, /traceLifecycle: 'static',/, fichero);
  }
});

test('con esa configuración, un correo metido en una traza no sale', async () => {
  const enviados: string[] = [];
  let saneadas = 0;
  Sentry.init({
    dsn: 'https://clave@sentry.invalid/1',
    tracesSampleRate: 1,
    traceLifecycle: 'static',
    beforeSendTransaction: (evento) => { saneadas += 1; return sanearEventoSentry(evento); },
    // Sin red: lo que habría salido se guarda aquí.
    transport: () => ({
      send: async (sobre: unknown) => { enviados.push(JSON.stringify(sobre)); return {}; },
      flush: async () => true,
    }),
  });
  try {
    Sentry.startSpan({ name: 'GET /api/x', op: 'http.server' }, () => {
      Sentry.startSpan({ name: 'consulta persona@example.com', attributes: { email: 'persona@example.com' } }, () => {});
    });
    await Sentry.flush(3000);
    assert.equal(saneadas, 1);
    assert.ok(enviados.some((e) => e.includes('"transaction"')), 'la transacción tiene que haberse enviado');
    assert.ok(!enviados.join('').includes('persona@example.com'), 'el correo salió sin sanear');
  } finally {
    await Sentry.close(2000);
  }
});
