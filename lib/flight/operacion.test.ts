import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { crearFlight, type RegistroFlight } from './operacion.ts';
import { destinoSentryFlight } from './sentry.ts';

const clave = 'synthetic-flight-key-never-use-in-production';
function elegido(studio = 'studio-a', from = 0) {
  for (let n = from; n < from + 100_000; n++) {
    const id = `synthetic-${n}`;
    const digest = createHmac('sha256', clave).update(JSON.stringify([studio, 'manager.read', id])).digest('hex');
    if (parseInt(digest.slice(0, 8), 16) / 2 ** 32 < 0.01) return id;
  }
  throw new Error('fixture');
}
function fixture() {
  const eventos: RegistroFlight[] = [];
  let ms = 0;
  const vuelo = crearFlight({ clave, muestreo: 0.01, reloj: () => ms,
    destino: { abrir: () => r => { eventos.push(r); } } });
  const iniciar = () => vuelo.iniciar({ estudioId: 'studio-a', operacionId: elegido(), operacion: 'manager.read' });
  return { eventos, vuelo, iniciar, tiempo: (v: number) => { ms = v; } };
}

test('éxito: hitos acotados, duración y resultado terminal único', async () => {
  const f = fixture(); const op = f.iniciar();
  op.hito('accepted'); f.tiempo(25); op.hito('loaded'); op.hito('loaded');
  assert.equal(await op.ejecutar(async () => 42), 42);
  const registro = op.cerrar('success');
  assert.equal(registro.duracionMs, 25); assert.equal(registro.intentos, 1);
  assert.equal(registro.hitos.length, 2); assert.equal(registro.codigo, 'NONE');
  assert.equal(op.cerrar('failure', 'DEPENDENCY'), registro);
  assert.equal(f.eventos.length, 1); assert.equal(op.estado().entrega, 'recorded');
});
test('fallo explícito y excepción: código estable, nunca serializa ni oculta el error', async () => {
  const f = fixture(); const op = f.iniciar();
  const error = new Error('private payload health token');
  await assert.rejects(op.ejecutar(async () => { throw error; }), e => e === error);
  assert.equal(f.eventos[0].resultado, 'exception');
  assert.equal(f.eventos[0].codigo, 'UNEXPECTED');
  assert.ok(!JSON.stringify(f.eventos).includes(error.message));
  const second = f.vuelo.iniciar({ estudioId: 'studio-a', operacionId: elegido('studio-a', 2000), operacion: 'manager.read' });
  assert.equal(second.cerrar('failure', 'REJECTED').codigo, 'REJECTED');
});
test('reintento en la misma identidad no crea segundo evento ni evita ejecutar el negocio', async () => {
  const f = fixture(); const op = f.iniciar(); let calls = 0;
  await op.ejecutar(async () => { calls++; }); op.cerrar('success');
  const otra = f.iniciar(); assert.equal(otra, op);
  await otra.ejecutar(async () => { calls++; }); otra.cerrar('success');
  assert.equal(calls, 2); assert.equal(f.eventos.length, 1);
});
test('mismo ID externo en dos estudios queda aislado; nunca emite los IDs originales', () => {
  const f = fixture(); const a = f.iniciar();
  const b = f.vuelo.iniciar({ estudioId: 'studio-b', operacionId: elegido(), operacion: 'manager.read' });
  const ra = a.cerrar('success'); const rb = b.cerrar('success');
  assert.notEqual(ra.id, rb.id); assert.notEqual(ra.estudio, rb.estudio);
  assert.doesNotMatch(JSON.stringify([ra, rb]), /studio-a|studio-b|synthetic-/);
});
test('apagado por defecto y errores del destino no cambian éxito ni excepción de negocio', async () => {
  let calls = 0;
  const off = crearFlight({ clave, destino: { abrir() { calls++; throw new Error(); } } });
  const op = off.iniciar({ estudioId: 'studio-a', operacionId: elegido(), operacion: 'manager.read' });
  assert.equal(await op.ejecutar(async () => 7), 7); op.cerrar('success'); assert.equal(calls, 0);
  const broken = crearFlight({ clave, muestreo: 0.01, destino: { abrir: () => () => { throw new Error('transport'); } } });
  const bad = broken.iniciar({ estudioId: 'studio-a', operacionId: elegido(), operacion: 'manager.read' });
  const original = new Error('business');
  await assert.rejects(bad.ejecutar(async () => { throw original; }), e => e === original);
  assert.equal(bad.estado().entrega, 'failed');
});
test('rechaza cardinalidad abierta y muestreo mayor al presupuesto', () => {
  assert.throws(() => crearFlight({ clave, muestreo: 1 }), /FLIGHT_SAMPLE/);
  assert.throws(() => crearFlight({ clave: 'short' }), /FLIGHT_KEY/);
  const f = fixture();
  assert.throws(() => f.iniciar().hito('payload' as never), /FLIGHT_MILESTONE/);
  assert.throws(() => f.vuelo.iniciar({ estudioId: 'a', operacion: 'email@example.invalid' as never }), /FLIGHT_INPUT/);
});
test('adaptador crea solo un span hijo del contexto y lo termina aun si falla setAttributes', () => {
  let starts = 0; let ends = 0;
  const dest = destinoSentryFlight({ startInactiveSpan(options) {
    assert.equal(options.onlyIfParent, true); starts++;
    return { setAttributes() { throw new Error('sdk'); }, setStatus() {}, end() { ends++; } };
  } });
  const f = fixture(); const record = f.iniciar().cerrar('success');
  const enviar = dest.abrir(); assert.throws(() => enviar(record)); enviar(record);
  assert.equal(starts, 1); assert.equal(ends, 1);
});

test('presupuesto de diez spans por minuto y retención limitada; el negocio sigue operativo', async () => {
  const eventos: RegistroFlight[] = []; let ms = 0;
  const f = crearFlight({ clave, muestreo: 0.01, reloj: () => ms, destino: { abrir: () => r => { eventos.push(r); } } });
  const ids = new Set<string>(); let cursor = 0;
  while (ids.size < 12) { const id = elegido('studio-a', cursor); ids.add(id); cursor = Number(id.split('-')[1]) + 1; }
  for (const id of ids) await f.iniciar({ estudioId: 'studio-a', operacionId: id, operacion: 'manager.read' }).ejecutar(async () => 1);
  assert.equal(eventos.length, 10);
  ms = 61_000;
  await f.iniciar({ estudioId: 'studio-a', operacionId: elegido('studio-a', cursor), operacion: 'manager.read' }).ejecutar(async () => 2);
  assert.equal(eventos.length, 11);
});

test('rechazo que resuelve con resultado no se convierte en éxito por el wrapper', async () => {
  const f = fixture(); const op = f.iniciar();
  const value = await op.ejecutar(async () => { op.cerrar('failure', 'DEPENDENCY'); return { ok: false }; });
  assert.equal(value.ok, false); assert.equal(f.eventos[0].resultado, 'failure');
  assert.equal(f.eventos.length, 1);
});
test('spans de dos estudios conservan su propio registro aunque terminen en orden inverso', () => {
  const spans: { data?: Record<string, string | number>; ended: number }[] = [];
  const sink = destinoSentryFlight({ startInactiveSpan() {
    const item = { data: undefined as Record<string, string | number> | undefined, ended: 0 }; spans.push(item);
    return { setAttributes(data) { item.data = data; }, setStatus() {}, end() { item.ended++; } };
  } });
  const f = fixture(); const a = f.iniciar().cerrar('success');
  const b = f.vuelo.iniciar({ estudioId: 'studio-b', operacionId: elegido(), operacion: 'manager.read' }).cerrar('success');
  const finishA = sink.abrir(); const finishB = sink.abrir(); finishB(b); finishA(a);
  assert.equal(spans[0].data?.['flight.studio'], a.estudio);
  assert.equal(spans[1].data?.['flight.studio'], b.estudio);
  assert.notEqual(spans[0].data?.['flight.id'], spans[1].data?.['flight.id']);
  assert.deepEqual(spans.map(s => s.ended), [1, 1]);
});

test('la capacidad no crece sin límite y al expirar vuelve a admitir observaciones', () => {
  let ms = 0; let aperturas = 0;
  const f = crearFlight({ clave, muestreo: 0.01, reloj: () => ms, destino: { abrir() { aperturas++; return () => {}; } } });
  for (let n = 0; n < 1024; n++) f.iniciar({ estudioId: 'studio-a', operacionId: `fill-${n}`, operacion: 'manager.read' }).cerrar('success');
  const antes = aperturas; ms = 61_000;
  f.iniciar({ estudioId: 'studio-a', operacionId: elegido(), operacion: 'manager.read' }).cerrar('success');
  assert.equal(aperturas, antes);
  ms = 301_000;
  f.iniciar({ estudioId: 'studio-a', operacionId: elegido(), operacion: 'manager.read' }).cerrar('success');
  assert.equal(aperturas, antes + 1);
});

test('la ventana móvil impide veinte aperturas en el cambio de minuto', () => {
  let ms = 59_999; let aperturas = 0;
  const f = crearFlight({ clave, muestreo: 0.01, reloj: () => ms, destino: { abrir() { aperturas++; return () => {}; } } });
  let cursor = 0;
  const nueva = () => { const id = elegido('studio-a', cursor); cursor = Number(id.split('-')[1]) + 1; return id; };
  for (let n = 0; n < 10; n++) f.iniciar({ estudioId: 'studio-a', operacionId: nueva(), operacion: 'manager.read' }).cerrar('success');
  ms = 60_001;
  for (let n = 0; n < 10; n++) f.iniciar({ estudioId: 'studio-a', operacionId: nueva(), operacion: 'manager.read' }).cerrar('success');
  assert.equal(aperturas, 10);
  ms = 120_000;
  f.iniciar({ estudioId: 'studio-a', operacionId: nueva(), operacion: 'manager.read' }).cerrar('success');
  assert.equal(aperturas, 11);
});
test('IDs no textuales se rechazan antes del destino; no serializa objetos ni getters', () => {
  let serializaciones = 0; let aperturas = 0;
  const f = crearFlight({ clave, muestreo: 0.01, destino: { abrir() { aperturas++; return () => {}; } } });
  const objeto = { toJSON() { serializaciones++; return 'secret'; } };
  assert.throws(() => f.iniciar({ estudioId: objeto as never, operacionId: elegido(), operacion: 'manager.read' }), /FLIGHT_INPUT/);
  assert.throws(() => f.iniciar({ estudioId: 'studio-a', operacionId: objeto as never, operacion: 'manager.read' }), /FLIGHT_INPUT/);
  assert.equal(serializaciones, 0); assert.equal(aperturas, 0);
});
test('mutar la configuración externa no cambia los IDs o la clave del registro abierto', () => {
  const config = { clave }; const f = crearFlight(config);
  const op = f.iniciar({ estudioId: 'studio-a', operacionId: 'same', operacion: 'manager.read' });
  config.clave = 'different-key-that-must-not-change-a-flight';
  assert.equal(f.iniciar({ estudioId: 'studio-a', operacionId: 'same', operacion: 'manager.read' }), op);
});

test('una repetición que falla propaga su error aunque el primer terminal fuera éxito', async () => {
  const f = fixture(); const op = f.iniciar();
  await op.ejecutar(async () => 1);
  const original = new Error('second-attempt-failed');
  await assert.rejects(f.iniciar().ejecutar(async () => { throw original; }), error => error === original);
  assert.equal(f.eventos.length, 1);
  assert.equal(op.estado().registro?.resultado, 'success'); // Primer terminal, NO resultado agregado de reintentos.
});
test('identidades potencialmente sensibles y propiedades extra nunca salen en el registro', async () => {
  const f = crearFlight({ clave });
  const input = { estudioId: 'private-studio', operacionId: 'person@example.invalid', operacion: 'manager.read' as const,
    token: 'secret-token', payload: { health: 'private-health' } };
  const op = f.iniciar(input); const body = { original: 'not telemetry' };
  assert.equal(await op.ejecutar(async () => body), body);
  const serialized = JSON.stringify(op.estado().registro);
  assert.doesNotMatch(serialized, /private-studio|person@|secret-token|private-health|not telemetry/);
});
