// Identidades ficticias. La regla y la puerta de las condiciones pendientes en la app.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { aceptarCondiciones, condicionesAceptadas, fetchConCondiciones, registrarPuertaCondiciones, sinAceptar } from './condiciones-pendientes.ts';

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

test('salir de la pantalla mientras se leen no deja la pregunta colgada', () => {
  const s = readFileSync(new URL('../../components/student/CondicionesPendientes.tsx', import.meta.url), 'utf8');
  assert.match(s, /await leer\(\);[^]{0,200}if \(!vivo\) return false;/);
  assert.match(s, /return \(\) => \{ vivo = false; quitar\(\);/);
});

test('las hojas de pago las piden al abrirse, antes del cobro', () => {
  for (const hoja of ['HojaPagarYReservar', 'HojaCompra']) {
    assert.match(readFileSync(new URL(`../../components/student/domain/${hoja}.tsx`, import.meta.url), 'utf8'), /useCondicionesAlAbrir\(onCerrar\)/, hoja);
  }
});

test('no se graba la aceptación si la sesión cambió a otra cuenta o se cerró', async () => {
  const visto = sinAceptar(ana)!;
  let guardados = 0;
  const guardar = async () => { guardados += 1; return { ok: true }; };
  for (const ahora of [{ ...visto, id: 'soc-bea' }, null]) {
    assert.equal(await aceptarCondiciones(visto, { leer: async () => ahora, guardar }), 'otra-cuenta');
  }
  assert.equal(guardados, 0);
  assert.deepEqual(await aceptarCondiciones(visto, { leer: async () => visto, guardar }), { ok: true });
  assert.equal(guardados, 1);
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
