import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sinSociasOpuestas } from './perfilado.ts';

const c = (id: string, socioId?: string | null) => ({ id, socioId });

test('quita las candidatas que señalan a un cliente opuesta al perfilado', () => {
  const r = sinSociasOpuestas([c('a', 's1'), c('b', 's2'), c('c', 's1')], new Set(['s1']));
  assert.deepEqual(r.map(x => x.id), ['b']);
});

test('no toca las candidatas de estudio (sin socioId): la oposición no borra lo agregado', () => {
  const r = sinSociasOpuestas([c('clase-llena'), c('franja', null), c('b', 's1')], new Set(['s1']));
  assert.deepEqual(r.map(x => x.id), ['clase-llena', 'franja']);
});

test('sin ningún cliente opuesta, devuelve lo mismo', () => {
  const items = [c('a', 's1'), c('b')];
  assert.equal(sinSociasOpuestas(items, new Set()), items);
});

test('a quien se opuso le siguen los avisos de servicio y nada más', () => {
  const r = (tipo: string, datosUsados: Record<string, number | string>) => ({ socioId: 's1', tipo, datosUsados });
  const lista = [
    r('COBRAR_PENDIENTE', { total: 40 }), r('COBRAR_PENDIENTE', { caducidad: '10/26' }),
    r('COBRAR_PENDIENTE', { probabilidadFalloPct: 60 }),
    r('PROPONER_RENOVACION_BONO', { diasParaCaducar: 5, sesionesRestantes: 4 }),
    r('PROPONER_RENOVACION_BONO', { sesionesRestantes: 1 }), r('ENVIAR_REACTIVACION', { total: 1 }),
  ];
  assert.deepEqual(sinSociasOpuestas(lista, new Set(['s1'])), [lista[0], lista[1], lista[3]]);
});

test('el motor y «llenar clases» leen también las solicitudes, y lo de quien se opuso no se redacta con IA', async () => {
  const { readFileSync } = await import('node:fs');
  const motor = readFileSync('lib/inngest/decision.ts', 'utf8');
  assert.match(motor, /leerSinMarketing\(requireSupabaseAdmin\(\), studioId\)\.then/);
  assert.match(motor, /\.filter\(r => !r\.socioId \|\| !sinPerfilado\.has\(r\.socioId\)\)/);
  const clases = readFileSync('lib/crecimiento/llenar-clases-servidor.ts', 'utf8');
  assert.match(clases, /leerSinMarketing\(requireSupabaseAdmin\(\), studioId\)\]\)/);
  assert.doesNotMatch(clases, /dbListSociasExcluidasDePerfilado/);
});

test('al enviar, el aviso de servicio de quien se opuso tampoco se reescribe con IA', async () => {
  const { readFileSync } = await import('node:fs');
  const motor = readFileSync('lib/inngest/decision.ts', 'utf8');
  assert.equal((motor.match(/personalizarMensajeSocia\(base/g) ?? []).length, 2);
  assert.equal((motor.match(/&& await admiteIA\(r, r\.socioId\),/g) ?? []).length, 2);
});

test('«clientas en riesgo» tampoco analiza a quien pidió oposición o limitación', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync('lib/crecimiento/clientas-riesgo-servidor.ts', 'utf8');
  assert.match(src, /leerSinMarketing\(admin, studioId\),/);
  assert.match(src, /if \(sin\.has\(f\.id\)\) continue;/);
  assert.doesNotMatch(src, /excluir_de_perfilado/);
});
