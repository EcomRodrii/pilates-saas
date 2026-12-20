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
  // decision: sus pasos devuelven ids y contadores, sin fichas (ver DECISION más abajo).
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


// ── Decision OS: lo que devuelve cada paso (lib/inngest/decision.ts) ────────

const sinComentarios = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const DECISION = sinComentarios(leer('./decision.ts'));

/** Desde el `(` o `{` de `abre`, hasta su pareja: salta cadenas y plantillas, así que un `)` dentro de un texto no corta. */
function balanceado(src: string, abre: number): string {
  const cierre: Record<string, string> = { '(': ')', '{': '}', '[': ']' };
  assert.ok(cierre[src[abre]], `no es un delimitador: ${src[abre]}`);
  const pila: string[] = [];
  for (let i = abre; i < src.length; i++) {
    const c = src[i];
    if (c === "'" || c === '"' || c === '`') {
      for (i++; i < src.length && src[i] !== c; i++) if (src[i] === '\\') i++;
      continue;
    }
    if (cierre[c]) pila.push(cierre[c]);
    else if (c === pila[pila.length - 1]) {
      pila.pop();
      if (pila.length === 0) return src.slice(abre, i + 1);
    }
  }
  assert.fail('delimitador sin cerrar');
}
/** La llamada completa `step.run('id', …)` (el id puede ser una plantilla: `prefijo-${…}`). */
const pasoDe = (id: string): string => {
  const m = new RegExp(`step\\.run\\((['\`])${id.replace(/[$.{}]/g, '\\$&')}`).exec(DECISION);
  assert.ok(m, `falta el paso ${id}`);
  return balanceado(DECISION, m.index + 'step.run'.length);
};
/** Todos los `throw new Error(…)` de un texto, con sus argumentos completos. */
const lanzados = (src: string): string[] => [...src.matchAll(/throw new Error\(/g)].map(m => balanceado(src, m.index + m[0].length - 1));
/** El último `return { … }` de un paso: lo que sale hacia Inngest. */
const retornoDe = (paso: string): string => balanceado(paso, paso.indexOf('{', paso.lastIndexOf('return {')));

test('decision: ya no existen los pasos que devolvían datos de clientas', () => {
  for (const id of ['lecturas-min', 'redactar', 'persistir-recomendaciones-lote', 'expirar-lote', 'fetch', 'enviar-email', 'contactar-socia', 'construir-senal', 'cerrar-analisis', 'cerrar-y-mensaje-del-dia']) {
    assert.ok(!DECISION.includes(`step.run('${id}'`), `sigue el paso ${id}`);
  }
});

test('decision: los ids de paso que no cambian (los de los replays y los cobros) siguen siendo los mismos', () => {
  for (const id of ['crear-sesion', 'seleccionar-autonomas', 'autonomia-aprobar-${a.id}', 'recibos-info', 'guardia-penalizacion-${info.id}', 'cobrar-${info.id}',
    'now', 'marcar-ejecutada', 'marcar-fallida', 'outcome-ejecutada', 'log-actividad', 'log-actividad-fallo', 'cobro-sin-cerrar', 'actualizar-outcome']) {
    pasoDe(id);
  }
  assert.equal(DECISION.split('step.run(`cobrar-${info.id}`').length - 1, 1);
});

test('decision: el análisis fusiona lecturas, motor, redacción, persistencia y expiraciones, y solo devuelve contadores e ids', () => {
  const paso = pasoDe('analizar-y-persistir');
  for (const parte of ['leerYAnalizar(studioId, now)', 'redactar(', 'dbUpsertRecomendacion(r)', "'PENDIENTE', 'EXPIRADA'", 'dbUpsertResumenDiario(']) {
    assert.ok(paso.includes(parte), `el paso no hace ${parte}`);
  }
  // La memoria se escribe DESPUÉS de elegir el mensaje del día (el cierre recalcula el motor con las mismas entradas).
  assert.ok(!paso.includes('dbUpsertHechoMemoria'), 'la memoria no se escribe en el análisis');
  const retorno = retornoDe(paso);
  for (const k of ['recomendaciones', 'prioridades', 'candidatasGeneradas', 'candidatasDescartadas', 'recomendacionesPersistidas', 'socios', 'sesiones', 'recibosPendientes', 'resumenDiarioId']) {
    assert.ok(new RegExp(`\\b${k}\\b`).test(retorno), `falta ${k}`);
  }
  for (const prohibido of ['snapshot,', 'resultado,', 'redaccion', 'recomendacionesRedactadas,', 'titulo', 'motivo', 'nombre']) {
    assert.ok(!retorno.includes(prohibido), `el paso devuelve ${prohibido}`);
  }
  // La función tipa lo que sale: solo `ContadoresAnalisis`.
  assert.match(DECISION, /const analisis: ContadoresAnalisis = await step\.run\('analizar-y-persistir'/);
  const ids = leer('./decision-ids.ts');
  const iface = ids.slice(ids.indexOf('export interface ContadoresAnalisis'));
  const campos = balanceado(iface, iface.indexOf('{'));
  assert.deepEqual([...campos.matchAll(/^\s+(\w+): (\w+);/gm)].map(m => `${m[1]}:${m[2]}`), [
    'recomendaciones:number', 'prioridades:number', 'candidatasGeneradas:number', 'candidatasDescartadas:number',
    'recomendacionesPersistidas:number', 'socios:number', 'sesiones:number', 'recibosPendientes:number', 'resumenDiarioId:string',
  ]);
});

test('decision: el mensaje del día recalcula dentro del paso y el cierre de la sesión solo lleva contadores', () => {
  const mensaje = pasoDe('mensaje-del-dia');
  assert.match(mensaje, /const calculo = await leerYAnalizar\(studioId, now\);\s*await elegirYGuardarMensajeDelDia\(studioId, now, autonomasAprobadas, calculo\);/);
  assert.ok(mensaje.indexOf('elegirYGuardarMensajeDelDia(') < mensaje.indexOf('dbUpsertHechoMemoria'), 'la memoria va después de elegir el mensaje');
  assert.match(mensaje, /enTandas\(calculo\.resultado\.nuevosHechosMemoria, 5, h => dbUpsertHechoMemoria\(h\)\)/);
  assert.ok(!/\breturn\b/.test(mensaje), 'el paso no devuelve nada');
  const cierre = pasoDe('cerrar-sesion');
  for (const prohibido of ['leerYAnalizar', 'construirSnapshot', 'ejecutarAnalisis', 'elegirYGuardarMensajeDelDia']) {
    assert.ok(!cierre.includes(prohibido), `el cierre de la sesión no debe usar ${prohibido}`);
  }
  assert.match(cierre, /dbFinalizarDecisionSession\(sessionId, \{[\s\S]*resumenDiarioId: analisis\.resumenDiarioId, errores: null, estado: 'COMPLETADA'/);
  // Las aprobaciones del piloto van antes que el mensaje (la puerta 2 del Umbral las excluye).
  assert.ok(DECISION.indexOf("step.run(`autonomia-aprobar-") < DECISION.indexOf("step.run('mensaje-del-dia'"));
  const f = DECISION.slice(DECISION.indexOf('async function elegirYGuardarMensajeDelDia('));
  assert.match(f, /\.in\('id', \[\.\.\.idsAutonomas\]\)\.eq\('studio_id', studioId\)/);
});

test('decision: el ejecutor solo saca ids, enums, booleanos y códigos de sus pasos', () => {
  assert.match(pasoDe('leer-recomendacion-control'), /return r \? controlEjecucionDe\(r\) : null;/);
  assert.match(pasoDe('leer-recomendacion-medicion'), /return r \? controlMedicionDe\(r\) : null;/);
  assert.match(pasoDe('enviar-email-codigo'), /conErrorSeguro\('enviar-email', \{ recomendacionId \}, async \(\) => ejecutarEnvioEmail\(await leerRecomendacion\(recomendacionId\)\)\)/);
  assert.match(pasoDe('contactar-socia-codigo'), /conErrorSeguro\('contactar-socia', \{ recomendacionId \}, async \(\) => ejecutarContactoSocia\(await leerRecomendacion\(recomendacionId\)\)\)/);
  assert.match(pasoDe('cobrar-${info.id}'), /intentoDeCobro\(await cobrarReciboOffSession\(/);
  assert.match(pasoDe('guardia-penalizacion-${info.id}'), /return b \? \{ mensaje: b\.mensaje \} : null;/);
  assert.match(pasoDe('medir-senal'), /construirSenalMedicion\(await leerRecomendacion\(recomendacionId\)\)/);
  // El texto de Actividad (título y nombre de la clienta) se arma dentro del paso, no fuera.
  assert.match(DECISION, /const registrarActividad = \(ok: boolean\) => \(\) =>\s*conErrorSeguro\('log-actividad'/);
  assert.doesNotMatch(DECISION, /const textoAct\b/);
  assert.match(pasoDe('log-actividad'), /registrarActividad\(resultado\.ok\)/);
  assert.match(pasoDe('log-actividad-fallo'), /registrarActividad\(resultado\.ok\)/);
  // El cierre devuelve `{ ok, noEstaba }` (sin el `motivo` de la base de datos) y la función, solo `{ ok }`.
  assert.match(DECISION, /return cierreSeguro\(t\);/);
  assert.match(DECISION, /return \{ ok: resultado\.ok \};/);
  assert.doesNotMatch(DECISION, /return resultado;/);
});

test('decision: todos los pasos que tocan datos de clientas o de la base de datos lanzan con mensaje fijo', () => {
  for (const id of [
    'crear-sesion', 'analizar-y-persistir', 'seleccionar-autonomas', 'autonomia-aprobar-${a.id}', 'mensaje-del-dia', 'cerrar-sesion',
    'enviar-email-codigo', 'contactar-socia-codigo', 'guardia-penalizacion-${info.id}', 'cobrar-${info.id}', 'marcar-ejecutada', 'marcar-fallida',
    'outcome-ejecutada', 'log-actividad', 'log-actividad-fallo', 'cobro-sin-cerrar', 'medir-senal', 'actualizar-outcome',
  ]) {
    const paso = id === 'log-actividad' || id === 'log-actividad-fallo' ? DECISION : pasoDe(id);
    assert.match(paso, /conErrorSeguro\(|registrarActividad\(/, `${id}: sin conErrorSeguro`);
  }
  // Nada de lo que se lanza lleva el mensaje de la base de datos, ni un nombre, email, teléfono o motivo.
  const todos = lanzados(DECISION);
  assert.ok(todos.length >= 10, `solo ${todos.length} throw: ¿se ha movido algo?`);
  for (const t of todos) assert.doesNotMatch(t, /\.message|\.motivo|\.nombre|\.email|\.telefono|\.titulo/, t);
  // Y el que sale de los pasos grandes va a Sentry y lanza uno fijo.
  assert.match(DECISION, /Sentry\.captureException\(err, \{ tags: \{ area: 'decision-os', paso \}, extra: ids \}\);\s*throw new Error\(mensajeDePasoFallido\(paso, ids\)\);/);
  // El mensaje del proveedor de correo ya no viaja en el resultado de ningún paso.
  assert.match(DECISION, /return \{ ok: false, codigo: 'EMAIL_RECHAZADO' \};/);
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
