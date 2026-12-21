import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// AUT-C / AUT-4 / AUT-6. Guardianes de estructura: los motores de envío viven
// detrás de Inngest y de Resend, así que lo que se ata aquí es que el cableado
// no desaparezca.

const AUTO = readFileSync(new URL('./automatizaciones.ts', import.meta.url), 'utf8');
const CAMPANAS = readFileSync(new URL('./campanas.ts', import.meta.url), 'utf8');

test('AUT-C: ningún log se escribe con un await a pelo, que traga el fallo', () => {
  assert.equal(
    AUTO.split('await dbUpsertAutomationLog(').length - 1, 1,
    'solo `guardarLogOFallar` puede llamar a dbUpsertAutomationLog: si el log no se guarda, el motor tiene que lanzar',
  );
  assert.equal(AUTO.split('await guardarLogOFallar(log)').length - 1, 2, 'los dos motores (clásico y marketing) lo usan');
  assert.match(AUTO, /if \(!r\.ok\) \{[\s\S]*?throw new Error/);
});

test('AUT-4: los dos motores de automatización cortan el correo comercial a un buzón roto ANTES de redactarlo', () => {
  const clasico = AUTO.indexOf('c.comercial && opts.emailsRotos?.has(');
  const mkt = AUTO.indexOf('opts.emailsRotos?.has(normalizarEmail(c.socio.email))', clasico + 10);
  assert.ok(clasico > 0 && mkt > clasico, 'falta el corte en uno de los dos motores');
  assert.ok(AUTO.indexOf('correoAutomatizacion({', clasico) > clasico, 'el corte va antes de construir el correo (clásico)');
  assert.ok(AUTO.indexOf('correoAutomatizacion({', mkt) > mkt, 'el corte va antes de construir el correo (marketing)');
});

test('AUT-4: «Ejecutar ahora» corta lo mismo que el cron: le pasa los buzones rotos a procesarCandidato', () => {
  const RUN = readFileSync(new URL('../../app/api/automatizaciones/run/route.ts', import.meta.url), 'utf8');
  assert.match(RUN, /rebotesDeEmails\(admin, candidatos\.filter\(c => c\.comercial\)/);
  assert.match(RUN, /procesarCandidato\(c, \{[^}]*emailsRotos \}\)/);
});

test('AU-12: «Ejecutar ahora» también cuenta solo lo EJECUTADO', () => {
  const RUN = readFileSync(new URL('../../app/api/automatizaciones/run/route.ts', import.meta.url), 'utf8');
  const i = RUN.indexOf('firedPorRegla.set(');
  assert.ok(i > 0);
  assert.match(RUN.slice(i - 90, i), /if \(log\.resultado === 'EJECUTADO'\)/);
});

test('AUT-4: el aviso de servicio NO se corta por un rebote', () => {
  assert.match(AUTO, /c\.comercial && opts\.emailsRotos/, 'el motor clásico solo corta lo comercial');
});

test('AUT-4: las campañas por email excluyen los buzones rotos como a las sin consentimiento', () => {
  assert.ok(CAMPANAS.includes("step.run('seleccion-destinatarias-ids'") && CAMPANAS.includes('idsConEmailRoto(l)'));
  assert.match(CAMPANAS, /filtrarPorConsentimientoMarketing\(\[\.\.\.socias\], consentimientos, textoVigente\)/);
  // El orden (rotos fuera ANTES del consentimiento) lo fija el módulo, y lo prueba campana-seleccion.test.ts.
  const m = readFileSync(new URL('../marketing/campana-seleccion.ts', import.meta.url), 'utf8');
  assert.ok(m.indexOf('porCanal.filter(s => !rotos.has') < m.indexOf('d.filtrarConsentimiento(sinRotos'));
});

test('AUT-6: el id de Resend se guarda en el log de los dos motores', () => {
  assert.equal(AUTO.split('proveedorId: r.id ?? null').length - 1, 2);
});

test('AU-12: el contador «Ejecutada N veces» solo cuenta lo EJECUTADO, no los candidatos ni los fallidos', () => {
  // La cuenta vive en el módulo puro de lotes (el bucle ya no está en el handler).
  const LOTES = readFileSync(new URL('./lotes-automatizaciones.ts', import.meta.url), 'utf8');
  const clasico = LOTES.indexOf('sumar(acc.firedPorRegla');
  const mkt = LOTES.indexOf('sumar(acc.firedPorAuto');
  assert.ok(clasico > 0 && mkt > 0);
  assert.match(LOTES.slice(clasico - 60, clasico), /if \(resultado === 'EJECUTADO'\)/);
  assert.match(LOTES.slice(mkt - 80, mkt), /if \(resultado === 'EJECUTADO'\)/);
  // El handler no suma por su cuenta: delega en las dos funciones puras.
  assert.match(AUTO, /anotarClasico\(out,/);
  assert.match(AUTO, /anotarMkt\(out,/);
  assert.doesNotMatch(AUTO, /firedPorRegla\.set\(|firedPorAuto\.set\(/);
});
