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
