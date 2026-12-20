import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Inngest (EE. UU.) guarda el valor que devuelve cada `step.run`. Estos pasos
// devolvían nombre, email, teléfono o el log completo de una socia; ahora solo
// devuelven lo que el bucle de fuera lee. Guarda estática sobre el código fuente:
// el valor devuelto por un step no puede volver a llevar esos datos.
const leer = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');

test('automatizaciones: ningún paso devuelve datos del estudio; el cálculo vive dentro de procesar-lote', () => {
  const s = leer('./automatizaciones.ts');
  // Formas antiguas que sacaban el estudio entero o el candidato completo.
  assert.doesNotMatch(s, /step\.run\('fetch-data'/);
  assert.doesNotMatch(s, /step\.run\('fetch-consentimientos'/);
  assert.doesNotMatch(s, /step\.run\('fetch-rebotes/);
  assert.doesNotMatch(s, /step\.run\('actualizar-reglas'|step\.run\('actualizar-automatizaciones'/);
  assert.doesNotMatch(s, /candidato-\$\{i\}/);
  assert.doesNotMatch(s, /`mkt-\$\{i\}/);
  // Los motores puros se llaman solo dentro de la función que corre dentro del paso.
  const handler = s.slice(s.indexOf('export const procesarEstudioAutomatizaciones'));
  assert.doesNotMatch(handler, /computeAutomationCandidatos\(|computeAutomatizacionMktCandidatos\(|fetchAllStudioDataServidor\(/);
  assert.match(s, /async function procesarLoteEstudio\(a: ArgsLote\): Promise<ResultadoLote>/);
  // El paso por lotes devuelve exactamente lo que devuelve procesarLoteEstudio (ids y contadores).
  assert.match(s, /step\.run\(`procesar-lote-\$\{n\}`, async \(\) => \{\s*try \{\s*return await procesarLoteEstudio\(/);
});

test('automatizaciones: ResultadoLote solo tiene ids, contadores y un booleano', () => {
  const l = leer('./lotes-automatizaciones.ts');
  const cuerpo = l.slice(l.indexOf('export interface ResultadoLote'), l.indexOf('export function resultadoLoteVacio'));
  assert.match(cuerpo, /claves: string\[\];/);
  assert.match(cuerpo, /firedPorRegla: Record<string, number>;/);
  assert.match(cuerpo, /firedPorAuto: Record<string, number>;/);
  assert.match(cuerpo, /quedan: boolean;/);
  assert.doesNotMatch(cuerpo, /nombre|email|telefono|mensaje|nota|detalle|AutomationLog|Socio|Recibo/i);
  // El módulo no importa nada de servidor ni de tipos de ficha: no puede arrastrar datos de socias.
  assert.doesNotMatch(l, /^import /m);
});

test('automatizaciones: lo que se lanza dentro de procesar-lote no lleva datos (mensaje fijo, causa a Sentry)', () => {
  const s = leer('./automatizaciones.ts');
  assert.match(s, /Sentry\.captureException\(e, \{ tags: \{ area: 'automatizaciones', fn: 'procesar-lote' \}/);
  assert.match(s, /throw new Error\(`automatizaciones: fallo procesando el lote \$\{n\} \(detalle en Sentry\)`\)/);
  // Ningún `throw new Error` de este fichero interpola nombre, email, teléfono ni mensaje.
  for (const m of s.matchAll(/throw new Error\(([^\n]*)\)/g)) {
    assert.doesNotMatch(m[1], /\.(nombre|apellidos|email|telefono|mensaje|detalle)\b/, `throw con datos personales: ${m[0]}`);
  }
});

test('automatizaciones: los contadores se leen en un paso que devuelve solo ids → número', () => {
  const s = leer('./automatizaciones.ts');
  assert.match(s, /step\.run\('leer-contadores', async \(\) => \{/);
  assert.match(s, /step\.run\('actualizar-contadores-reglas'/);
  assert.match(s, /step\.run\('actualizar-contadores-automatizaciones'/);
  assert.match(s, /return \{ reglas, automatizaciones \};/);
});

test('campanas: el paso envio-* no devuelve el nombre ni errores sin enmascarar', () => {
  const s = leer('./campanas.ts');
  assert.doesNotMatch(s, /error: `\$\{socio\.nombre\}/);
  assert.match(s, /return \{ ok: res\.ok, error: res\.meta && res\.error \? limpiarTexto\(res\.error\) : undefined, meta: res\.meta \};/);
});

test('decision: el detalle que devuelven los ejecutores no lleva email ni teléfono', () => {
  const s = leer('./decision.ts');
  assert.doesNotMatch(s, /detalle: `[^`]*\$\{socio\.(email|telefono)\}/);
  assert.doesNotMatch(s, /`Email enviado a \$\{socio\.email\}`/);
  assert.doesNotMatch(s, /detalle: error\.message/);
});

test('confirmacion-riesgo: el paso liberar-* no devuelve los datos de la socia', () => {
  const s = leer('./confirmacion-riesgo.ts');
  assert.doesNotMatch(s, /return \{ liberada: (true|false), datos/);
  assert.match(s, /return \{ liberada: true \};/);
  assert.match(s, /avisar-liberada-\$\{p\.id\}`, async \(\) => \{\s*const datos = await datosParaEmail\(/);
});

test('las fichas de socias que devuelven los pasos de lectura salen minimizadas (sin NIF, dirección ni firma)', () => {
  // automatizaciones: ya no devuelve fichas desde ningún paso; los motores reciben la ficha minimizada dentro del lote.
  assert.match(leer('./automatizaciones.ts'), /const socios = minimizarSocios\(d\.socios\);/);
  assert.match(leer('./campanas.ts'), /return \{ socios: minimizarSocios\(d\.socios\)/);
  assert.match(leer('./decision.ts'), /snapshot: \{ \.\.\.snapshot, socios: minimizarSocios\(snapshot\.socios\) \}/);
});

test('los pasos de rebotes devuelven ids de socia, no emails', () => {
  const a = leer('./automatizaciones.ts');
  // Automatizaciones: el cálculo de rotos ocurre dentro del paso por lotes; no hay paso suelto con direcciones.
  assert.match(a, /idsConEmailRoto\(sociasComerciales\)/);
  assert.match(a, /idsConEmailRoto\(sociasEmailMkt\)/);
  assert.doesNotMatch(a, /step\.run\('fetch-rebotes/);
  const c = leer('./campanas.ts');
  assert.match(c, /step\.run\('fetch-rebotes-ids', \(\) => idsConEmailRoto\(/);
  assert.doesNotMatch(c, /step\.run\('fetch-rebotes',/);
});

test('decision: pendientes y resueltas salen sin título, motivo ni nombres', () => {
  const s = leer('./decision.ts');
  assert.match(s, /pendientesActuales: minimizarRecomendaciones\(pendientesActuales\)/);
  assert.match(s, /resueltas90d: minimizarRecomendaciones\(resueltas90d\)/);
});
