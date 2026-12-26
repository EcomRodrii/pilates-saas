import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import Stripe from 'stripe';
import { clienteStripeComoNode } from './stripe-cliente-como-node.ts';
import { esRespuestaRepetida } from './matricula-online.ts';

// Un servidor mínimo en localhost que repite por clave de idempotencia, como Stripe.
const claves = new Set<string>();
const sesion = JSON.stringify({ id: 'cs_test_1', object: 'checkout.session', status: 'open' });
const cabecerasDe = (clave: string) => {
  const repetida = claves.has(clave);
  claves.add(clave);
  return { 'content-type': 'application/json', ...(repetida ? { 'idempotent-replayed': 'true' } : {}) };
};
const servidor = createServer((req, res) => {
  req.resume();
  req.on('end', () => { res.writeHead(200, cabecerasDe(String(req.headers['idempotency-key']))); res.end(sesion); });
});

before(() => new Promise<void>((r) => servidor.listen(0, '127.0.0.1', r)));
after(() => { servidor.closeAllConnections(); servidor.close(); });

async function crearDosVeces(stripe: Stripe, clave: string) {
  const crear = () => stripe.checkout.sessions.create({ mode: 'payment' }, { idempotencyKey: clave });
  return [esRespuestaRepetida(await crear()), esRespuestaRepetida(await crear())];
}

const deFetch = () => Stripe.createFetchHttpClient((async (_u: unknown, init?: RequestInit) =>
  new Response(sesion, { status: 200, headers: cabecerasDe(new Headers(init?.headers).get('idempotency-key') ?? '') })) as typeof fetch);

test('el cliente de Node, el del servidor, ve la respuesta repetida', async () => {
  const stripe = new Stripe('sk_test_123', { host: '127.0.0.1', port: (servidor.address() as AddressInfo).port, protocol: 'http', maxNetworkRetries: 0 });
  assert.deepEqual(await crearDosVeces(stripe, 'node'), [false, true]);
});

test('el cliente de `fetch` sin adaptar NO la ve (por eso se adapta en los arneses)', async () => {
  const stripe = new Stripe('sk_test_123', { httpClient: deFetch(), maxNetworkRetries: 0 });
  assert.deepEqual(await crearDosVeces(stripe, 'fetch-crudo'), [false, false]);
});

test('el cliente de `fetch` adaptado la ve, como el de Node', async () => {
  const httpClient = clienteStripeComoNode(deFetch()) as Stripe.HttpClient;
  const stripe = new Stripe('sk_test_123', { httpClient, maxNetworkRetries: 0 });
  assert.deepEqual(await crearDosVeces(stripe, 'fetch-adaptado'), [false, true]);
});
