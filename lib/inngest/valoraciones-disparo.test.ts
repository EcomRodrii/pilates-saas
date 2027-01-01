// Línea base del DISPARO de hoy (ruta del cron y barrido de 12 h): qué pasos corren y qué se manda a Inngest, sin
// ninguna variable de la cola. Un cambio de transporte apagado tiene que dejar esto igual.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';

Object.assign(process.env, {
  NEXT_PUBLIC_SUPABASE_URL: 'http://supabase.falso', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'ficticia',
  SUPABASE_SERVICE_ROLE_KEY: 'ficticia', SUPABASE_CRON_SECRET: 'secreto-ficticio', INNGEST_EVENT_KEY: 'ficticia',
});
delete process.env.COLA_VALORACIONES;
delete process.env.INNGEST_DEV;

const aBaseDeDatos: string[] = [];
const aInngest: { name: string; data: unknown }[] = [];
const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } });
const filas: Record<string, unknown[]> = {
  studios: [{ id: 'st', pedir_valoracion_por_email: true, app_pide_valoracion: true }],
  sesiones: [{ id: 'c1', studio_id: 'st' }],
  reservas: [{ id: 'r1', sesion_id: 'c1', socio_id: 's1', estado: 'ASISTIDA' }],
  socios: [{ id: 's1', borrado_en: null }],
};
globalThis.fetch = (async (entrada: string | URL | Request, init: RequestInit = {}) => {
  const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
  if (url.host === 'supabase.falso') { aBaseDeDatos.push(`${init.method ?? 'GET'} ${url.pathname}`); return json(filas[url.pathname.split('/').pop()!] ?? []); }
  const cuerpo = JSON.parse(String(init.body)) as { name: string; data: unknown }[];
  aInngest.push(...[cuerpo].flat().map(e => ({ name: e.name, data: e.data })));
  return json({ ids: ['x'], status: 200 });
}) as typeof fetch;

const { POST } = await import('../../app/api/cron/valoraciones/route.ts');
const { valoracionesDispatcher } = await import('./valoraciones.ts');

test('ruta del cron: un evento por estudio con su id y la hora, y ninguna llamada a una cola', async () => {
  const res = await POST(new NextRequest('http://x/api/cron/valoraciones', { method: 'POST', headers: { authorization: 'Bearer secreto-ficticio' } }));
  const cuerpo = await res.json() as { ejecutadoEn: string; estudios: number };
  assert.equal(cuerpo.estudios, 1);
  assert.deepEqual(aInngest, [{ name: 'valoraciones/studio.sweep', data: { studioId: 'st', nowISO: cuerpo.ejecutadoEn } }]);
  assert.ok(aBaseDeDatos.length > 0 && aBaseDeDatos.every(l => l.startsWith('GET ') && !l.includes('/rpc/')), aBaseDeDatos.join());
});

test('barrido de 12 h: el mismo paso y el mismo reparto', async () => {
  const pasos: string[] = [], envios: unknown[] = [];
  const step = {
    run: async (id: string) => { pasos.push(id); return { nowISO: 'ahora', studios: [{ id: 'st' }] }; },
    sendEvent: async (id: string, e: unknown) => { envios.push([id, e]); },
  };
  const fn = (valoracionesDispatcher as unknown as { fn: (c: { step: unknown }) => Promise<unknown> }).fn;
  assert.equal((await fn({ step }) as { estudios: number }).estudios, 1);
  assert.deepEqual(pasos, ['list-studios-con-hora', 'reintentar-purgas-supresion']);
  assert.deepEqual(envios, [['fan-out-valoraciones-0', [{ name: 'valoraciones/studio.sweep', data: { studioId: 'st', nowISO: 'ahora' } }]]]);
});

test('con la cola, el barrido de 12 h también reintenta las purgas de supresión', async () => {
  process.env.COLA_VALORACIONES = 'on';
  const pasos: string[] = [];
  const step = {
    run: async (id: string) => { pasos.push(id); return { nowISO: 'ahora', estudios: 0 }; },
    sendEvent: async () => {},
  };
  try {
    await (valoracionesDispatcher as unknown as { fn: (c: { step: unknown }) => Promise<unknown> }).fn({ step });
  } finally { delete process.env.COLA_VALORACIONES; }
  assert.deepEqual(pasos, ['encolar-estudios', 'reintentar-purgas-supresion']);
});
