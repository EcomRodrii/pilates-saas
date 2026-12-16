import { test } from 'node:test';
import assert from 'node:assert/strict';
import { idDeYouTube, leerEnlaceDirecto, urlReproductor } from './enlaces.ts';
import { estadoDirecto, puedeEntrarAlDirecto, puedeVerColeccion, type AlumnaParaAcceso, type ColeccionParaAcceso } from './acceso.ts';

const ID = 'dQw4w9WgXcQ';

test('reconoce las formas de enlace de YouTube y guarda solo el identificador', () => {
  for (const url of [
    `https://www.youtube.com/watch?v=${ID}`, `https://youtube.com/watch?v=${ID}&t=30s`, `https://youtu.be/${ID}?si=abc`,
    `https://www.youtube.com/shorts/${ID}`, `https://www.youtube.com/live/${ID}`, `https://www.youtube-nocookie.com/embed/${ID}`,
  ]) assert.equal(idDeYouTube(url), ID, url);
});

test('rechaza lo que solo se parece a YouTube', () => {
  for (const url of [
    `http://youtu.be/${ID}`, `https://youtube.com.example.com/watch?v=${ID}`, `https://youtube.com@example.com/watch?v=${ID}`,
    'https://youtu.be/corto', `https://www.youtube.com/channel/${ID}`, 'javascript:alert(1)', '', 'hola',
  ]) assert.equal(idDeYouTube(url), null, url);
});

test('el reproductor es siempre el de youtube-nocookie y no admite un id raro', () => {
  assert.equal(urlReproductor(ID), `https://www.youtube-nocookie.com/embed/${ID}?rel=0&playsinline=1`);
  assert.equal(urlReproductor('"><script>'), null);
});

test('un directo es de YouTube, Meet o Zoom; cualquier otro enlace no vale', () => {
  assert.equal(leerEnlaceDirecto(`https://youtube.com/live/${ID}`)?.proveedor, 'youtube');
  assert.equal(leerEnlaceDirecto('https://meet.google.com/abc-defg-hij')?.proveedor, 'meet');
  assert.equal(leerEnlaceDirecto('https://us05web.zoom.us/j/123456')?.proveedor, 'zoom');
  for (const url of ['https://evilzoom.us/j/1', 'https://zoom.us.example.com/j/1', 'https://example.com/sala', 'http://meet.google.com/abc', 'https://meet.google.com/']) {
    assert.equal(leerEnlaceDirecto(url), null, url);
  }
});

const HOY = '2026-12-09';
const alumna = (o: Partial<AlumnaParaAcceso> = {}): AlumnaParaAcceso => ({ hoy: HOY, enPausa: false, suscripciones: [], autorizada: new Set(), ...o });
const col = (o: Partial<ColeccionParaAcceso> = {}): ColeccionParaAcceso => ({ id: 'c1', publicada: true, acceso: 'PLANES', planIds: ['bono'], ...o });
const bono = { planId: 'bono', tipoPlan: 'BONO' as const, estado: 'ACTIVA', fechaFin: HOY, sesionesRestantes: 1 };
const cuota = { planId: 'mes', tipoPlan: 'MENSUAL' as const, estado: 'ACTIVA', fechaFin: null, sesionesRestantes: null };

test('con bono activo y compatible se ve; agotado, caducado, de otro plan o en pausa, no', () => {
  assert.equal(puedeVerColeccion(col(), alumna({ suscripciones: [bono] })), true);
  for (const s of [{ ...bono, sesionesRestantes: 0 }, { ...bono, fechaFin: '2026-12-08' }, { ...bono, estado: 'CANCELADA' }, { ...bono, planId: 'otro' }]) {
    assert.equal(puedeVerColeccion(col(), alumna({ suscripciones: [s] })), false, JSON.stringify(s));
  }
  assert.equal(puedeVerColeccion(col(), alumna({ suscripciones: [bono], enPausa: true })), false);
});

test('«solo con cuota» no se abre con un bono', () => {
  assert.equal(puedeVerColeccion(col({ acceso: 'CUOTA' }), alumna({ suscripciones: [bono] })), false);
  assert.equal(puedeVerColeccion(col({ acceso: 'CUOTA' }), alumna({ suscripciones: [cuota] })), true);
});

test('para todas, para personas concretas y sin publicar', () => {
  assert.equal(puedeVerColeccion(col({ acceso: 'TODAS' }), alumna()), true);
  assert.equal(puedeVerColeccion(col({ acceso: 'PERSONAS' }), alumna({ suscripciones: [cuota] })), false);
  assert.equal(puedeVerColeccion(col({ acceso: 'PERSONAS' }), alumna({ autorizada: new Set(['c1']) })), true);
  assert.equal(puedeVerColeccion(col({ acceso: 'TODAS', publicada: false }), alumna()), false);
});

const INICIO = '2026-12-09T18:00:00.000Z';
const FIN = '2026-12-09T18:50:00.000Z';

test('la ventana del directo: antes, abierto y terminado', () => {
  assert.equal(estadoDirecto(INICIO, FIN, 10, new Date('2026-12-09T17:49:59Z')), 'pronto');
  assert.equal(estadoDirecto(INICIO, FIN, 10, new Date('2026-12-09T17:50:00Z')), 'abierto');
  assert.equal(estadoDirecto(INICIO, FIN, 10, new Date('2026-12-09T18:50:00Z')), 'terminado');
});

test('el enlace del directo exige plaza confirmada y clase en pie', () => {
  const base = { estadoReserva: 'CONFIRMADA', claseCancelada: false, inicio: INICIO, fin: FIN, minutosAntes: 10, ahora: new Date('2026-12-09T18:00:00Z') };
  assert.equal(puedeEntrarAlDirecto(base), true);
  for (const estadoReserva of [null, 'LISTA_ESPERA', 'PENDIENTE_APROBACION', 'CANCELADA', 'NO_SHOW']) {
    assert.equal(puedeEntrarAlDirecto({ ...base, estadoReserva }), false, String(estadoReserva));
  }
  assert.equal(puedeEntrarAlDirecto({ ...base, claseCancelada: true }), false);
});
