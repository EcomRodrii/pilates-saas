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
  assert.match(leer('./automatizaciones.ts'), /socios: minimizarSocios\(d\.socios\)/);
  assert.match(leer('./campanas.ts'), /return \{ socios: minimizarSocios\(d\.socios\)/);
});

test('los pasos de rebotes devuelven ids de socia, no emails', () => {
  const a = leer('./automatizaciones.ts');
  assert.match(a, /step\.run\('fetch-rebotes-ids', \(\) => idsConEmailRoto\(/);
  assert.match(a, /step\.run\('fetch-rebotes-mkt-ids', \(\) => idsConEmailRoto\(/);
  assert.doesNotMatch(a, /step\.run\('fetch-rebotes(-mkt)?',/);
  const c = leer('./campanas.ts');
  assert.match(c, /step\.run\('fetch-rebotes-ids', \(\) => idsConEmailRoto\(/);
  assert.doesNotMatch(c, /step\.run\('fetch-rebotes',/);
});


// ── Decision OS: lo que devuelve cada paso (lib/inngest/decision.ts) ────────

const sinComentarios = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const DECISION = sinComentarios(leer('./decision.ts'));
/** El cuerpo de un `step.run('id', …)`: hasta el siguiente `step.` o el final de la función. */
const pasoDe = (id: string) => {
  const i = DECISION.indexOf(`step.run('${id}'`);
  assert.ok(i >= 0, `falta el paso ${id}`);
  return DECISION.slice(i, i + 4500);
};

test('decision: ya no existen los pasos que devolvían datos de clientas', () => {
  for (const id of ['lecturas-min', 'redactar', 'persistir-recomendaciones-lote', 'expirar-lote', 'fetch', 'enviar-email', 'contactar-socia', 'construir-senal', 'cerrar-analisis']) {
    assert.ok(!DECISION.includes(`step.run('${id}'`), `sigue el paso ${id}`);
  }
});

test('decision: el análisis fusiona lecturas, motor, redacción, persistencia y expiraciones, y solo devuelve contadores e ids', () => {
  const paso = pasoDe('analizar-y-persistir').slice(0, DECISION.indexOf("step.run('seleccionar-autonomas'") - DECISION.indexOf("step.run('analizar-y-persistir'"));
  for (const parte of ['leerYAnalizar(studioId, now)', 'redactar(', 'dbUpsertRecomendacion(r)', "'PENDIENTE', 'EXPIRADA'", 'dbUpsertResumenDiario(', 'dbUpsertHechoMemoria(']) {
    assert.ok(paso.includes(parte), `el paso no hace ${parte}`);
  }
  const retorno = paso.slice(paso.lastIndexOf('return {'));
  assert.match(retorno, /recomendaciones: recomendacionesRedactadas\.length,/);
  assert.match(retorno, /resumenDiarioId,\s*\};/);
  for (const prohibido of ['snapshot,', 'resultado,', 'redaccion', 'recomendacionesRedactadas,', 'titulo', 'motivo', 'nombre']) {
    assert.ok(!retorno.includes(prohibido), `el paso devuelve ${prohibido}`);
  }
  // La función tipa lo que sale: solo `ContadoresAnalisis`.
  assert.match(DECISION, /const analisis: ContadoresAnalisis = await step\.run\('analizar-y-persistir'/);
  const ids = leer('./decision-ids.ts');
  const campos = ids.slice(ids.indexOf('export interface ContadoresAnalisis'), ids.indexOf('// ── Ejecución'));
  assert.deepEqual([...campos.matchAll(/^\s+(\w+): (\w+);/gm)].map(m => `${m[1]}:${m[2]}`), [
    'recomendaciones:number', 'prioridades:number', 'candidatasGeneradas:number', 'candidatasDescartadas:number',
    'recomendacionesPersistidas:number', 'socios:number', 'sesiones:number', 'recibosPendientes:number', 'resumenDiarioId:string',
  ]);
});

test('decision: el cierre recalcula las candidatas dentro del paso y relee por id, sin llevar datos de un paso a otro', () => {
  const paso = pasoDe('cerrar-y-mensaje-del-dia');
  assert.match(paso, /elegirYGuardarMensajeDelDia\(studioId, now, autonomasAprobadas\)/);
  assert.ok(!/\breturn\b/.test(paso.slice(0, paso.indexOf('\n    return {'))), 'el cierre no devuelve nada');
  const f = DECISION.slice(DECISION.indexOf('async function elegirYGuardarMensajeDelDia('), DECISION.indexOf('export const analizarEstudio'));
  assert.match(f, /const \{ snapshot, resultado \} = await leerYAnalizar\(studioId, now\);/);
  assert.match(f, /\.in\('id', \[\.\.\.idsAutonomas\]\)\.eq\('studio_id', studioId\)/);
});

test('decision: el ejecutor solo saca ids, enums, booleanos y códigos de sus pasos', () => {
  assert.match(DECISION, /step\.run\('leer-recomendacion-control', async \(\) => \{[\s\S]*?return r \? controlEjecucionDe\(r\) : null;/);
  assert.match(DECISION, /step\.run\('leer-recomendacion-medicion', async \(\) => \{[\s\S]*?return r \? controlMedicionDe\(r\) : null;/);
  assert.match(DECISION, /step\.run\('enviar-email-codigo', \(\) =>\s*conErrorSeguro\('enviar-email', \{ recomendacionId \}, async \(\) => ejecutarEnvioEmail\(await leerRecomendacion\(recomendacionId\)\)\)/);
  assert.match(DECISION, /step\.run\('contactar-socia-codigo', \(\) =>\s*conErrorSeguro\('contactar-socia', \{ recomendacionId \}, async \(\) => ejecutarContactoSocia\(await leerRecomendacion\(recomendacionId\)\)\)/);
  assert.match(DECISION, /step\.run\(`cobrar-\$\{info\.id\}`, \(\) =>\s*conErrorSeguro\('cobrar',[\s\S]*?intentoDeCobro\(await cobrarReciboOffSession\(/);
  assert.match(DECISION, /return b \? \{ mensaje: b\.mensaje \} : null;/);
  // El texto de Actividad (título y nombre de la clienta) se arma dentro del paso, no fuera.
  assert.match(DECISION, /const registrarActividad = \(ok: boolean\) => \(\) =>\s*conErrorSeguro\('log-actividad'/);
  assert.doesNotMatch(DECISION, /const textoAct\b/);
  assert.match(DECISION, /step\.run\('log-actividad', registrarActividad\(resultado\.ok\)\)/);
  assert.match(DECISION, /step\.run\('log-actividad-fallo', registrarActividad\(resultado\.ok\)\)/);
  // El cierre devuelve `{ ok, noEstaba }` (sin el `motivo` de la base de datos) y la función, solo `{ ok }`.
  assert.match(DECISION, /return cierreSeguro\(t\);/);
  assert.match(DECISION, /return \{ ok: resultado\.ok \};/);
  assert.doesNotMatch(DECISION, /return resultado;/);
  // La señal de la medición se calcula releyendo por id dentro del paso.
  assert.match(DECISION, /step\.run\('medir-senal', \(\) =>\s*conErrorSeguro\('medir-senal', \{ recomendacionId \}, async \(\) => construirSenalMedicion\(await leerRecomendacion\(recomendacionId\)\)\)/);
});

test('decision: ningún error que sale hacia Inngest lleva error.message, motivos de la base de datos ni nombres', () => {
  assert.doesNotMatch(DECISION, /throw new Error\([^)]*(error\.message|\.motivo|\.nombre|\.email|\.telefono)/);
  assert.doesNotMatch(DECISION, /throw new Error\(`[^`]*\$\{(error|err|e)\.message/);
  // El error de los pasos grandes va a Sentry y hacia Inngest sale uno de mensaje fijo.
  assert.match(DECISION, /Sentry\.captureException\(err, \{ tags: \{ area: 'decision-os', paso \}, extra: ids \}\);\s*throw new Error\(mensajeDePasoFallido\(paso, ids\)\);/);
  // El mensaje del proveedor de correo ya no viaja en el resultado.
  assert.doesNotMatch(DECISION, /return \{[^}]*detalle: limpiarTexto\(/);
});
