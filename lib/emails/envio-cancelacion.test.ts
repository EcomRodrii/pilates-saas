// Proveedor simulado: no sale ningún correo. Cubre lo que un 429 de Resend no puede romper en un aviso de clase.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claveEnvio } from './clave-envio.ts';
import { enviarEmailTransaccional } from './send-server.ts';
import { enviarEmailesCambioClase } from './enviar-cambio-clase.ts';

// El CI trae variables de base de datos de mentira: las consultas de plantilla y marca también pasan por `fetch`. Solo
// lo que va a Resend cuenta como envío; el resto contesta vacío y no sale a la red.
const esEnvio = (url: unknown) => new URL(url instanceof Request ? url.url : String(url)).hostname === 'api.resend.com';
const sinFilas = () => new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });

function proveedor(respuestas: Array<{ status: number; body: unknown }>) {
  const claves: (string | null)[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    if (!esEnvio(url)) return sinFilas();
    claves.push(new Headers(init?.headers).get('idempotency-key'));
    const r = respuestas.shift() ?? { status: 200, body: { id: 'de-mas' } };
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { claves, restaurar: () => { globalThis.fetch = original; } };
}

const LIMITE = { status: 429, body: { name: 'rate_limit_exceeded', message: 'Too many requests', statusCode: 429 } };
const HECHO = { status: 200, body: { id: 'enviado-1' } };
const aviso = {
  tipo: 'cancelacion' as const, to: 'clienta@estudio-prueba.es', toName: 'Clienta',
  data: { claseNombre: 'Reformer', fecha: 'miércoles 6 de enero', hora: '10:00', sala: 'Sala 1', instructor: 'Ana' },
};

test('un 429 se reintenta con la misma clave y el aviso sale', async () => {
  process.env.RESEND_API_KEY = 're_prueba';
  const p = proveedor([LIMITE, HECHO]);
  try {
    const r = await enviarEmailTransaccional({ ...aviso, idempotencyKey: 'cierre-centro-s1-c1' });
    assert.deepEqual(r, { ok: true, id: 'enviado-1' });
    assert.deepEqual(p.claves, ['cierre-centro-s1-c1', 'cierre-centro-s1-c1']);
  } finally { p.restaurar(); }
});

test('sin clave del hecho, el reintento lleva una de usar y tirar; un fallo permanente no se reintenta', async () => {
  process.env.RESEND_API_KEY = 're_prueba';
  const p = proveedor([LIMITE, HECHO, { status: 422, body: { name: 'validation_error', message: 'mal', statusCode: 422 } }]);
  try {
    await enviarEmailTransaccional(aviso);
    assert.ok(p.claves[0] && p.claves[0] === p.claves[1]);
    const r = await enviarEmailTransaccional(aviso);
    assert.equal(r.ok, false);
    assert.equal(p.claves.length, 3);
    assert.notEqual(p.claves[2], p.claves[0]);
  } finally { p.restaurar(); }
});

test('la clave del aviso repite para el mismo hecho y no lleva datos personales', () => {
  const a = claveEnvio('aviso-cancelacion', 'reserva-1', 'clienta@estudio-prueba.es', 'Clase cancelada', '<p>10:00</p>');
  assert.equal(a, claveEnvio('aviso-cancelacion', 'reserva-1', 'clienta@estudio-prueba.es', 'Clase cancelada', '<p>10:00</p>'));
  assert.notEqual(a, claveEnvio('aviso-cancelacion', 'reserva-2', 'clienta@estudio-prueba.es', 'Clase cancelada', '<p>10:00</p>'));
  assert.ok(!a.includes('clienta') && a.length <= 256);
});

test('un aviso a muchas sale de cuatro en cuatro y un 429 no pierde a ninguna', async () => {
  process.env.RESEND_API_KEY = 're_prueba';
  const original = globalThis.fetch;
  let enVuelo = 0, maximo = 0, llamadas = 0;
  globalThis.fetch = (async (url: unknown) => {
    if (!esEnvio(url)) return sinFilas();
    const n = ++llamadas;
    maximo = Math.max(maximo, ++enVuelo);
    await new Promise((r) => setTimeout(r, 5));
    enVuelo--;
    const r = n === 1 ? LIMITE : HECHO;
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  try {
    const destinatarias = Array.from({ length: 9 }, (_, i) => ({ email: `clienta${i}@estudio-prueba.es`, nombre: 'Clienta' }));
    const r = await enviarEmailesCambioClase('estudio-prueba', destinatarias, { ...aviso.data, cambioHora: true });
    assert.deepEqual(r, { enviados: 9, sinEmail: 0 });
    assert.equal(maximo, 4);
    assert.equal(llamadas, 10);
  } finally { globalThis.fetch = original; }
});
