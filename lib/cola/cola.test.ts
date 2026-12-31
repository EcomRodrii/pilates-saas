// Simulación del transporte: el almacén en memoria copia las reglas de
// docs/sql-propuesto/cola-tareas.sql. NO prueba el SQL.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { drenar, modoColaValoraciones, PLAZO_S, type Almacen, type Manejador, type Trabajo } from './cola.ts';

type Fila = { id: string; tipo: string; clave: string; carga: Record<string, unknown>; pasos: Trabajo['pasos']; estado: string; intentos: number; disponible: number; hasta: number; ficha: string; codigo: string | null };

function memoria() {
  const filas: Fila[] = [];
  let t = 0, n = 0;
  const viva = (f: Fila) => f.estado === 'pendiente' || f.estado === 'en_curso';
  const mia = (id: string, ficha: string) => filas.find(f => f.id === id && f.ficha === ficha && f.estado === 'en_curso');
  const almacen: Almacen = {
    async encolar(tipo, clave, carga) {
      if (filas.some(f => f.tipo === tipo && f.clave === clave && viva(f))) return false;
      filas.push({ id: `t${++n}`, tipo, clave, carga, pasos: {}, estado: 'pendiente', intentos: 0, disponible: t, hasta: 0, ficha: '', codigo: null });
      return true;
    },
    async reclamar(tipo, concurrencia, plazoS) {
      if (filas.filter(f => f.tipo === tipo && f.estado === 'en_curso' && f.hasta > t).length >= concurrencia) return null;
      const f = filas.find(x => x.tipo === tipo && ((x.estado === 'pendiente' && x.disponible <= t) || (x.estado === 'en_curso' && x.hasta <= t)));
      if (!f) return null;
      Object.assign(f, { estado: 'en_curso', ficha: `f${++n}`, intentos: f.intentos + 1, hasta: t + plazoS * 1000 });
      return structuredClone({ id: f.id, tipo, carga: f.carga, pasos: f.pasos, intentos: f.intentos, ficha: f.ficha });
    },
    async guardarPaso(id, ficha, paso, valor, plazoS) {
      const f = mia(id, ficha);
      if (f) Object.assign(f, { pasos: { ...f.pasos, [paso]: valor }, intentos: 1, hasta: t + plazoS * 1000 });
      return !!f;
    },
    async completar(id, ficha) {
      const f = mia(id, ficha);
      if (f) Object.assign(f, { estado: 'hecha', carga: {}, pasos: {} });
      return !!f;
    },
    async soltar(id, ficha, c) {
      const f = mia(id, ficha);
      if (f) Object.assign(f, { estado: c.muerto ? 'muerta' : 'pendiente', intentos: f.intentos - (c.gastaIntento ? 0 : 1), disponible: t + c.esperaS * 1000, codigo: c.codigo, ficha: '' });
      return !!f;
    },
    async proximoEnS() {
      const v = filas.filter(viva).map(f => (f.estado === 'en_curso' ? f.hasta : f.disponible));
      return v.length ? Math.max(0, (Math.min(...v) - t) / 1000) : null;
    },
  };
  // `cola_olvidar_socias`: limpia y retira la ficha a quien estuviera ejecutando.
  const sin = (v: unknown, id: string): unknown => Array.isArray(v)
    ? v.filter(x => x !== id && (x as { socio_id?: string })?.socio_id !== id).map(x => sin(x, id))
    : v && typeof v === 'object'
      ? Object.fromEntries(Object.entries(v).filter(([k]) => !k.endsWith(`-${id}`)).map(([k, x]) => [k, sin(x, id)]))
      : v;
  const olvidar = (id: string) => {
    for (const f of filas.filter(x => x.estado !== 'hecha')) {
      f.pasos = sin(f.pasos, id) as Trabajo['pasos'];
      if (f.estado === 'en_curso') Object.assign(f, { estado: 'pendiente', disponible: Math.max(f.hasta, t), intentos: f.intentos - 1 });
      f.ficha = '';
    }
  };
  return { almacen, filas, olvidar, ahora: () => t, avanzar: (s: number) => { t += s * 1000; } };
}

const flujo = (hechos: string[], fallar: () => boolean = () => false): Manejador => ({
  concurrencia: 3, intentos: 4,
  async ejecutar(carga, paso) {
    await paso.run('uno', async () => { hechos.push('uno'); return { estudio: carga.studioId }; });
    await paso.run('dos', async () => {
      if (fallar()) throw new Error('fallo con ana@example.com');
      hechos.push('dos');
    });
  },
});

test('duplicados: una sola viva por clave; un tick repetido no rehace nada', async () => {
  const m = memoria(), hechos: string[] = [];
  assert.equal(await m.almacen.encolar('v', 'e1', { studioId: 'e1' }), true);
  assert.equal(await m.almacen.encolar('v', 'e1', { studioId: 'e1' }), false);
  const h = { v: flujo(hechos) };
  assert.equal((await drenar(m.almacen, h, { ahora: m.ahora })).completados, 1);
  assert.equal((await drenar(m.almacen, h, { ahora: m.ahora })).reclamados, 0);
  assert.deepEqual(hechos, ['uno', 'dos']);
  assert.deepEqual([m.filas[0].carga, m.filas[0].pasos], [{}, {}]);
});

test('reintentos: repite solo el paso caído, espera, y solo salen números', async () => {
  const m = memoria(), hechos: string[] = [];
  let fallos = 2;
  await m.almacen.encolar('v', 'e1', { studioId: 'e1' });
  const h = { v: flujo(hechos, () => fallos-- > 0) };
  const r1 = await drenar(m.almacen, h, { ahora: m.ahora });
  assert.deepEqual([r1.reintentos, r1.siguienteEnS], [1, 30]);
  for (const v of Object.values(r1)) assert.ok(v === null || typeof v === 'number');
  assert.equal((await drenar(m.almacen, h, { ahora: m.ahora })).reclamados, 0, 'antes de la espera no');
  m.avanzar(30); await drenar(m.almacen, h, { ahora: m.ahora });
  m.avanzar(120);
  assert.equal((await drenar(m.almacen, h, { ahora: m.ahora })).completados, 1);
  assert.deepEqual(hechos, ['uno', 'dos']);
});

test('reintentos agotados: queda muerta con un código, sin el texto del error', async () => {
  const m = memoria(), codigos: string[] = [];
  await m.almacen.encolar('v', 'e1', { studioId: 'e1' });
  const h = { v: flujo([], () => true) };
  let ultimo;
  for (let i = 0; i < 4; i++) {
    ultimo = await drenar(m.almacen, h, { ahora: m.ahora, alFallar: (_e, _t, c) => codigos.push(c) });
    m.avanzar(600);
  }
  assert.deepEqual([ultimo!.muertos, ultimo!.siguienteEnS, m.filas[0].estado, m.filas[0].codigo], [1, null, 'muerta', 'paso_fallido']);
  assert.equal(codigos.length, 4);
  assert.doesNotMatch(JSON.stringify(ultimo), /ana@/);
});

test('concurrencia: dos drenados a la vez no ejecutan la misma; nunca más de 3 en curso', async () => {
  const m = memoria(), vistos: string[] = [];
  let enCurso = 0, maximo = 0;
  for (let i = 0; i < 8; i++) await m.almacen.encolar('v', `e${i}`, { studioId: `e${i}` });
  const h: Record<string, Manejador> = { v: { concurrencia: 3, intentos: 4, async ejecutar(c, paso) {
    await paso.run('uno', async () => {
      maximo = Math.max(maximo, ++enCurso);
      await new Promise(r => setImmediate(r));
      enCurso--; vistos.push(c.studioId as string);
    });
  } } };
  await Promise.all(Array.from({ length: 6 }, () => drenar(m.almacen, h, { ahora: m.ahora })));
  await drenar(m.almacen, h, { ahora: m.ahora });
  assert.equal(vistos.length, 8);
  assert.equal(new Set(vistos).size, 8);
  assert.ok(maximo <= 3, `en curso a la vez: ${maximo}`);
});

test('caída: vence el plazo, otra retoma, y la vieja ya no puede escribir', async () => {
  const m = memoria(), hechos: string[] = [];
  await m.almacen.encolar('v', 'e1', { studioId: 'e1' });
  // Proceso que muere tras guardar el primer paso: nunca suelta la tarea.
  const caida = (await m.almacen.reclamar('v', 3, PLAZO_S))!;
  await m.almacen.guardarPaso(caida.id, caida.ficha, 'uno', { v: { estudio: 'e1' } }, PLAZO_S);
  const h = { v: flujo(hechos) };
  assert.equal((await drenar(m.almacen, h, { ahora: m.ahora })).reclamados, 0, 'dentro del plazo sigue siendo suya');
  m.avanzar(PLAZO_S);
  assert.equal((await drenar(m.almacen, h, { ahora: m.ahora })).completados, 1);
  assert.deepEqual(hechos, ['dos']);
  assert.equal(await m.almacen.guardarPaso(caida.id, caida.ficha, 'dos', {}, PLAZO_S), false);
  assert.equal(await m.almacen.completar(caida.id, caida.ficha), false);
});

test('caída repetida sin avanzar: acaba muerta, no gira para siempre', async () => {
  const m = memoria(), hechos: string[] = [];
  await m.almacen.encolar('v', 'e1', { studioId: 'e1' });
  for (let i = 0; i < 4; i++) { await m.almacen.reclamar('v', 3, PLAZO_S); m.avanzar(PLAZO_S); }
  const r = await drenar(m.almacen, { v: flujo(hechos) }, { ahora: m.ahora });
  assert.deepEqual([r.muertos, m.filas[0].codigo, hechos.length], [1, 'sin_intentos', 0]);
});

test('límite de tiempo: se aplaza entre pasos sin gastar intento y sigue donde iba', async () => {
  const m = memoria(), hechos: string[] = [];
  await m.almacen.encolar('v', 'e1', { studioId: 'e1' });
  const h: Record<string, Manejador> = { v: { concurrencia: 3, intentos: 1, async ejecutar(_c, paso) {
    for (const id of ['a', 'b', 'c']) await paso.run(id, async () => { hechos.push(id); m.avanzar(150); });
  } } };
  const r = await drenar(m.almacen, h, { ahora: m.ahora });
  assert.deepEqual([r.aplazados, r.siguienteEnS, m.filas[0].intentos], [1, 0, 0]);
  assert.equal((await drenar(m.almacen, h, { ahora: m.ahora })).completados, 1);
  assert.deepEqual(hechos, ['a', 'b', 'c']);
});

test('apagada salvo valor exacto; el tick no lleva datos ni lanza el error real', () => {
  assert.equal(modoColaValoraciones({}), 'off');
  assert.equal(modoColaValoraciones({ COLA_VALORACIONES: '1' }), 'off');
  assert.equal(modoColaValoraciones({ COLA_VALORACIONES: 'on' }), 'on');
  const s = readFileSync(new URL('../inngest/cola-tick.ts', import.meta.url), 'utf8');
  assert.match(s, /name: EVENTO_TICK, data: \{\}/);
  assert.match(s, /throw new Error\('cola_no_disponible'\)/);
  assert.equal(s.match(/step\.run\(/g)?.length, 1);
});

test('algo por conciliar: la tarea no se da por hecha, conserva sus pasos y solo sale un número', async () => {
  const m = memoria();
  await m.almacen.encolar('v', 'e1', { studioId: 'e1' });
  const r = await drenar(m.almacen, { v: { concurrencia: 3, intentos: 4, async ejecutar(_c, paso) {
    await paso.run('uno', async () => 2);
    return { porConciliar: 1 };
  } } }, { ahora: m.ahora });
  assert.deepEqual([r.porConciliar, r.completados, r.siguienteEnS], [1, 0, null]);
  assert.deepEqual([m.filas[0].estado, m.filas[0].codigo, m.filas[0].pasos], ['muerta', 'por_conciliar', { uno: { v: 2 } }]);
  for (const v of Object.values(r)) assert.ok(v === null || typeof v === 'number');
});

// Como el flujo real: la lista sale de fichas vigentes, cada envío revalida la ficha
// y una constancia aparte (webhook_events) impide repetir.
function flujoConEnvios(socias: string[], suprimidas: Set<string>, enviados: string[], alEnviar: (id: string) => void): Manejador {
  return {
    concurrencia: 3, intentos: 4,
    async ejecutar(_carga, paso) {
      const lista = await paso.run('pedir-c', async () => socias.filter(s => !suprimidas.has(s)).map(socio_id => ({ socio_id })));
      for (const { socio_id } of lista) {
        await paso.run(`valorar-c-${socio_id}`, async () => {
          if (suprimidas.has(socio_id)) return 0;
          if (!enviados.includes(socio_id)) enviados.push(socio_id);
          alEnviar(socio_id);
          return 1;
        });
      }
    },
  };
}

for (const durante of ['a1', 'b2']) {
  test(`supresión de a1 mientras se envía a ${durante}: no se guarda, no se reenvía y no vuelve a la tarea`, async () => {
    const m = memoria(), enviados: string[] = [], suprimidas = new Set<string>();
    let hecha = false;
    const h = { v: flujoConEnvios(['a1', 'b2', 'c3'], suprimidas, enviados, id => {
      if (id === durante && !hecha) { hecha = true; suprimidas.add('a1'); m.olvidar('a1'); }
    }) };
    await m.almacen.encolar('v', 'e1', { studioId: 'e1' });
    assert.equal((await drenar(m.almacen, h, { ahora: m.ahora })).perdidos, 1);
    assert.doesNotMatch(JSON.stringify(m.filas[0].pasos), /a1/);
    assert.equal((await drenar(m.almacen, h, { ahora: m.ahora })).reclamados, 0, 'no hay dos a la vez');
    m.avanzar(PLAZO_S);
    assert.equal((await drenar(m.almacen, h, { ahora: m.ahora })).completados, 1);
    // a1 ya había salido antes de suprimirse; cada una, una sola vez.
    assert.deepEqual(enviados, ['a1', 'b2', 'c3']);
  });
}

test('supresión antes de su turno: a1 no recibe nada, ni al reactivar la tarea muerta', async () => {
  const m = memoria(), enviados: string[] = [], suprimidas = new Set<string>();
  let fallar = true;
  const base = flujoConEnvios(['a1', 'b2'], suprimidas, enviados, () => {});
  const h: Record<string, Manejador> = { v: { ...base, intentos: 1, ejecutar: (c, paso) => base.ejecutar(c, {
    run: (id, fn) => paso.run(id, () => { if (fallar && id !== 'pedir-c') throw new Error('x'); return fn(); }),
  }) } };
  await m.almacen.encolar('v', 'e1', { studioId: 'e1' });
  assert.equal((await drenar(m.almacen, h, { ahora: m.ahora })).muertos, 1);
  suprimidas.add('a1'); m.olvidar('a1');
  Object.assign(m.filas[0], { estado: 'pendiente', intentos: 0 }); fallar = false;
  await drenar(m.almacen, h, { ahora: m.ahora });
  assert.deepEqual(enviados, ['b2']);
  assert.doesNotMatch(JSON.stringify(m.filas), /a1/);
});

test('esperar a mitad: la tarea se suelta sin gastar intento, no frena a las demás y sigue al vencer', async () => {
  const m = memoria();
  const hechos: string[] = [];
  const conEspera: Manejador = {
    concurrencia: 1, intentos: 1,
    async ejecutar(carga, paso) {
      await paso.run('antes', async () => { hechos.push(`antes-${carga.n}`); });
      if (carga.n === 1) await paso.sleep('espera', '2m');
      await paso.run('despues', async () => { hechos.push(`despues-${carga.n}`); });
    },
  };
  await m.almacen.encolar('x', 'a', { n: 1 });
  await m.almacen.encolar('x', 'b', { n: 2 });
  const r = await drenar(m.almacen, { x: conEspera }, { ahora: m.ahora });
  assert.deepEqual([r.aplazados, r.completados, r.siguienteEnS], [1, 1, 120]);
  assert.deepEqual(hechos, ['antes-1', 'antes-2', 'despues-2']);

  m.avanzar(60);
  assert.equal((await drenar(m.almacen, { x: conEspera }, { ahora: m.ahora })).reclamados, 0);
  m.avanzar(60);
  assert.equal((await drenar(m.almacen, { x: conEspera }, { ahora: m.ahora })).completados, 1);
  assert.deepEqual(hechos.slice(3), ['despues-1'], 'lo de antes de la espera no se repite');
});

test('una tarea que muere avisa una vez a su flujo', async () => {
  const m = memoria();
  const muertas: unknown[] = [];
  const falla: Manejador = {
    concurrencia: 1, intentos: 2,
    async ejecutar() { throw new Error('no'); },
    async alMorir(carga) { muertas.push(carga); },
  };
  await m.almacen.encolar('x', 'a', { n: 1 });
  await drenar(m.almacen, { x: falla }, { ahora: m.ahora });
  assert.deepEqual(muertas, []);
  m.avanzar(30);
  await drenar(m.almacen, { x: falla }, { ahora: m.ahora });
  assert.deepEqual(muertas, [{ n: 1 }]);
});

test('si la ficha se retira justo antes de morir, no se avisa de una muerte que no ha ocurrido', async () => {
  const m = memoria();
  const muertas: unknown[] = [];
  const falla: Manejador = {
    concurrencia: 1, intentos: 1,
    async ejecutar() { m.olvidar('nadie'); throw new Error('no'); },
    async alMorir(carga) { muertas.push(carga); },
  };
  await m.almacen.encolar('x', 'a', { n: 1 });
  const r = await drenar(m.almacen, { x: falla }, { ahora: m.ahora, presupuestoMs: 1 });
  assert.deepEqual([r.muertos, muertas], [0, []]);
  assert.ok(r.perdidos >= 1);
});
