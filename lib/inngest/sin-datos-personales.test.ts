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
  // Ningún `throw new Error(...)` del bloque de lotes (desde la Función 2) ni de guardarLogOFallar interpola el mensaje de un error de BD/proveedor
  // (`error.message`, `e.message`, `r.error`) ni datos de la clienta.
  const PROHIBIDO = /error\.message|\be\.message|\br\.error|\.(nombre|apellidos|email|telefono|mensaje|mensajeCliente|detalle|notaInterna)\b/;
  // (El dispatcher, antes de la Función 2, solo lee `studios`/reglas: sin datos de clientas.)
  const alcance = s.slice(s.indexOf('async function guardarLogOFallar'), s.indexOf('export async function procesarCandidato(')) + s.slice(s.indexOf('Función 2'));
  const throws = [...alcance.matchAll(/throw new Error\(([^\n]*)\)/g)];
  assert.ok(throws.length >= 3, 'no se encontraron los throw esperados');
  for (const m of throws) assert.doesNotMatch(m[1], PROHIBIDO, `throw con datos o texto de un error externo: ${m[0]}`);
  // Solo la guarda de integridad (clase propia, mensaje fijo) se relanza tal cual.
  assert.match(s, /if \(e instanceof LecturaParcialLogsError\) \{[\s\S]*?throw e;/);
  // Lo mismo para los avisos a Sentry del bloque de lotes (desde la Función 2): ningún mensaje interpola datos;
  // el error externo va en `extra`, no en el texto.
  const bloque = s.slice(s.indexOf('Función 2'));
  const avisos = [...bloque.matchAll(/captureMessage\(([^,\n]*)/g)];
  assert.ok(avisos.length >= 2);
  for (const m of avisos) assert.doesNotMatch(m[1], PROHIBIDO, `captureMessage con datos: ${m[0]}`);
  assert.doesNotMatch(bloque, /\$\{error\.message\}|\$\{r\.error\}/);
  // guardarLogOFallar tampoco: el error de BD va a Sentry.
  assert.doesNotMatch(s, /No se pudo guardar el log de automatización \$\{log\.id\}: /);
});

test('automatizaciones: los contadores se leen en un paso que devuelve solo ids → número', () => {
  const s = leer('./automatizaciones.ts');
  // Fuente de verdad: los logs EJECUTADO de ESTA ejecución (ejecutado_en = nowISO), no lo que devolvieron los lotes.
  assert.match(s, /step\.run\('contar-ejecutados', async \(\) => \{/);
  assert.match(s, /\.eq\('resultado', 'EJECUTADO'\)\.eq\('ejecutado_en', nowISO\)/);
  assert.match(s, /select\('rule_id, automatizacion_id'\)/);
  assert.match(s, /step\.run\('leer-contadores', async \(\) => \{/);
  assert.match(s, /step\.run\('actualizar-contadores-reglas'/);
  assert.match(s, /step\.run\('actualizar-contadores-automatizaciones'/);
  assert.match(s, /return \{ reglas, automatizaciones \};/);
});

test('campanas: el paso envio-* no devuelve el nombre ni errores sin enmascarar', () => {
  const s = leer('./campanas.ts');
  assert.doesNotMatch(s, /error: `\$\{socio\.nombre\}/);
  assert.match(leer('../marketing/campana-seleccion.ts'), /error: res\.meta && res\.error \? enmascarar\(d\.limpiarTexto, res\.error\) : undefined, meta: res\.meta/);
  assert.match(leer('../marketing/campana-seleccion.ts'), /const detalle = res\.error \? enmascarar\(d\.limpiarTexto, res\.error\) : null;/, 'el detalle que se guarda va enmascarado');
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
  // campanas: la selección ocurre dentro de un paso que devuelve solo ids (ver test siguiente).
  assert.match(leer('./decision.ts'), /snapshot: \{ \.\.\.snapshot, socios: minimizarSocios\(snapshot\.socios\) \}/);
});

test('los pasos de rebotes devuelven ids de socia, no emails', () => {
  const a = leer('./automatizaciones.ts');
  // Automatizaciones: el cálculo de rotos ocurre dentro del paso por lotes; no hay paso suelto con direcciones.
  assert.match(a, /idsConEmailRoto\(sociasComerciales\)/);
  assert.match(a, /idsConEmailRoto\(sociasEmailMkt\)/);
  assert.doesNotMatch(a, /step\.run\('fetch-rebotes/);
  const c = leer('./campanas.ts');
  assert.match(c, /idsConEmailRoto\(l\)/);
  assert.doesNotMatch(c, /step\.run\('fetch-rebotes/);
});

test('decision: pendientes y resueltas salen sin título, motivo ni nombres', () => {
  const s = leer('./decision.ts');
  assert.match(s, /pendientesActuales: minimizarRecomendaciones\(pendientesActuales\)/);
  assert.match(s, /resueltas90d: minimizarRecomendaciones\(resueltas90d\)/);
});

test('campanas: la selección de destinatarias devuelve solo ids y cada envío relee a su destinataria dentro del paso', () => {
  const c = leer('./campanas.ts');
  assert.match(c, /step\.run\('seleccion-destinatarias-ids'[\s\S]*?return seleccionarDestinatariasCampana\(/);
  assert.match(leer('../marketing/campana-seleccion.ts'), /return \{ destinatariasIds: destinatarias\.map\(x => x\.id\) \};/);
  assert.doesNotMatch(c, /step\.run\('fetch-destinatarias-con-estado'/);
  assert.doesNotMatch(c, /step\.run\('fetch-consentimientos'/);
  const envio = c.indexOf('const enviarA = ');
  assert.ok(envio > 0 && c.includes('step.run(`envio-${i}-${socioId}`, () => enviarA(socioId))'));
  const paso = c.slice(envio);
  assert.match(paso, /select\('nombre, email, telefono, consentimiento_marketing_texto'\)/);
  assert.match(paso, /from\('campana_envios'\)[\s\S]*?select\('estado, canal'\)/, 'se consulta el rastro antes de enviar');
  assert.match(paso, /campana_envios: \$\{error\.message\}/, 'una lectura fallida reintenta');
  assert.match(paso, /is\('borrado_en', null\)/, 'no se envía a una socia borrada');
  assert.match(paso, /consentimientoVigente: texto => tieneConsentimientoMarketingVigente\(texto \?\? undefined, textoVigente\)/, 'el consentimiento se recomprueba al enviar con el texto vigente');
  assert.match(paso, /\.eq\('campana_id', campanaId\)\.eq\('socio_id', socioId\)/, 'el rastro previo es el de esta campaña y esta socia');
  assert.match(paso, /\.eq\('id', socioId\)\.eq\('studio_id', studioId\)/, 'la ficha se lee acotada al estudio');
  assert.match(c, /\.eq\('campana_id', campanaId\)\.in\('estado', \['ENVIADO', 'RESERVADO', 'INCIERTO'\]\)/, 'la selección consulta lo ya enviado o reservado antes de anotar omitidas');
  // La lógica (no repetir lo ENVIADO, ficha borrada → OMITIDO) vive en campana-seleccion.ts y se prueba con servicios simulados.
  assert.match(leer('../marketing/campana-seleccion.ts'), /previo\?\.estado === 'ENVIADO'/);
});

test('valoraciones: el paso pedir-* devuelve solo ids y booleanos; nombre, email, cuenta e instructora se releen dentro de sus pasos', () => {
  const v = leer('./valoraciones.ts');
  assert.match(v, /lista: lista\.map\(a => \(\{ socio_id: a\.socio_id, reserva_id: a\.reserva_id, conCuenta: a\.conCuenta, tieneEmail: !!a\.email, solicitudId: a\.solicitudId \}\)\)/);
  assert.doesNotMatch(v, /instructorNombre: instructora/);
  assert.doesNotMatch(v, /datos\.instructorNombre/);
  assert.doesNotMatch(v, /to: a\.email/);
  // La relectura de la ficha vive ahora en el módulo del envío (probado con admin falso en enviar-correo-alumna.test.ts).
  assert.match(v, /enviarCorreoValoracionAlumna\(admin,/);
  assert.match(leer('../valoraciones/enviar-correo-alumna.ts'), /select\('nombre, apellidos, email'\)/);
});
