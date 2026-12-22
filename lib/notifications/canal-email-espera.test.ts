// ROOM 58 · el aviso de la lista de espera por el canal EMAIL REAL del motor (adaptador + plantilla del estudio + SDK de
// Resend), con el transporte de red SIMULADO dentro de este mismo test. No sale ningún correo: `fetch` hacia api.resend.com se
// sustituye y cualquier otro host revienta el test. Destinatario ficticio (`…@rls-test.invalid`).
//
// Qué se prueba y qué NO:
//   · SENT = Resend ACEPTÓ el correo (devolvió un id). Es «encolado por el proveedor», NO «entregado en la bandeja»: el motor
//     no tiene ningún webhook que lo promueva a DELIVERED para el email, así que aquí no se afirma entrega.
//   · Si Resend devuelve error (o la red cae) el canal devuelve FAILED con el motivo, nunca SENT.
//   · No se prueba la entrega real, ni DNS/dominio del remitente, ni el comportamiento de un proveedor real.
//
// Los alias `@/…` (que usa el canal al cargar la plantilla) los resuelve un hook REGISTRADO POR ESTE FICHERO: no se toca el
// hook global de los tests (scripts/register-test-hooks.mjs) y `node --test` aísla cada fichero en su propio proceso.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CANALES } from './channels.ts';
import type { NotificationRow, Recipient } from './types.ts';

const RAIZ = fileURLToPath(new URL('../../', import.meta.url));
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const base = RAIZ + specifier.slice(2);
      for (const c of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`]) {
        if (existsSync(c) && statSync(c).isFile()) return nextResolve(pathToFileURL(c).href, context);
      }
    }
    return nextResolve(specifier, context);
  },
});

const EMAIL_FICTICIO = 'ficticia.room58@rls-test.invalid';
const noti = {
  id: 'not-room58-1', studioId: 'estudio-sin-base', title: 'Se ha liberado una plaza en Mix 4',
  body: 'Puedes hacerla tuya hasta las 18:30 del 30 de enero. Si no la coges, pasa a la siguiente persona.',
  deepLink: '/portal/pilates-boutique/comprar',
} as unknown as NotificationRow;
const socia = { role: 'SOCIA', userId: null, socioId: 'socio-1', nombre: 'Ana Ficticia', email: EMAIL_FICTICIO, telefono: null } as unknown as Recipient;

type Llamada = { url: string; to: string[]; subject: string; html: string; idem: string | null };

/** Sustituye `fetch`: api.resend.com contesta lo que diga `responder`; cualquier otro host es un fallo del test. */
function conResend(responder: (intento: number) => { status: number; json: unknown } | 'red-caida') {
  const original = globalThis.fetch;
  const llamadas: Llamada[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith('https://api.resend.com/')) throw new Error(`host inesperado en el test: ${url}`);
    const b = JSON.parse(String(init?.body ?? '{}')) as { to: string[]; subject: string; html: string };
    llamadas.push({ url, to: b.to, subject: b.subject, html: b.html, idem: new Headers(init?.headers).get('idempotency-key') });
    const r = responder(llamadas.length);
    if (r === 'red-caida') throw new TypeError('fetch failed');
    return new Response(JSON.stringify(r.json), { status: r.status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  const clave = process.env.RESEND_API_KEY;
  process.env.RESEND_API_KEY = 're_ci_ficticia_sin_red';
  return {
    llamadas,
    restaurar() { globalThis.fetch = original; if (clave === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = clave; },
  };
}
const enviar = (destinatario: Recipient = socia) => CANALES.EMAIL!.enviar({ admin: {} as never, notificacion: noti, destinatario });

test('Resend acepta: SENT con el id del proveedor; el correo lleva la plantilla del aviso, el destino ficticio y clave de idempotencia', async () => {
  const t = conResend(() => ({ status: 200, json: { id: 'sim-aceptado-1' } }));
  try {
    const r = await enviar();
    assert.deepEqual([r.status, r.providerId], ['SENT', 'sim-aceptado-1']);
    assert.equal(t.llamadas.length, 1);
    const c = t.llamadas[0];
    assert.deepEqual(c.to, [EMAIL_FICTICIO]);
    assert.equal(c.subject, noti.title);
    assert.equal(c.idem, `noti-${noti.id}`);
    assert.match(c.html, /Se ha liberado una plaza en Mix 4/);
    assert.match(c.html, /hasta las 18:30 del 30 de enero/);
    assert.match(c.html, /\/portal\/pilates-boutique\/comprar/, 'el botón lleva a comprar');
  } finally { t.restaurar(); }
});

test('Resend rechaza (error permanente): FAILED con el motivo, nunca SENT, y no se reintenta en vano', async () => {
  const t = conResend(() => ({ status: 422, json: { name: 'validation_error', message: 'The `to` field must be a valid email address.', statusCode: 422 } }));
  try {
    const r = await enviar();
    assert.equal(r.status, 'FAILED');
    assert.match(r.error ?? '', /valid email/);
    assert.equal(r.providerId, undefined, 'sin id de proveedor: no hay nada encolado');
    assert.equal(t.llamadas.length, 1, 'un error permanente no se reintenta');
  } finally { t.restaurar(); }
});

test('Resend con límite de tasa (transitorio): reintenta UNA vez con la misma clave y, si acepta, SENT sin duplicar', async () => {
  const t = conResend(n => n === 1
    ? { status: 429, json: { name: 'rate_limit_exceeded', message: 'Too many requests', statusCode: 429 } }
    : { status: 200, json: { id: 'sim-aceptado-2' } });
  try {
    const r = await enviar();
    assert.deepEqual([r.status, r.providerId], ['SENT', 'sim-aceptado-2']);
    assert.equal(t.llamadas.length, 2);
    assert.equal(t.llamadas[0].idem, t.llamadas[1].idem, 'mismo idempotency-key: Resend no puede mandarlo dos veces');
  } finally { t.restaurar(); }
});

test('Resend sigue con error transitorio tras los intentos, o la red cae: FAILED (no «encolado»)', async () => {
  const a = conResend(() => ({ status: 500, json: { name: 'internal_server_error', message: 'Algo falló en Resend', statusCode: 500 } }));
  try {
    const r = await enviar();
    assert.equal(r.status, 'FAILED');
    assert.match(r.error ?? '', /Algo falló en Resend/);
    assert.equal(a.llamadas.length, 2, 'dos intentos y se rinde');
  } finally { a.restaurar(); }
  const b = conResend(() => 'red-caida');
  try {
    const r = await enviar();
    assert.equal(r.status, 'FAILED');
    assert.ok(r.error);
  } finally { b.restaurar(); }
});

test('sin Resend configurado o sin email: SKIPPED (no aplica), sin tocar la red', async () => {
  const t = conResend(() => ({ status: 200, json: { id: 'no-debería-llamarse' } }));
  try {
    process.env.RESEND_API_KEY = 're_XXXX_de_plantilla';
    const sinClave = await enviar();
    assert.deepEqual([sinClave.status, sinClave.error], ['SKIPPED', 'email no configurado']);
    process.env.RESEND_API_KEY = 're_ci_ficticia_sin_red';
    const sinEmail = await enviar({ ...socia, email: null } as unknown as Recipient);
    assert.deepEqual([sinEmail.status, sinEmail.error], ['SKIPPED', 'destinatario sin email']);
    assert.equal(t.llamadas.length, 0);
  } finally { t.restaurar(); }
});
