import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { claveIdempotenciaConfirmacion, confirmacionActiva, construirConfirmacion, proveedorResend, proveedorSimulado } from './confirmacion.ts';

// ROOM 58 — confirmación por correo de la aceptación del acuerdo: ENSAYO TÉCNICO con proveedor simulado. Nada sale de
// la máquina. No hay texto jurídico ni versión publicada: el correo solo recoge hechos del registro.
const datos = {
  aceptacionId: 'dpa-1234', version: 'ENSAYO-1', versionHash: 'a'.repeat(64), aceptadaEn: '2026-12-18T10:30:00Z',
  estudio: { razonSocial: 'Estudio Ficticio SL', nif: 'B00000000' }, urlPanel: 'https://panel.invalid/configuracion/proteccion-datos',
};

test('el correo identifica versión, fecha (hora de Madrid) y estudio, y remite al justificante sin adjuntar nada', () => {
  const { subject, html, text } = construirConfirmacion(datos);
  for (const t of [subject, html, text]) assert.ok(t.includes('ENSAYO-1'), 'versión');
  for (const t of [html, text]) {
    assert.ok(t.includes('Estudio Ficticio SL') && t.includes('B00000000'), 'estudio');
    assert.ok(t.includes('dpa-1234'), 'referencia del registro');
    assert.ok(t.includes('a'.repeat(64)), 'huella de la versión');
    assert.ok(t.includes(datos.urlPanel), 'enlace al justificante del panel');
    assert.match(t, /18 de diciembre de 2026/, 'fecha en castellano');
    assert.match(t, /11:30/, 'hora de Madrid (UTC+1 en diciembre), no la UTC');
  }
});

test('el correo no lleva mandatos, datos de clientas, IP ni user-agent, y no afirma validez jurídica', () => {
  const { html, text } = construirConfirmacion(datos);
  for (const t of [html, text]) {
    assert.doesNotMatch(t, /mandato|sepa|iban|socia|clienta|alumna|user-agent|huella de ip|firmado|válid|vinculante|cualificad/i);
  }
});

test('el envío está apagado por defecto y solo se enciende expresamente', () => {
  assert.equal(confirmacionActiva({}), false);
  assert.equal(confirmacionActiva({ DPA_CONFIRMACION_CORREO: 'true' }), false);
  assert.equal(confirmacionActiva({ DPA_CONFIRMACION_CORREO: 'activa' }), true);
  assert.equal(claveIdempotenciaConfirmacion('dpa-1'), claveIdempotenciaConfirmacion('dpa-1'));
});

test('proveedor simulado: la misma clave devuelve el mismo id sin un segundo mensaje, y puede fallar a propósito', async () => {
  const p = proveedorSimulado({ fallarLasPrimeras: 1 });
  const m = { to: 'a@ensayo.invalid', subject: 's', html: 'h', text: 't', idempotencyKey: 'k' };
  assert.equal((await p.enviar(m)).ok, false);
  const a = await p.enviar(m), b = await p.enviar(m);
  assert.deepEqual([a.ok, b.ok, a.id === b.id], [true, true, true]);
  assert.equal(p.enviados.length, 1);
  assert.equal(p.llamadas, 3);
});

test('el proveedor real no envía sin clave ni a direcciones reservadas (no sale nada a la red)', async () => {
  const m = { to: 'a@ensayo.invalid', subject: 's', html: 'h', text: 't', idempotencyKey: 'k' };
  assert.equal((await proveedorResend({}).enviar(m)).ok, false);
  assert.equal((await proveedorResend({ RESEND_API_KEY: 're_XXXX' }).enviar(m)).ok, false);
  const reservada = await proveedorResend({ RESEND_API_KEY: 're_clave_de_ensayo' }).enviar(m);
  assert.deepEqual([reservada.ok, reservada.error], [false, 'dirección de ejemplo, no real']);
});

test('contrato: solo lee tablas dpa_*, no toca mandatos ni socias, y la ruta lo llama sin que un fallo deshaga la aceptación', () => {
  const raiz = join(import.meta.dirname, '..', '..');
  const srv = readFileSync(join(raiz, 'lib/dpa/confirmacion-servidor.ts'), 'utf8');
  const tablas = [...srv.matchAll(/\.from\('([a-z_]+)'\)/g)].map(m => m[1]);
  assert.deepEqual([...new Set(tablas)].sort(), ['dpa_aceptaciones', 'dpa_confirmaciones', 'dpa_versiones']);
  const codigo = readFileSync(join(raiz, 'lib/dpa/confirmacion.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(codigo, /mandatos|socios|\biban\b/i);
  const ruta = readFileSync(join(raiz, 'app/api/estudio/dpa/route.ts'), 'utf8');
  assert.match(ruta, /confirmarAceptacion\([\s\S]*?\}\)\.catch\(\(\) => null\)/, 'un fallo del correo no deshace la aceptación');
  assert.match(ruta, /activa: confirmacionActiva\(process\.env\)/);
});
