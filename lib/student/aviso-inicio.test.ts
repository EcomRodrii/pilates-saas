import { test } from 'node:test';
import assert from 'node:assert/strict';
import { elegirAviso } from './aviso-inicio.ts';

const ahoraMs = Date.parse('2026-12-14T10:00:00Z');
const base = { hoy: '2026-12-14', ahoraMs, reservas: [], clasesFuturas: new Set(['c1']), hayQuePagar: false, bono: null };
const inv = [{ sesionId: 'c1', nombre: 'María', mia: false, estado: 'enviada' }];
const oferta = { claseId: 'c2', estado: 'en-espera', ofertaExpiraEn: '2026-12-14T11:00:00Z' };

test('sin nada que hacer no hay aviso', () => assert.equal(elegirAviso(base), null));

test('el orden: plaza, pago, invitación, bono', () => {
  const todo = { ...base, reservas: [oferta], hayQuePagar: true, invitaciones: inv, bono: { expiraEn: '2026-12-16', quedan: 2 } };
  assert.equal(elegirAviso(todo)?.tipo, 'plaza');
  assert.equal(elegirAviso({ ...todo, reservas: [] })?.tipo, 'pago');
  assert.equal(elegirAviso({ ...todo, reservas: [], hayQuePagar: false })?.tipo, 'invitacion');
  assert.deepEqual(elegirAviso({ ...todo, reservas: [], hayQuePagar: false, invitaciones: [] }), { tipo: 'bono', dias: 2, quedan: 2 });
});

test('no avisa de lo que ya no se puede hacer', () => {
  assert.equal(elegirAviso({ ...base, reservas: [{ ...oferta, ofertaExpiraEn: '2026-12-14T09:00:00Z' }] }), null);
  assert.equal(elegirAviso({ ...base, invitaciones: inv, clasesFuturas: new Set() }), null);
  assert.equal(elegirAviso({ ...base, invitaciones: inv, reservas: [{ claseId: 'c1', estado: 'confirmada' }] }), null);
  assert.equal(elegirAviso({ ...base, invitaciones: [{ ...inv[0], mia: true }] }), null);
  assert.equal(elegirAviso({ ...base, bono: { expiraEn: '2026-12-30', quedan: 2 } }), null);
  assert.equal(elegirAviso({ ...base, bono: { expiraEn: '2026-12-13', quedan: 2 } }), null);
});
