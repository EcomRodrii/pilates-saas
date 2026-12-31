import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Inngest, NonRetriableError, RetryAfterError } from 'inngest';
import { serve } from 'inngest/edge';
import { SanearErroresMiddleware, codigoDeFallo, errorParaInngest } from './sanear-errores.ts';

const DATO = 'ana.perez@example.com';
const sucio = <E extends Error>(e: E) => Object.assign(e, { cause: new Error(`causa ${DATO}`), detalle: DATO });

// Ejecuta una función con el SDK de verdad y devuelve lo que saldría hacia Inngest.
async function ejecutar(
  handler: Parameters<Inngest['createFunction']>[1],
  cuerpo: Record<string, unknown> = {},
  opciones: Record<string, unknown> = {},
) {
  const cliente = new Inngest({ id: 'prueba', isDev: true, middleware: [SanearErroresMiddleware] });
  const fn = cliente.createFunction({ id: 'fn', triggers: [{ event: 'prueba/x' }], ...opciones }, handler);
  const POST = serve({ client: cliente, functions: [fn] });
  const fnId = cuerpo.fnId ?? 'prueba-fn';
  const event = (cuerpo.event as object) ?? { name: 'prueba/x', data: {} };
  const res = await POST(new Request(`http://localhost/api/inngest?fnId=${fnId}&stepId=step`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', host: 'localhost' },
    body: JSON.stringify({
      event, events: [event], steps: cuerpo.steps ?? {}, use_api: false,
      ctx: { run_id: 'run', attempt: 0, stack: { stack: [], current: 0 } },
    }),
  }));
  return { texto: await res.text(), cabeceras: res.headers, estado: res.status };
}

const sinDatos = (texto: string) => {
  assert.ok(!texto.includes(DATO), texto);
  assert.doesNotMatch(texto, /causa|\.test\.ts|\n\s+at /);
};

test('un paso que falla: sale solo el código y se sigue reintentando', async () => {
  const r = await ejecutar(async ({ step }) => {
    await step.run('a', () => { throw sucio(new Error(`duplicate key ${DATO}`)); });
  });
  sinDatos(r.texto);
  assert.match(r.texto, /Fallo interno \[INTERNO\]/);
  assert.match(r.texto, /"op":"StepError"/);
});

test('NonRetriableError en un paso sigue sin reintentarse', async () => {
  const r = await ejecutar(async ({ step }) => {
    await step.run('a', () => { throw sucio(new NonRetriableError(DATO)); });
  });
  sinDatos(r.texto);
  assert.match(r.texto, /Fallo interno \[NO_REINTENTABLE\]/);
  assert.match(r.texto, /"op":"StepFailed"/);
});

test('fuera de un paso: RetryAfterError conserva su plazo y NonRetriableError su cabecera', async () => {
  const diferido = await ejecutar(async () => { throw sucio(new RetryAfterError(DATO, 30_000)); });
  sinDatos(diferido.texto);
  assert.equal(diferido.cabeceras.get('retry-after'), '30');
  assert.equal(diferido.cabeceras.get('x-inngest-no-retry'), 'false');

  const definitivo = await ejecutar(async () => { throw sucio(new NonRetriableError(DATO)); });
  sinDatos(definitivo.texto);
  assert.equal(definitivo.cabeceras.get('x-inngest-no-retry'), 'true');
});

test('paso que agotó reintentos: el StepError no vuelve a reintentar la función', async () => {
  const primero = await ejecutar(async ({ step }) => { await step.run('a', () => 1); });
  const id = /"id":"([0-9a-f]{40})"/.exec(primero.texto)?.[1];
  assert.ok(id, primero.texto);
  const r = await ejecutar(
    async ({ step }) => { await step.run('a', () => 1); },
    { steps: { [id]: { type: 'error', error: { name: 'Error', message: DATO, stack: '' } } } },
  );
  sinDatos(r.texto);
  assert.equal(r.cabeceras.get('x-inngest-no-retry'), 'true');
});

test('onFailure: se ejecuta y su propio error sale saneado', async () => {
  let llamado = false;
  const r = await ejecutar(
    async () => {},
    {
      fnId: 'prueba-fn-failure',
      event: { name: 'inngest/function.failed', data: { function_id: 'prueba-fn', run_id: 'r', error: { message: 'Fallo interno [INTERNO]' }, event: { name: 'prueba/x', data: {} } } },
    },
    { onFailure: async () => { llamado = true; throw sucio(new Error(DATO)); } },
  );
  assert.ok(llamado, r.texto);
  sinDatos(r.texto);
  assert.match(r.texto, /Fallo interno \[INTERNO\]/);
});

test('códigos: el de base de datos se conserva; otro texto en `code` o en el mensaje, no', () => {
  assert.equal(errorParaInngest(Object.assign(new Error(DATO), { code: '23505' })).message, 'Fallo interno [BD_23505]');
  assert.equal(errorParaInngest({ message: DATO, code: '28001' }).message, 'Fallo interno [INTERNO]');
  assert.equal(errorParaInngest(DATO).message, 'Fallo interno [INTERNO]');
  assert.equal(codigoDeFallo({ message: 'Fallo interno [BD_23505]' }), 'BD_23505');
  assert.equal(codigoDeFallo({ message: DATO }), 'SIN_CODIGO');
});

test('el cliente lleva el saneado siempre y la alerta final no copia el evento', () => {
  const leer = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');
  assert.match(leer('./client.ts'), /middleware: \[SanearErroresMiddleware, \.\.\.middlewareCifradoInngest\(\)\]/);
  assert.match(leer('./fallo-terminal.ts'), /extra: \{ runId: data\.run_id, codigo \},/);
});
