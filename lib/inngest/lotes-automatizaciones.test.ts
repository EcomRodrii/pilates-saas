import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TAM_LOTE, MAX_LOTES, claveCandidatoClasico, claveCandidatoMkt, seleccionarLote,
  resultadoLoteVacio, anotarClasico, anotarMkt, acumularLote, hashCorto,
} from './lotes-automatizaciones.ts';

const clasico = (over: Record<string, unknown> = {}) => ({
  rule: { id: 'r1' }, socio: { id: 's1' }, reciboId: undefined as string | undefined,
  accion: 'ENVIAR_EMAIL', notaInterna: undefined as string | undefined, titulo: 'Te echamos de menos', ...over,
});

test('claves: solo ids y enums, sin nombre ni texto', () => {
  assert.equal(claveCandidatoClasico(clasico()), 'c:r1:s1:-:ENVIAR_EMAIL');
  assert.equal(claveCandidatoClasico(clasico({ reciboId: 'rec9', accion: 'COBRAR_RECIBO' })), 'c:r1:s1:rec9:COBRAR_RECIBO');
  assert.equal(claveCandidatoMkt({ automatizacion: { id: 'a1' }, socio: { id: 's2' } }), 'm:a1:s2');
  // el titulo/nota no aparecen en la clave de un candidato con socia
  assert.ok(!claveCandidatoClasico(clasico({ titulo: 'Marta Pérez', notaInterna: 'marta@x.com' })).includes('Marta'));
});

test('claves: sin socia ni recibo se desambigua por franja (hash) y es estable', () => {
  const a = clasico({ rule: { id: 'rl' }, socio: undefined, accion: 'NOTIFICAR_ADMIN', notaInterna: '[lunes-10:00-Reformer] llena' });
  const b = clasico({ rule: { id: 'rl' }, socio: undefined, accion: 'NOTIFICAR_ADMIN', notaInterna: '[martes-18:00-Mat] llena' });
  assert.notEqual(claveCandidatoClasico(a), claveCandidatoClasico(b));
  assert.equal(claveCandidatoClasico(a), claveCandidatoClasico({ ...a }));
  assert.match(claveCandidatoClasico(a), /^c:rl:-:-:NOTIFICAR_ADMIN:[0-9a-z]+$/);
  assert.equal(hashCorto('abc'), hashCorto('abc'));
});

const items = (n: number) => Array.from({ length: n }, (_, i) => ({ clave: `k${i}` }));

test('seleccionarLote: toma los primeros N en orden y avisa de que quedan más', () => {
  const r = seleccionarLote(items(60), [], 25);
  assert.equal(r.lote.length, 25);
  assert.deepEqual(r.lote.map(x => x.clave), items(25).map(x => x.clave));
  assert.equal(r.quedan, true);
});

test('seleccionarLote: por defecto usa TAM_LOTE y justo N no deja restos', () => {
  assert.equal(seleccionarLote(items(TAM_LOTE + 5), []).lote.length, TAM_LOTE);
  const exacto = seleccionarLote(items(TAM_LOTE), []);
  assert.equal(exacto.lote.length, TAM_LOTE);
  assert.equal(exacto.quedan, false);
  assert.deepEqual(seleccionarLote([], []), { lote: [], quedan: false });
});

test('seleccionarLote: excluye las claves ya tratadas y termina al agotarlas (nunca bucle)', () => {
  const todos = items(60);
  const tratadas: string[] = [];
  let lotes = 0;
  for (;;) {
    const { lote, quedan } = seleccionarLote(todos, tratadas, 25);
    for (const x of lote) assert.ok(!tratadas.includes(x.clave), 'un lote repite una clave ya tratada');
    tratadas.push(...lote.map(x => x.clave));
    lotes++;
    if (!quedan) break;
    assert.ok(lotes < 10, 'no termina');
  }
  assert.equal(lotes, 3);
  assert.equal(tratadas.length, 60);
  assert.equal(new Set(tratadas).size, 60);
});

test('seleccionarLote: los candidatos que reaparecen (FALLIDO no deduplica) se saltan por clave', () => {
  // el motor vuelve a emitir k0 (FALLIDO) en el 2º lote: la clave lo excluye
  const r = seleccionarLote(items(3), ['k0'], 25);
  assert.deepEqual(r.lote.map(x => x.clave), ['k1', 'k2']);
  assert.equal(r.quedan, false);
});

test('seleccionarLote: una clave repetida se procesa una sola vez (mismo id de log)', () => {
  const r = seleccionarLote([{ clave: 'a' }, { clave: 'a' }, { clave: 'b' }], [], 25);
  assert.deepEqual(r.lote.map(x => x.clave), ['a', 'b']);
});

test('seleccionarLote: acepta un Set y un tam no válido da lote vacío', () => {
  assert.equal(seleccionarLote(items(3), new Set(['k1']), 25).lote.length, 2);
  assert.equal(seleccionarLote(items(3), [], 0).lote.length, 0);
  assert.equal(seleccionarLote(items(3), [], -4).quedan, true);
});

test('el tope de lotes cubre un volumen razonable por estudio', () => {
  assert.ok(TAM_LOTE * MAX_LOTES >= 1000);
});

test('AU-12: solo lo EJECUTADO suma al contador de la regla; los cobros solo se proponen', () => {
  const acc = resultadoLoteVacio();
  anotarClasico(acc, { ruleId: 'r1', accion: 'ENVIAR_EMAIL' }, 'EJECUTADO');
  anotarClasico(acc, { ruleId: 'r1', accion: 'ENVIAR_EMAIL' }, 'EJECUTADO');
  anotarClasico(acc, { ruleId: 'r1', accion: 'ENVIAR_EMAIL' }, 'FALLIDO');
  anotarClasico(acc, { ruleId: 'r2', accion: 'COBRAR_RECIBO' }, 'PENDIENTE_ADMIN');
  anotarClasico(acc, { ruleId: 'r3', accion: 'OFRECER_DESCUENTO' }, 'PENDIENTE_ADMIN');
  assert.equal(acc.ejecutados, 2);
  assert.equal(acc.fallidos, 1);
  assert.equal(acc.cobrosPropuestos, 1);
  assert.deepEqual(acc.firedPorRegla, { r1: 2 });
});

test('AU-12 en marketing: enviados, fallidos y contador por automatización', () => {
  const acc = resultadoLoteVacio();
  anotarMkt(acc, 'a1', 'EJECUTADO');
  anotarMkt(acc, 'a1', 'EJECUTADO');
  anotarMkt(acc, 'a2', 'FALLIDO');
  anotarMkt(acc, 'a3', 'PENDIENTE_ADMIN');
  assert.equal(acc.mktEnviados, 2);
  assert.equal(acc.mktFallidos, 1);
  assert.deepEqual(acc.firedPorAuto, { a1: 2 });
});

test('acumularLote suma contadores y claves de todos los lotes y conserva el último quedan', () => {
  const total = resultadoLoteVacio();
  const l1 = { ...resultadoLoteVacio(), claves: ['k0'], ejecutados: 1, firedPorRegla: { r1: 1 }, firedPorAuto: { a1: 2 }, mktEnviados: 2, quedan: true };
  const l2 = { ...resultadoLoteVacio(), claves: ['k1', 'k2'], ejecutados: 2, fallidos: 1, cobrosPropuestos: 1, mktFallidos: 1, firedPorRegla: { r1: 2, r2: 1 }, quedan: false };
  acumularLote(total, l1);
  acumularLote(total, l2);
  assert.deepEqual(total.claves, ['k0', 'k1', 'k2']);
  assert.equal(total.ejecutados, 3);
  assert.equal(total.fallidos, 1);
  assert.equal(total.cobrosPropuestos, 1);
  assert.equal(total.mktEnviados, 2);
  assert.equal(total.mktFallidos, 1);
  assert.deepEqual(total.firedPorRegla, { r1: 3, r2: 1 });
  assert.deepEqual(total.firedPorAuto, { a1: 2 });
  assert.equal(total.quedan, false);
});
