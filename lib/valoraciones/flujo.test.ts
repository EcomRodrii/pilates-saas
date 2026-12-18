import test from 'node:test';
import assert from 'node:assert/strict';
import { datosPendiente, marcarYPreparar, retomable } from './flujo.ts';

// Una clase ficticia con su marca `valoracion_pedida_en`.
function clase() {
  const s = { marca: null as string | null, enviados: 0 };
  const correr = (fallos: { leer?: boolean; preparar?: boolean } = {}) => marcarYPreparar({
    leer: async () => { if (fallos.leer) throw new Error('timeout al leer'); return true; },
    marcar: async () => { if (s.marca) return false; s.marca = 'ahora'; return true; },
    liberar: async () => { s.marca = null; },
    preparar: async () => { if (fallos.preparar) throw new Error('timeout al preparar'); s.enviados++; return 'ok'; },
  });
  return { s, correr };
}

test('fallo transitorio al leer: la clase no se marca y el reintento avisa', async () => {
  const { s, correr } = clase();
  await assert.rejects(() => correr({ leer: true }), /leer/);
  assert.equal(s.marca, null);
  assert.equal(await correr(), 'ok');
  assert.equal(s.enviados, 1);
});

test('fallo transitorio después de marcar: se libera, el reintento la recupera y no avisa dos veces', async () => {
  const { s, correr } = clase();
  await assert.rejects(() => correr({ preparar: true }), /preparar/);
  assert.equal(s.marca, null);
  assert.equal(await correr(), 'ok');
  assert.equal(await correr(), null);
  assert.equal(s.enviados, 1);
});

test('al reintentar solo se retoma lo que creó el barrido para esa clase y sigue pendiente', () => {
  const base = { estado: 'PENDIENTE', canal: 'CORREO', sesionId: 's1' };
  assert.equal(retomable(base, 's1'), true);
  assert.equal(retomable({ ...base, canal: 'APP' }, 's1'), false);
  assert.equal(retomable({ ...base, estado: 'VALORADA' }, 's1'), false);
  assert.equal(retomable({ ...base, estado: 'DESCARTADA' }, 's1'), false);
  assert.equal(retomable(base, 's2'), false);
  assert.equal(retomable(null, 's1'), false);
});

test('lo que recibe la app dice si «Ahora no» se puede guardar, con y sin el esquema', () => {
  const p = { sesionId: 's1', fin: '2026-01-01T10:00:00Z', clase: 'Mat', instructora: null };
  assert.equal(datosPendiente({ ...p, conEsquema: true }).descartable, true);
  assert.equal(datosPendiente({ ...p, conEsquema: false }).descartable, false);
});
