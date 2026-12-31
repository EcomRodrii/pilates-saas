import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { quedaPlazaPorOfrecer } from './plaza-por-ofrecer.ts';

const AHORA = Date.parse('2026-10-13T10:00:00Z');
const espera = (ofertaExpiraEn: string | null = null) => ({ estado: 'LISTA_ESPERA' as const, ofertaExpiraEn });
const VIVA = '2026-10-13T12:00:00Z';
const CADUCADA = '2026-10-13T09:59:00Z';
const queda = (reservas: Parameters<typeof quedaPlazaPorOfrecer>[0]['reservas'], apuntadas = 5) =>
  quedaPlazaPorOfrecer({ reservas, apuntadas, aforoMaximo: 6, ahoraMs: AHORA });

test('una plaza libre y alguien en espera: se puede ofrecer', () => {
  assert.equal(queda([espera()]), true);
});

test('la plaza ya está ofrecida: no se vuelve a ofrecer, ni habiendo más gente en espera', () => {
  assert.equal(queda([espera(VIVA)]), false);
  assert.equal(queda([espera(VIVA), espera()]), false);
});

test('dos plazas libres y una ofrecida: la otra se puede dar, si queda alguien sin oferta', () => {
  assert.equal(queda([espera(VIVA), espera()], 4), true);
  assert.equal(queda([espera(VIVA)], 4), false);
});

test('se le pasó el plazo a la oferta: la plaza vuelve a poderse ofrecer', () => {
  assert.equal(queda([espera(CADUCADA)]), true);
});

test('clase llena, o nadie en espera: no hay nada que ofrecer', () => {
  assert.equal(queda([espera()], 6), false);
  assert.equal(queda([{ estado: 'CONFIRMADA', ofertaExpiraEn: null }, { estado: 'PENDIENTE_APROBACION', ofertaExpiraEn: null }]), false);
});

test('la ficha del Calendario decide con esta regla el botón y su hueco', () => {
  const pagina = readFileSync(new URL('../../app/(dashboard)/calendario/page.tsx', import.meta.url), 'utf8');
  const tiene = (patron: RegExp, que: string) => assert.ok(patron.test(pagina), que);
  tiene(/const ofrecerActual = [^\n]*vivaActual && quedaPlazaPorOfrecer\(/, 'la regla decide si se ofrece');
  tiene(/\{ofrecerActual && \(\s*<button[^\n]*tipo: 'OFRECER'/, 'el botón sale solo si queda plaza por ofrecer');
  tiene(/const hayPrincipal = [^;]*\|\| ofrecerActual\b/, 'sin botón, tampoco se abre su hueco en la ficha');
});
