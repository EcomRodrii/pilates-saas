import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { registrarFirmaEnRecepcion } from './firma-acuerdos-admin.ts';

// Firma en recepción: reglas de la función que escribe la prueba, con un cliente falso (datos ficticios, sin base).
const HASH = 'a'.repeat(64);
// Un trazo con recorrido y anchura suficientes (la escala del lienzo es 0-1000).
const TRAZO = [[[100, 500], [300, 300], [500, 600], [700, 350], [900, 550]]];

type Tablas = {
  studios?: Record<string, unknown> | null;
  plantillas?: Record<string, unknown>[];
  firmas?: Record<string, unknown>[];
  errorInsert?: { code: string } | null;
};

function admin(t: Tablas) {
  const inserciones: Record<string, unknown>[] = [];
  const constructor = (tabla: string) => {
    const resultado = () => {
      if (tabla === 'studios') return { data: t.studios ?? null, error: null };
      if (tabla === 'plantillas_acuerdos') return { data: t.plantillas ?? [], error: null };
      return { data: t.firmas ?? [], error: null };
    };
    const b: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'in', 'order', 'limit', 'is']) b[m] = () => b;
    b.maybeSingle = async () => resultado();
    b.insert = async (fila: Record<string, unknown>) => { inserciones.push(fila); return { error: t.errorInsert ?? null }; };
    b.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(resultado()).then(ok, ko);
    return b;
  };
  return { cliente: { from: constructor } as unknown as SupabaseClient, inserciones };
}

const plantilla = (extra: Record<string, unknown> = {}) => ({
  id: 'pl-1', nombre: 'Normas', texto: 'Texto ficticio', hash: HASH, modo: 'una_vez', obligatoria: true, tipos_clase_ids: null, ...extra,
});
const req = () => new Request('https://x.test/api', { headers: { 'user-agent': 'UA-ficticio', 'x-forwarded-for': '203.0.113.7' } });
const base = { studioId: 'st-1', socioId: 'so-1', plantillaId: 'pl-1', trazo: TRAZO, hashVisto: HASH, actorUid: 'u-equipo' };

test('firma válida: guarda origen recepción y la cuenta del equipo, y ata la firma al documento', async () => {
  const { cliente, inserciones } = admin({ plantillas: [plantilla()] });
  assert.deepEqual(await registrarFirmaEnRecepcion(cliente, req(), base), { ok: true });
  assert.equal(inserciones.length, 1);
  assert.equal(inserciones[0].origen, 'recepcion');
  assert.equal(inserciones[0].registrada_por, 'u-equipo');
  assert.equal(inserciones[0].plantilla_id, 'pl-1');
  assert.equal(inserciones[0].texto_hash, HASH);
  assert.equal(inserciones[0].sesion_id, null);
});

test('ya firmado: 409 y no se duplica la prueba', async () => {
  const { cliente, inserciones } = admin({ plantillas: [plantilla()], firmas: [{ texto_hash: HASH, sesion_id: null, plantilla_id: 'pl-1' }] });
  const r = await registrarFirmaEnRecepcion(cliente, req(), base);
  assert.ok(!r.ok && r.status === 409);
  assert.equal(inserciones.length, 0);
});

test('el texto cambió mientras firmaba: 409 y nada guardado', async () => {
  const { cliente, inserciones } = admin({ plantillas: [plantilla()] });
  const r = await registrarFirmaEnRecepcion(cliente, req(), { ...base, hashVisto: 'b'.repeat(64) });
  assert.ok(!r.ok && r.status === 409);
  assert.equal(inserciones.length, 0);
});

test('documento que se firma en cada reserva: 400, no se firma en recepción', async () => {
  const { cliente, inserciones } = admin({ plantillas: [plantilla({ modo: 'cada_vez' })] });
  const r = await registrarFirmaEnRecepcion(cliente, req(), base);
  assert.ok(!r.ok && r.status === 400);
  assert.equal(inserciones.length, 0);
});

test('documento inactivo o de otro estudio (no aparece en su lista): 409', async () => {
  const { cliente, inserciones } = admin({ plantillas: [] });
  const r = await registrarFirmaEnRecepcion(cliente, req(), base);
  assert.ok(!r.ok && r.status === 409);
  assert.equal(inserciones.length, 0);
});

test('trazo vacío o corrupto: 400 y nada guardado', async () => {
  for (const trazo of ['', null, undefined, 123, 'no es un trazo', [], [[[5, 5], [6, 6]]]]) {
    const { cliente, inserciones } = admin({ plantillas: [plantilla()] });
    const r = await registrarFirmaEnRecepcion(cliente, req(), { ...base, trazo });
    assert.ok(!r.ok && r.status === 400, `trazo ${String(trazo)}`);
    assert.equal(inserciones.length, 0);
  }
});

test('sin las columnas nuevas (código antes que migración): 503 y no guarda', async () => {
  const { cliente } = admin({ plantillas: [plantilla()], errorInsert: { code: '42703' } });
  const r = await registrarFirmaEnRecepcion(cliente, req(), base);
  assert.ok(!r.ok && r.status === 503);
});

test('otro error al guardar se propaga: nunca se da por firmada', async () => {
  const { cliente } = admin({ plantillas: [plantilla()], errorInsert: { code: '23503' } });
  await assert.rejects(() => registrarFirmaEnRecepcion(cliente, req(), base));
});
