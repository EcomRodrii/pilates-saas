// El barrido de pasadas cortadas (cupo de 100) contra PostgREST de verdad: los filtros `cs`/`not.cs`/`is.null` y el
// guardado condicional sobre jsonb excluyen exactamente lo que deben. Datos ficticios, de un estudio propio.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { clienteAdminLocal } from '../../lib/db/rls-test-helpers.ts';
import { claveEnvio } from '../../lib/valoraciones/marcador-envio.ts';
import { reintentarPurgasConstancia } from '../../lib/socios/purga-constancia-supresion.ts';

const admin = clienteAdminLocal();
const estudio = `barrido-${randomUUID()}`;
const sesion = `ses-${randomUUID()}`;

test.after(async () => {
  await admin.from('webhook_events').delete().like('id', claveEnvio(sesion, '%'));
  await admin.from('studios').delete().eq('id', estudio);
});

// Socias cuyo borrado de envíos o cuya anotación deben fallar.
const sinPurga = new Set<string>();
const sinAnotar = new Set<string>();

// Mismo PostgREST, con dos añadidos: el barrido solo ve este estudio (otros tests corren en paralelo sobre la base)
// y los fallos pedidos se simulan sin que la petición llegue a la base.
const barrido = createClient(process.env.SUPABASE_LOCAL_URL!, process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY!, {
  auth: { persistSession: false },
  global: {
    fetch: async (entrada: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
      const metodo = init?.method ?? 'GET';
      const texto = decodeURIComponent(url.search);
      const fallo = () => new Response(JSON.stringify({ message: 'fallo simulado' }), { status: 500, headers: { 'content-type': 'application/json' } });
      if (url.pathname.endsWith('/webhook_events') && metodo === 'DELETE' && [...sinPurga].some(s => texto.includes(s))) return fallo();
      if (url.pathname.endsWith('/supresiones')) {
        if (metodo === 'PATCH' && [...sinAnotar].some(s => texto.includes(s))) return fallo();
        if (metodo === 'GET') url.searchParams.append('studio_id', `eq.${estudio}`);
      }
      return fetch(url, init);
    },
  },
});

const MARCA = { tercero: 'stripe_customer', ref: '' };
// Como la escribe `anonimizar_socio_con_pendientes`.
const MARCA_DE_LA_BASE = { ...MARCA, cuenta: null, motivo: 'Sin terminar de comprobar sus pagos en Stripe', en: '2026-01-01T00:00:00Z' };

type Pendiente = Record<string, unknown>;
const nombre = (grupo: string, i: number) => `${grupo}-${String(i).padStart(3, '0')}-${estudio.slice(8, 16)}`;
const ok = async (que: PromiseLike<{ error: unknown }>) => assert.ifError((await que).error);

async function sembrar(grupo: string, cuantas: number, lista: (i: number) => Pendiente[], extra: Record<string, unknown> = {}, desde = 0) {
  const ids = Array.from({ length: cuantas }, (_, i) => nombre(grupo, i));
  await ok(admin.from('supresiones').insert(ids.map((socio_id, i) => ({
    studio_id: estudio, socio_id, origen: 'panel', terceros_pendientes: lista(i), terceros_revisados_en: null,
    ejecutada_en: new Date(Date.UTC(2026, 0, 1, 0, desde + i)).toISOString(), ...extra,
  }))));
  await ok(admin.from('webhook_events').insert(ids.map(s => ({ id: claveEnvio(sesion, s), tipo: 'valoracion-enviada' }))));
  return ids;
}

async function filas() {
  const { data, error } = await admin.from('supresiones')
    .select('socio_id, terceros_pendientes, terceros_revisados_en, terceros_verificados_en').eq('studio_id', estudio).limit(1000);
  assert.ifError(error);
  return new Map(data!.map(f => [f.socio_id as string, f]));
}

async function conEnvio(ids: string[]) {
  // Por prefijo y no con `in`: 150 claves no caben en una URL.
  const { data, error } = await admin.from('webhook_events').select('id').like('id', claveEnvio(sesion, '%')).limit(1000);
  assert.ifError(error);
  const vivas = new Set(data!.map(f => f.id as string));
  return ids.filter(s => vivas.has(claveEnvio(sesion, s))).length;
}

const senaladas = async (ids: string[]) => {
  const todas = await filas();
  return ids.filter(s => (todas.get(s)!.terceros_pendientes as Pendiente[]).some(p => p.envios_purgados === true));
};

test('150 pasadas cortadas: entran todas, se excluyen solo las que tocan y la que no se puede anotar vuelve', async () => {
  await ok(admin.from('studios').insert({ id: estudio, nombre: 'Estudio ficticio del barrido', plan: 'ESTUDIO' }));
  const cortadas = await sembrar('cortada', 150, i => [i % 2 ? MARCA_DE_LA_BASE : MARCA]);
  // Lo que el filtro debe dejar fuera. Con la fecha más antigua: si se colara, ocuparía cupo.
  const excluidas = [
    ...await sembrar('senalada', 5, i => [{ ...(i % 2 ? MARCA_DE_LA_BASE : MARCA), envios_purgados: true }], {}, -100),
    ...await sembrar('revisada', 5, () => [MARCA_DE_LA_BASE], { terceros_revisados_en: '2026-01-02T00:00:00Z' }, -90),
    ...await sembrar('otra-marca', 5, () => [{ tercero: 'stripe_customer', ref: 'cus_ficticio' }], {}, -80),
  ];
  // Las cinco más antiguas se purgan pero no se pueden anotar.
  cortadas.slice(0, 5).forEach(s => sinAnotar.add(s));

  assert.deepEqual(await reintentarPurgasConstancia(barrido), { cerradas: 0, siguen: 0 });
  assert.deepEqual(await senaladas(cortadas), cortadas.slice(5, 100));
  assert.equal(await conEnvio(cortadas), 50);

  await reintentarPurgasConstancia(barrido);
  assert.deepEqual(await senaladas(cortadas), cortadas.slice(5));
  assert.equal(await conEnvio(cortadas), 0);
  assert.equal(await conEnvio(excluidas), excluidas.length, 'lo excluido no se purga');

  sinAnotar.clear();
  await reintentarPurgasConstancia(barrido);
  assert.deepEqual(await senaladas(cortadas), cortadas);

  // Nada queda revisado ni verificado, y la marca sigue pendiente.
  const todas = await filas();
  for (const s of cortadas) {
    const f = todas.get(s)!;
    assert.equal(f.terceros_revisados_en, null);
    assert.equal(f.terceros_verificados_en, null);
    assert.deepEqual((f.terceros_pendientes as Pendiente[]).map(p => [p.tercero, p.ref]), [['stripe_customer', '']]);
  }
});

test('fallan la purga y la anotación a la vez: sigue elegible; con constancia la lleva el primer barrido', async () => {
  const [s] = await sembrar('doble', 1, () => [MARCA_DE_LA_BASE]);
  const lista = async () => (await filas()).get(s)!.terceros_pendientes as Pendiente[];
  sinPurga.add(s); sinAnotar.add(s);
  assert.deepEqual(await reintentarPurgasConstancia(barrido), { cerradas: 0, siguen: 1 });
  assert.equal((await lista()).length, 1);

  sinAnotar.clear();
  await reintentarPurgasConstancia(barrido);
  assert.deepEqual((await lista()).map(p => p.tercero), ['stripe_customer', 'constancia_envios']);

  // Con la constancia anotada, solo la trata el primer barrido: no se cuenta dos veces.
  assert.deepEqual(await reintentarPurgasConstancia(barrido), { cerradas: 0, siguen: 1 });
  assert.equal(await conEnvio([s]), 1);

  sinPurga.clear();
  assert.deepEqual(await reintentarPurgasConstancia(barrido), { cerradas: 1, siguen: 0 });
  assert.equal(await conEnvio([s]), 0);
  assert.deepEqual(await senaladas([s]), [s]);
  assert.equal((await filas()).get(s)!.terceros_verificados_en, null);
});
