import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planRegalable } from './reglas.ts';
import { leerSesionDeRegalo, metadataDeRegalo } from './sesion.ts';

const base = { studioId: 's1', caducidadMeses: 12, compradorNombre: 'Ana', compradorEmail: 'ana@x.es', destinatarioNombre: 'Bea Gil', destinatarioEmail: 'bea@x.es', mensaje: '' };
const cobro = (c: number) => ({ amountTotal: c, currency: 'eur', pagado: true });

test('solo se regalan bonos y clases sueltas de verdad', () => {
  assert.equal(planRegalable({ tipo: 'BONO', precio: 89.9 }), true);
  assert.equal(planRegalable({ tipo: 'PUNTUAL', precio: 18 }), true);
  for (const p of [{ tipo: 'MENSUAL', precio: 60 }, { tipo: 'BONO', precio: 0 }, { tipo: 'BONO', precio: 50, activo: false },
    { tipo: 'PUNTUAL', precio: 10, esPrueba: true }, { tipo: 'BONO', precio: 50, matricula: 20 }]) assert.equal(planRegalable(p), false);
});

test('el precio de un bono puede llevar céntimos y tiene que ser lo cobrado', () => {
  const m = metadataDeRegalo({ ...base, importeEur: 89.9, planId: 'p1', planNombre: 'Bono 5' });
  const r = leerSesionDeRegalo(m, cobro(8990));
  assert.equal(r.ok && r.datos.planId, 'p1');
  assert.equal(leerSesionDeRegalo(m, cobro(8900)).ok, false);
});

test('una tarjeta de saldo sigue siendo de euros enteros', () => {
  assert.equal(leerSesionDeRegalo(metadataDeRegalo({ ...base, importeEur: 37.5 }), cobro(3750)).ok, false);
});

test('la migración no deja las funciones nuevas al alcance del navegador y anular retira el bono', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20270101120000_regalo_bono_directo.sql', import.meta.url), 'utf8');
  for (const f of ['regalo_crear_plan', 'regalo_entregar_plan', 'regalo_usar', 'regalo_anular']) {
    assert.match(sql, new RegExp(`revoke all on function public\\.${f}\\([^)]*\\) from public, anon, authenticated`));
  }
  assert.match(sql, /update public\.suscripciones s set estado = 'CANCELADA'/);
  assert.match(sql, /es-un-bono/);
});
