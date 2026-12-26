import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { SupabaseClient } from '@supabase/supabase-js';
import { rechazoSiNoEstabaYa, YA_RESERVADA } from './ya-apuntada.ts';

const conFilas = (data: unknown[] | null, error: { message: string } | null = null) => {
  const c: Record<string, unknown> = { select: () => c, eq: () => c, in: () => c, limit: async () => ({ data, error }) };
  return { from: () => c } as unknown as SupabaseClient;
};
const p = { studioId: 'st', sesionId: 'ses', socioId: 'so' };
const rechazo = { codigo: 'sin-plan' };

test('con la clase ya reservada no se ofrece comprar: «ya estabas apuntada»', async () => {
  assert.equal(await rechazoSiNoEstabaYa(conFilas([{ id: 'r' }]), p, rechazo), YA_RESERVADA);
});

test('sin reserva, o sin poder leerla, el rechazo de siempre', async () => {
  assert.equal(await rechazoSiNoEstabaYa(conFilas([]), p, rechazo), rechazo);
  assert.equal(await rechazoSiNoEstabaYa(conFilas(null, { message: 'caída' }), p, rechazo), rechazo);
});

const fuente = readFileSync(new URL('../db/supabase-data-admin.ts', import.meta.url), 'utf8');

test('las dos salidas «sin plan» de la reserva pública miran antes si ya estaba apuntada', () => {
  const cuerpo = fuente.slice(fuente.indexOf('export async function crearReservaPublica('));
  assert.match(cuerpo.slice(0, cuerpo.indexOf('topesDeReservaTS(')), /return await rechazoSiNoEstabaYa\(/);
  assert.match(cuerpo, /includes\('SIN_ENTITLEMENT'\)\) \{[\s\S]{0,400}?return await rechazoSiNoEstabaYa\(/);
});

test('al aceptar una oferta, el máximo mensual no se cuenta como semanal', () => {
  const texto = fuente.slice(fuente.indexOf("resultado === 'LIMITE_SEMANAL' || resultado === 'LIMITE_SEMANAL_ACTIVIDAD'"));
  assert.match(texto.slice(0, 2500), /resultado === 'LIMITE_MENSUAL' && sesionId\s*\?\s*`\$\{await mensajeLimiteMensual\(/);
});
