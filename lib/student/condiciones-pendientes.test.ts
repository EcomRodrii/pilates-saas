// Identidades ficticias. La regla y la puerta de las condiciones pendientes en la app.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { aceptarCondiciones, condicionesAceptadas, leerCondiciones, fetchConCondiciones, registrarPuertaCondiciones, sinAceptar } from './condiciones-pendientes.ts';

const studio = { politicaPrivacidad: 'P', terminosServicio: 'T' };
const ana = { socia: { socio: { id: 'soc-ana', nombre: 'Ana Ficticia' } }, studio };

test('ficha sin aceptación: se le piden, con los textos del estudio', () => {
  assert.deepEqual(sinAceptar(ana), { id: 'soc-ana', nombre: 'Ana Ficticia', privacidad: 'P', terminos: 'T' });
});

test('ya aceptadas, sin ficha o sin sesión: no se le piden', () => {
  assert.equal(sinAceptar({ socia: { socio: { id: 'soc-ana', aceptacionContrato: { fecha: '2026-01-01' } } }, studio }), null);
  assert.equal(sinAceptar({ socia: null, studio }), null);
  assert.equal(sinAceptar(null), null);
});

test('la petición solo sale sin nada pendiente o al aceptar; si cierra, no sale', async (t) => {
  const llamadas: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => { llamadas.push(url); return new Response('{}'); });
  await fetchConCondiciones('/sin-puerta', {});
  let respuesta = false;
  const quitar = registrarPuertaCondiciones(async () => respuesta);
  const r = await fetchConCondiciones('/cerrada', {});
  assert.equal(r.status, 422);
  respuesta = true;
  await fetchConCondiciones('/aceptada', {});
  quitar();
  assert.deepEqual(llamadas, ['/sin-puerta', '/aceptada']);
});

test('dos preguntas a la vez abren una sola hoja y reciben la misma respuesta', async () => {
  let hojas = 0;
  let responder: (ok: boolean) => void = () => {};
  const quitar = registrarPuertaCondiciones(() => { hojas += 1; return new Promise<boolean>((r) => { responder = r; }); });
  const dos = Promise.all([condicionesAceptadas(), condicionesAceptadas()]);
  responder(true);
  assert.deepEqual(await dos, [true, true]);
  assert.equal(hojas, 1);
  quitar();
});

test('carrera: mientras se lee la ficha no sale el pago, y si resulta pendiente no sale nunca', async (t) => {
  const llamadas: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => { llamadas.push(url); return new Response('{}'); });
  let llega: (d: typeof ana) => void = () => {};
  const lectura = new Promise<typeof ana>((r) => { llega = r; });
  const quitar = registrarPuertaCondiciones(async () => (await leerCondiciones({ quien: async () => 'u-ana', catalogo: () => lectura })) === null);
  const pago = fetchConCondiciones('/pagar', {});
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(llamadas, []);
  llega(ana);
  assert.equal((await pago).status, 422);
  assert.deepEqual(llamadas, []);
  quitar();
});

test('desconocido cierra: sin sesión, fallo de lectura, sin catálogo o cambio de cuenta a mitad', async () => {
  const aceptada = { socia: { socio: { id: 'soc-ana', aceptacionContrato: { fecha: '2026-01-01' } } }, studio };
  assert.equal(await leerCondiciones({ quien: async () => 'u-ana', catalogo: async () => aceptada }), null);
  assert.equal(await leerCondiciones({ quien: async () => null, catalogo: async () => aceptada }), 'desconocido');
  assert.equal(await leerCondiciones({ quien: async () => 'u-ana', catalogo: async () => { throw new Error('red'); } }), 'desconocido');
  assert.equal(await leerCondiciones({ quien: async () => 'u-ana', catalogo: async () => null }), 'desconocido');
  const quienes = ['u-ana', 'u-bea'];
  assert.equal(await leerCondiciones({ quien: async () => quienes.shift()!, catalogo: async () => aceptada }), 'desconocido');
});

test('quien ya aceptó no vuelve a leer el catálogo; otra cuenta sí', async () => {
  const aceptadas = new Set<string>();
  let lecturas = 0;
  const de = (uid: string, d: unknown) => leerCondiciones({ quien: async () => uid, catalogo: async () => { lecturas += 1; return d as typeof ana; }, aceptadas });
  const aceptada = { socia: { socio: { id: 'soc-ana', aceptacionContrato: { fecha: '2026-01-01' } } }, studio };
  assert.equal(await de('u-ana', aceptada), null);
  assert.equal(await de('u-ana', ana), null);
  assert.equal(lecturas, 1);
  assert.notEqual(await de('u-bea', ana), null);
});

test('sin ficha a la vista se vuelve a leer antes de dejar pasar', async () => {
  const forzadas: boolean[] = [];
  const r = await leerCondiciones({ quien: async () => 'u-ana', catalogo: async (forzar) => { forzadas.push(forzar); return forzar ? ana : { socia: null, studio }; } });
  assert.deepEqual(forzadas, [false, true]);
  assert.equal(typeof r === 'object' && r?.id, 'soc-ana');
});

test('salir de la pantalla mientras se leen no deja la pregunta colgada', () => {
  const s = readFileSync(new URL('../../components/student/CondicionesPendientes.tsx', import.meta.url), 'utf8');
  assert.match(s, /await leer\(\);[^]{0,200}if \(!vivo \|\| pendiente === 'desconocido'\) return false;/);
  assert.match(s, /return \(\) => \{ vivo = false; quitar\(\);/);
});

test('las hojas de pago las piden al abrirse, antes del cobro', () => {
  for (const hoja of ['HojaPagarYReservar', 'HojaCompra']) {
    assert.match(readFileSync(new URL(`../../components/student/domain/${hoja}.tsx`, import.meta.url), 'utf8'), /useCondicionesAlAbrir\(onCerrar\)/, hoja);
  }
});

function escenario(opciones: { cambiaAlGuardar?: boolean; cambiaAntes?: boolean; ahora?: ReturnType<typeof sinAceptar> } = {}) {
  let sesion = 'u-ana';
  const enviado: string[] = [];
  const recordadas: string[] = [];
  const visto = sinAceptar(ana)!;
  const deps = {
    quien: async () => sesion,
    cabecera: async () => ({ Authorization: `de-${sesion}` }),
    leer: async () => { if (opciones.cambiaAntes) sesion = 'u-bea'; return opciones.ahora === undefined ? visto : opciones.ahora; },
    guardar: async (c: Record<string, string>) => { if (opciones.cambiaAlGuardar) sesion = 'u-bea'; enviado.push(c.Authorization); return { ok: true }; },
    recordar: (u: string) => { recordadas.push(u); },
  };
  return { enviado, recordadas, aceptar: () => aceptarCondiciones(visto, deps) };
}

test('misma cuenta: se graba con su credencial y se recuerda solo ella', async () => {
  const e = escenario();
  assert.deepEqual(await e.aceptar(), { ok: true });
  assert.deepEqual([e.enviado, e.recordadas], [['de-u-ana'], ['u-ana']]);
});

test('doble pestaña: cambiar de cuenta mientras se guarda no marca aceptada a ninguna otra', async () => {
  const e = escenario({ cambiaAlGuardar: true });
  assert.equal(await e.aceptar(), 'otra-cuenta');
  assert.deepEqual([e.enviado, e.recordadas], [['de-u-ana'], []]);
});

test('cambio de cuenta, cierre o ficha distinta antes de guardar: no se envía nada', async () => {
  for (const e of [escenario({ cambiaAntes: true }), escenario({ ahora: null }), escenario({ ahora: { ...sinAceptar(ana)!, id: 'soc-bea' } })]) {
    assert.equal(await e.aceptar(), 'otra-cuenta');
    assert.deepEqual([e.enviado, e.recordadas], [[], []]);
  }
});

test('cada camino de reservar o comprar de la app pasa por la puerta, y la hoja está montada', () => {
  const leer = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');
  const caminos: [string, string][] = [
    ['./reservar.ts', 'confirmarReserva'], ['./pagar-clase.ts', 'iniciarPagoDeClase'], ['./pagar-clase.ts', 'reservarPruebaGratis'],
    ['./reservas-acciones.ts', 'aceptarOfertaEspera'], ['./reservas-acciones.ts', 'cogerPlazaDesdeEspera'],
    ['./reservar-proximas.ts', 'reservarProximas'], ['./plaza-fija-peticion.ts', 'pedirPlazaFija'],
    ['./comprar.ts', 'iniciarCompra'], ['./comprar.ts', 'comprarConBizum'],
  ];
  for (const [fichero, nombre] of caminos) {
    const s = leer(fichero);
    const i = s.search(new RegExp(`(function|const) ${nombre}\\b`));
    const fin = s.indexOf('\nexport ', i);
    assert.match(s.slice(i, fin < 0 ? s.length : fin), /fetchConCondiciones\(|condicionesAceptadas\(\)/, `${fichero} ${nombre}`);
  }
  assert.match(leer('../../components/student/GuardiaSesion.tsx'), /<CondicionesPendientes \/>\{children\}/);
});

test('la app: ante «pendientes» pide las condiciones, reintenta con la misma credencial y, si no se aceptan, no paga', async (t) => {
  const { prepararRenovacionPlan } = await import('./api-publica.ts');
    let preguntas = 0;
  let acepta = false;
  const pedidas: unknown[] = [];
  t.mock.method(globalThis, 'fetch', async (_u: string, init: RequestInit) => {
    pedidas.push(init.headers);
    return acepta && pedidas.length > 2
      ? Response.json({ reciboId: 'rec-nuevo' })
      : Response.json({ error: 'pendientes', codigo: 'CONDICIONES_PENDIENTES' }, { status: 409 });
  });
  const quitar = registrarPuertaCondiciones(async () => { preguntas += 1; return acepta; });
  assert.ok('error' in await prepararRenovacionPlan('studio-ficticio'));
  assert.equal(pedidas.length, 1);
  acepta = true;
  assert.deepEqual(await prepararRenovacionPlan('studio-ficticio'), { reciboId: 'rec-nuevo' });
  assert.equal(preguntas, 2);
  assert.deepEqual(pedidas[1], pedidas[2]);
  quitar();
});
