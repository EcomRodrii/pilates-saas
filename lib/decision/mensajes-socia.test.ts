import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mensajeParaSocia, enlaceWhatsApp, telefonoE164 } from './mensajes-socia.ts';

test('mensajeParaSocia: RECUPERAR_SOCIA usa el nombre y el estudio, tono para el CLIENTE', () => {
  const m = mensajeParaSocia('RECUPERAR_SOCIA', { nombre: 'Marta' }, 'Pilates Boutique');
  assert.ok(m);
  assert.match(m!.cuerpo, /Marta/);
  assert.match(m!.cuerpo, /Pilates Boutique/);
  // No debe filtrar la jerga orientada al propietario.
  assert.doesNotMatch(m!.cuerpo, /yo le|lleva \d+ días sin aparecer/i);
});

test('mensajeParaSocia: cubre lead, prueba y cobro pendiente', () => {
  assert.ok(mensajeParaSocia('CONTACTAR_LEAD', { nombre: 'Ana' }, 'X'));
  assert.ok(mensajeParaSocia('CONVERTIR_PRUEBA', { nombre: 'Ana' }, 'X'));
  const cobro = mensajeParaSocia('COBRAR_PENDIENTE', { nombre: 'Ana', total: 60 }, 'X');
  assert.match(cobro!.cuerpo, /60€/);
});

test('mensajeParaSocia: tipos sin contacto (FUSIONAR_SESIONES) o sin nombre → null', () => {
  assert.equal(mensajeParaSocia('FUSIONAR_SESIONES', { ocupacionMediaPct: 40 }, 'X'), null);
  assert.equal(mensajeParaSocia('RECUPERAR_SOCIA', {}, 'X'), null);
});

test('enlaceWhatsApp: móvil español sin prefijo → +34, texto url-encoded', () => {
  const href = enlaceWhatsApp('612 34 56 78', 'Hola Marta');
  assert.equal(href, 'https://wa.me/34612345678?text=Hola%20Marta');
});

test('enlaceWhatsApp: respeta prefijo internacional existente; sin teléfono → null', () => {
  assert.equal(enlaceWhatsApp('+44 7700 900000', 'x'), 'https://wa.me/447700900000?text=x');
  assert.equal(enlaceWhatsApp(null, 'x'), null);
  assert.equal(enlaceWhatsApp('', 'x'), null);
});

test('telefonoE164: normaliza a E.164 (móvil ES → +34, respeta intl y 00)', () => {
  assert.equal(telefonoE164('612 34 56 78'), '+34612345678');   // móvil ES sin prefijo
  assert.equal(telefonoE164('+44 7700 900000'), '+447700900000'); // intl con +
  assert.equal(telefonoE164('0034 612345678'), '+34612345678');   // prefijo 00 internacional
  assert.equal(telefonoE164('34612345678'), '+34612345678');      // ya con 34, sin +
  assert.equal(telefonoE164(null), null);
  assert.equal(telefonoE164('sin numero'), null);
});

test('mensajeParaSocia: CONGELAR_MEMBRESIA propone la pausa al cliente', () => {
  const m = mensajeParaSocia('CONGELAR_MEMBRESIA', { nombre: 'Lucía' }, 'Pilates Boutique');
  assert.ok(m);
  assert.match(m!.cuerpo, /Lucía/);
  assert.match(m!.cuerpo, /congel|pausa/i);
});

// ENVIAR_REACTIVACION es el tipo con más autonomía (2) + acción ENVIAR_EMAIL:
// el primero que el piloto automático manda solo. Sin este caso devolvía null y
// el ejecutor acababa mandando a la socia el texto del PROPIETARIO.
test('mensajeParaSocia: ENVIAR_REACTIVACION habla al cliente, no del propietario', () => {
  const m = mensajeParaSocia('ENVIAR_REACTIVACION', { nombre: 'Marta', descuentoPct: 15 }, 'Pilates Boutique');
  assert.ok(m, 'debe existir mensaje para ENVIAR_REACTIVACION');
  assert.match(m!.asunto, /Marta/);
  // Se dirige a ELLA (tuteo), nunca en tercera persona sobre ella.
  assert.match(m!.cuerpo, /¡Hola Marta!/);
  assert.doesNotMatch(m!.cuerpo, /le ofrecemos|a Marta\?/i);
  // El descuento sale de datosUsados.
  assert.match(m!.cuerpo, /15%/);
});

test('mensajeParaSocia: ENVIAR_REACTIVACION sin descuento no lo menciona', () => {
  const m = mensajeParaSocia('ENVIAR_REACTIVACION', { nombre: 'Marta' }, 'Pilates Boutique');
  assert.ok(m);
  assert.doesNotMatch(m!.cuerpo, /descuento|%/);
});

// ── PROPONER_RENOVACION_BONO: dos reglas, un `tipo`, dos mensajes ───────────
// F1 y F3 comparten tipo y dedupeKey a propósito, pero cuentan lo contrario.
// Antes las dos mandaban el texto de F1, así que a una socia con 4 clases sin
// tocar se le decía que se le estaba acabando el bono y se le pedía dinero.

test('bono que CADUCA con sesiones sin usar (F3): habla del tiempo, no de renovar', () => {
  const m = mensajeParaSocia('PROPONER_RENOVACION_BONO',
    { nombre: 'Carmen', sesionesRestantes: 4, diasParaCaducar: 20 }, 'Pilates Boutique');
  assert.ok(m);
  assert.match(m!.cuerpo, /4 clases/);
  assert.match(m!.cuerpo, /en 20 días/);
  // Lo que NO puede decir: que se le acaban las clases, ni pedirle otro bono.
  assert.doesNotMatch(m!.cuerpo, /se te está acabando|te preparo uno nuevo/i);
  assert.doesNotMatch(m!.asunto, /renovamos/i);
});

test('bono AGOTADO (F1): sigue proponiendo renovar', () => {
  const m = mensajeParaSocia('PROPONER_RENOVACION_BONO',
    { nombre: 'Isabel', sesionesRestantes: 1 }, 'X');
  assert.match(m!.asunto, /Renovamos/i);
  assert.match(m!.cuerpo, /se te está acabando/i);
});

test('F1 manda aunque llegue diasParaCaducar: con 1 sesión lo urgente es que se acaba', () => {
  const m = mensajeParaSocia('PROPONER_RENOVACION_BONO',
    { nombre: 'Ana', sesionesRestantes: 1, diasParaCaducar: 5 }, 'X');
  assert.match(m!.cuerpo, /se te está acabando/i);
});

test('caduca hoy o mañana: se dice así, no "en 0 días"', () => {
  const hoy = mensajeParaSocia('PROPONER_RENOVACION_BONO', { nombre: 'Ana', sesionesRestantes: 3, diasParaCaducar: 0 }, 'X');
  assert.match(hoy!.cuerpo, /caduca hoy/);
  const manana = mensajeParaSocia('PROPONER_RENOVACION_BONO', { nombre: 'Ana', sesionesRestantes: 3, diasParaCaducar: 1 }, 'X');
  assert.match(manana!.cuerpo, /caduca mañana/);
  assert.doesNotMatch(`${hoy!.cuerpo}${manana!.cuerpo}`, /en 0 días|en 1 días/);
});

// ── Comercial o aviso de servicio (decisión del fundador, 13-oct-2026) ──────
// Comercial = la invita a comprar o a volver: solo con su consentimiento de
// novedades y con enlace de baja. Servicio = algo que ya tiene. Va por MENSAJE,
// no por tipo: F1 y F3 comparten `PROPONER_RENOVACION_BONO` y son cada cosa.
const CLASES: Array<[string, Record<string, string | number | boolean>, boolean, string]> = [
  ['RECUPERAR_SOCIA', { nombre: 'Ana' }, true, '«Te echamos de menos», también con la cuota activa'],
  ['ENVIAR_REACTIVACION', { nombre: 'Ana', descuentoPct: 15 }, true, 'una oferta con descuento'],
  ['CONTACTAR_LEAD', { nombre: 'Ana' }, true, 'una interesada: no es cliente'],
  ['CONVERTIR_PRUEBA', { nombre: 'Ana' }, true, 'tras la clase de prueba'],
  ['PROPONER_RENOVACION_BONO', { nombre: 'Ana', sesionesRestantes: 1 }, true, 'F1: «¿Renovamos tu bono?»'],
  ['PROPONER_RENOVACION_BONO', { nombre: 'Ana', sesionesRestantes: 4, diasParaCaducar: 10 }, false, 'F3: clases ya pagadas que caducan'],
  ['CONGELAR_MEMBRESIA', { nombre: 'Ana' }, false, 'pausar su cuota le ahorra dinero, no le vende nada'],
  ['COBRAR_PENDIENTE', { nombre: 'Ana', total: 60 }, false, 'una deuda'],
];
for (const [tipo, datos, comercial, porQue] of CLASES) {
  test(`mensajeParaSocia: ${tipo} es ${comercial ? 'comercial' : 'aviso de servicio'} (${porQue})`, () => {
    assert.equal(mensajeParaSocia(tipo, datos, 'X')?.comercial, comercial);
  });
}

test('mensajeParaSocia: todo mensaje dice si es comercial (un tipo nuevo no se cuela sin clase)', () => {
  const src = readFileSync(join(import.meta.dirname, 'mensajes-socia.ts'), 'utf8');
  const funcion = src.slice(src.indexOf('export function mensajeParaSocia('), src.indexOf('export function telefonoE164('));
  const devoluciones = [...funcion.matchAll(/return \{/g)].length;
  const conClase = [...funcion.matchAll(/return \{\s*comercial: (true|false),/g)].length;
  assert.ok(devoluciones >= 8);
  assert.equal(conClase, devoluciones, 'un `return {` de mensajeParaSocia sin `comercial` delante');
});

test('enlaceWhatsApp sin texto: abre el chat sin mensaje (oferta a quien no ha aceptado recibirlas)', () => {
  assert.equal(enlaceWhatsApp('612 34 56 78', ''), 'https://wa.me/34612345678');
});
