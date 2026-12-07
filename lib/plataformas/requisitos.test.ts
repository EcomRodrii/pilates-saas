import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requisitosDe, tieneRequisitos, ENLACE_PARTNERS_USC } from './requisitos.ts';
import { correoRequisitosPlataforma } from '../emails/tentare/requisitos-plataforma.ts';

test('USC y Wellhub tienen requisitos; ClassPass no', () => {
  assert.ok(requisitosDe('URBAN_SPORTS_CLUB'));
  assert.ok(requisitosDe('WELLHUB'));
  assert.equal(requisitosDe('CLASSPASS'), null);
  assert.equal(tieneRequisitos('CLASSPASS'), false);
});

test('cada plataforma lleva lo que necesita, pasos numerables y un aviso', () => {
  for (const p of ['URBAN_SPORTS_CLUB', 'WELLHUB'] as const) {
    const r = requisitosDe(p)!;
    assert.equal(r.plataforma, p);
    assert.ok(r.necesitas.length >= 2, `${p}: qué necesita`);
    assert.ok(r.pasos.length >= 4, `${p}: pasos`);
    assert.ok(r.avisos.length >= 1, `${p}: avisos`);
    for (const paso of r.pasos) assert.ok(paso.texto.trim().length > 10);
  }
});

test('USC: el enlace de alta es el que dio USC y la beta dice que no se anuncie', () => {
  const r = requisitosDe('URBAN_SPORTS_CLUB')!;
  assert.equal(ENLACE_PARTNERS_USC, 'https://partners.urbansportsclub.com/');
  assert.ok(r.pasos.some(p => p.enlace?.href === ENLACE_PARTNERS_USC));
  assert.match(r.avisos.join(' '), /no la anuncies/);
  assert.match(r.pasos.map(p => p.texto).join(' '), /14 días/);
});

test('ningún texto promete coste, comisión ni plazo: no constan', () => {
  for (const p of ['URBAN_SPORTS_CLUB', 'WELLHUB'] as const) {
    const r = requisitosDe(p)!;
    const todo = [r.situacion, ...r.necesitas, ...r.pasos.map(x => x.texto), ...r.avisos].join(' ');
    assert.doesNotMatch(todo, /gratis|gratuit|comisi[oó]n|€|euros|sin coste|te pagan|paga[n]? por visita/i, p);
    assert.doesNotMatch(todo, /en \d+ (días|semanas)/i, `${p}: plazo inventado`);
  }
});

test('Wellhub dice que es un trámite con Wellhub y que no hay plazo prometido', () => {
  const r = requisitosDe('WELLHUB')!;
  assert.match(r.necesitas.join(' '), /con Wellhub, no con Tentare/);
  assert.match(r.avisos.join(' '), /No hay plazo prometido/);
  assert.match(r.pasos.map(p => p.texto).join(' '), /Request integration/);
});

test('el correo lleva todos los pasos y el aviso, con el enlace de USC escrito', () => {
  const c = correoRequisitosPlataforma({ plataforma: 'URBAN_SPORTS_CLUB', estudioNombre: 'Estudio Aurora', urlConexiones: 'https://www.tentare.app/apps/integraciones?pestana=urban-sports-club' });
  const r = requisitosDe('URBAN_SPORTS_CLUB')!;
  assert.match(c.asunto, /Urban Sports Club/);
  for (let i = 1; i <= r.pasos.length; i++) assert.ok(c.html.includes(`Paso ${i}`), `Paso ${i}`);
  assert.ok(c.html.includes(ENLACE_PARTNERS_USC));
  assert.match(c.html, /no la anuncies/);
  assert.match(c.html, /Estudio Aurora/);
});

test('el correo escapa el nombre del estudio', () => {
  const c = correoRequisitosPlataforma({ plataforma: 'WELLHUB', estudioNombre: '<script>x</script>', urlConexiones: 'https://www.tentare.app/x' });
  assert.ok(!c.html.includes('<script>x</script>'));
});
