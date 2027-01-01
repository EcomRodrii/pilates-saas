// El barrido de pasadas cortadas tiene un cupo de 100: las ya purgadas no deben ocuparlo otra vez y dejar otras sin
// turno. Base simulada con los filtros que usa; nada se da por revisado ni verificado.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'dummy-service-role-key-for-ci';

type Pendiente = Record<string, unknown>;
type Fila = { studio_id: string; socio_id: string; ejecutada_en: string; terceros_revisados_en: string | null; terceros_pendientes: Pendiente[] };
let filas: Fila[] = [];
const purgadas: string[] = [];
let fallaPurgaDe = '';

// Contención de jsonb para listas de objetos.
const contiene = (lista: Pendiente[], filtro: Pendiente[]) =>
  filtro.every(f => lista.some(p => Object.entries(f).every(([k, v]) => p[k] === v)));

function casa(f: Fila, q: URLSearchParams): boolean {
  if (q.get('studio_id') && q.get('studio_id') !== `eq.${f.studio_id}`) return false;
  if (q.get('socio_id') && q.get('socio_id') !== `eq.${f.socio_id}`) return false;
  if (q.get('terceros_revisados_en') === 'is.null' && f.terceros_revisados_en) return false;
  return q.getAll('terceros_pendientes').every(v => {
    if (v.startsWith('cs.')) return contiene(f.terceros_pendientes, JSON.parse(v.slice(3)));
    if (v.startsWith('not.cs.')) return !contiene(f.terceros_pendientes, JSON.parse(v.slice(7)));
    return v === `eq.${JSON.stringify(f.terceros_pendientes)}`;
  });
}

const responder = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });

globalThis.fetch = (async (entrada: unknown, init: RequestInit = {}) => {
  const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
  const metodo = init.method ?? 'GET';
  if (url.pathname.endsWith('/webhook_events')) {
    const socio = filas.find(f => url.search.includes(`${f.socio_id}%`) || decodeURIComponent(url.search).includes(f.socio_id))?.socio_id ?? '';
    if (socio === fallaPurgaDe) return responder({ message: 'fallo simulado' }, 500);
    if (metodo === 'DELETE') purgadas.push(socio);
    return responder([]);
  }
  const elegidas = filas.filter(f => casa(f, url.searchParams));
  if (metodo === 'PATCH') {
    for (const f of elegidas) Object.assign(f, JSON.parse(String(init.body)));
    return responder(elegidas.map(f => ({ socio_id: f.socio_id })));
  }
  const limitadas = elegidas.slice(0, Number(url.searchParams.get('limit') ?? elegidas.length));
  return responder(new Headers(init.headers).get('accept')?.includes('pgrst.object') ? limitadas[0] ?? null : limitadas);
}) as typeof fetch;

const { reintentarPurgasConstancia } = await import('./purga-constancia-supresion.ts');
const { getSupabaseAdmin } = await import('../db/supabase-admin.ts');

const cortada = (i: number): Fila => ({
  studio_id: 'estudio', socio_id: `socia-${String(i).padStart(3, '0')}-fin`, ejecutada_en: '2026-01-01T00:00:00Z',
  terceros_revisados_en: null, terceros_pendientes: [{ tercero: 'stripe_customer', ref: '' }],
});

test('con más de 100 cortadas, la segunda pasada atiende las que quedaron fuera y ninguna se certifica', async () => {
  filas = Array.from({ length: 150 }, (_, i) => cortada(i)); purgadas.length = 0; fallaPurgaDe = '';
  const admin = getSupabaseAdmin()!;
  await reintentarPurgasConstancia(admin);
  await reintentarPurgasConstancia(admin);
  assert.equal(new Set(purgadas).size, 150);
  assert.equal(purgadas.length, 150);
  await reintentarPurgasConstancia(admin);
  assert.equal(purgadas.length, 150);
  for (const f of filas) {
    assert.equal(f.terceros_revisados_en, null);
    assert.equal('terceros_verificados_en' in f, false);
    assert.deepEqual(f.terceros_pendientes, [{ tercero: 'stripe_customer', ref: '', envios_purgados: true }]);
  }
});

test('la que falla queda con su constancia, sin señalar, y la reintenta el primer barrido', async () => {
  filas = [cortada(1)]; purgadas.length = 0; fallaPurgaDe = filas[0].socio_id;
  const admin = getSupabaseAdmin()!;
  assert.deepEqual(await reintentarPurgasConstancia(admin), { cerradas: 0, siguen: 1 });
  assert.deepEqual(filas[0].terceros_pendientes.map(p => [p.tercero, p.envios_purgados]), [['stripe_customer', undefined], ['constancia_envios', undefined]]);
  fallaPurgaDe = '';
  assert.deepEqual(await reintentarPurgasConstancia(admin), { cerradas: 1, siguen: 0 });
  assert.equal(filas[0].terceros_revisados_en, null);
});
