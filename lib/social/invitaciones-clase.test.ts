import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claveApuntada, invitacionesVisibles, type FilaInvitacion } from './invitaciones-clase.ts';

const fila = (o: Partial<FilaInvitacion>): FilaInvitacion => ({ id: 'i', sesion_id: 's', de_socio_id: 'yo', para_socio_id: 'maria', declinada_en: null, ...o });
const amigas = new Map([['maria', 'María']]);

test('el estado sale de la reserva de la invitada; si no, del «no puedo»', () => {
  const estado = (f: FilaInvitacion, ap = new Set<string>()) => invitacionesVisibles([f], 'yo', amigas, ap)[0].estado;
  assert.equal(estado(fila({})), 'enviada');
  assert.equal(estado(fila({ declinada_en: '2026-12-14' })), 'no_puede');
  assert.equal(estado(fila({ declinada_en: '2026-12-14' }), new Set([claveApuntada('s', 'maria')])), 'apuntada');
});

test('quien ya no es amiga (o hay bloqueo) no aparece, en ningún sentido', () => {
  const filas = [fila({ para_socio_id: 'otra' }), fila({ de_socio_id: 'otra', para_socio_id: 'yo' })];
  assert.deepEqual(invitacionesVisibles(filas, 'yo', amigas, new Set()), []);
});

test('la reserva de la invitada solo se revela si comparte sus clases', async () => {
  const { readFileSync } = await import('node:fs');
  const servidor = readFileSync(new URL('./invitaciones-clase-servidor.ts', import.meta.url), 'utf8');
  assert.match(servidor, /\.eq\('amigas_ven_mis_clases', true\)/);
  assert.match(servidor, /quienesComparten\(admin, studioId, \[socioId\]\)\)\.has\(socioId\)\) return;/);
  assert.doesNotMatch(servidor, /'LISTA_ESPERA'/);
});
