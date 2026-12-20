import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Inngest (EE. UU.) guarda el valor que devuelve cada `step.run`. Estos pasos
// devolvían nombre, email, teléfono o el log completo de una socia; ahora solo
// devuelven lo que el bucle de fuera lee. Guarda estática sobre el código fuente:
// el valor devuelto por un step no puede volver a llevar esos datos.
const leer = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');

test('automatizaciones: los pasos candidato-* y mkt-* devuelven solo el resultado', () => {
  const s = leer('./automatizaciones.ts');
  assert.match(s, /step\.run\(`candidato-\$\{i\}-\$\{c\.rule\.id\}`, async \(\) => \{[\s\S]*?return \{ resultado: l\.resultado \};/);
  assert.match(s, /step\.run\(`mkt-\$\{i\}-\$\{c\.automatizacion\.id\}-\$\{c\.socio\.id\}`, async \(\) => \{[\s\S]*?return \{ resultado: l\.resultado \};/);
  assert.doesNotMatch(s, /step\.run\(`candidato-[^`]*`, \(\) =>\s*procesarCandidato\(/);
  assert.doesNotMatch(s, /step\.run\(`mkt-[^`]*`, \(\) =>\s*procesarCandidatoMkt\(/);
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
  assert.match(leer('./automatizaciones.ts'), /socios: minimizarSocios\(d\.socios\)/);
  // campanas: la selección ocurre dentro de un paso que devuelve solo ids (ver test siguiente).
  assert.match(leer('./decision.ts'), /snapshot: \{ \.\.\.snapshot, socios: minimizarSocios\(snapshot\.socios\) \}/);
});

test('los pasos de rebotes devuelven ids de socia, no emails', () => {
  const a = leer('./automatizaciones.ts');
  assert.match(a, /step\.run\('fetch-rebotes-ids', \(\) => idsConEmailRoto\(/);
  assert.match(a, /step\.run\('fetch-rebotes-mkt-ids', \(\) => idsConEmailRoto\(/);
  assert.doesNotMatch(a, /step\.run\('fetch-rebotes(-mkt)?',/);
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
