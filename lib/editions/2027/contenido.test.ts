import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { CAPITULOS_2027, CORRECCIONES_2027, novedadesQueYaEstan, todasLasNovedades } from './contenido.ts';
import { ESCENAS_2027 } from './escenas.ts';
import { PREGUNTAS_2027 } from './preguntas.ts';
import { filaDe, pasa, type Filtro } from './etiquetas.ts';
import { ARTICULOS } from '../../ayuda/registro.ts';

const novedades = todasLasNovedades();

test('8 capítulos, y cada ancla es única en la página (escenas, capítulos y novedades)', () => {
  assert.equal(CAPITULOS_2027.length, 8);
  const anclas = [...ESCENAS_2027.map((e) => e.id), ...CAPITULOS_2027.map((c) => c.id), ...novedades.map((n) => n.id), 'portada', 'prologo', 'indice', 'correcciones'];
  assert.deepEqual(anclas.filter((a, i) => anclas.indexOf(a) !== i), []);
});

test('cada escena enlaza a novedades que existen y que ya están', () => {
  const vivas = new Set(novedadesQueYaEstan().map((n) => n.id));
  for (const e of ESCENAS_2027) {
    assert.ok(e.novedades.length >= 2, e.id);
    for (const id of e.novedades) assert.ok(vivas.has(id), `${e.id} → ${id}`);
  }
});

test('las guías enlazadas existen y están publicadas', () => {
  for (const n of novedades.filter((x) => x.ayuda)) {
    const [categoria, slug] = n.ayuda!.split('/');
    const a = ARTICULOS.find((x) => x.categoria === categoria && x.slug === slug);
    assert.ok(a, `${n.id} → /ayuda/${n.ayuda}`);
    assert.notEqual(a.estado, 'proximamente', n.ayuda);
  }
});

test('«Abrir en tu panel» lleva a una pantalla que existe', () => {
  for (const n of novedades.filter((x) => x.accion)) {
    const ruta = n.accion!.split('?')[0];
    assert.ok(existsSync(`app/(dashboard)${ruta}/page.tsx`), `${n.id} → ${ruta}`);
  }
});

test('«Próximamente» no se cuenta ni encabeza un capítulo', () => {
  assert.equal(novedadesQueYaEstan().length, novedades.length - novedades.filter((n) => n.disponibilidad.tipo === 'proximamente').length);
  for (const c of CAPITULOS_2027) for (const n of c.lanzamientos) assert.ok(['todos', 'app-store', 'activa'].includes(n.disponibilidad.tipo), n.id);
});

test('lo que hay que encender dice dónde, y cada novedad dice en qué dispositivo y de dónde sale', () => {
  for (const n of novedades) {
    if ('donde' in n.disponibilidad) assert.ok(n.disponibilidad.donde.length > 3, n.id);
    assert.ok(n.en.length > 0, n.id);
    assert.ok(n.fuente.length > 3, n.id);
  }
});

test('las preguntas dicen lo mismo que las fichas: total, planes y lo que no está', () => {
  const de = (q: RegExp) => PREGUNTAS_2027.find((p) => q.test(p.q))!.a;
  assert.match(de(/Qué es/), new RegExp(`\\b${novedadesQueYaEstan().length} novedades\\b.*\\b${CAPITULOS_2027.length} capítulos`));
  // Lo que depende del plan: si se suma otra novedad con `plan`, hay que contarla en la respuesta.
  assert.deepEqual(novedades.filter((n) => n.plan).map((n) => n.id), ['rendimiento', 'campanas-y-autopilot', 'tenti-en-inicio']);
  const estado = (nombre: RegExp) => novedades.find((n) => nombre.test(n.titulo))!.disponibilidad.tipo;
  assert.equal(estado(/Wellhub/), 'proximamente');
  assert.equal(estado(/Urban Sports Club/), 'beta');
  assert.match(de(/no está todavía/), /Wellhub.*Urban Sports Club.*beta.*no está en el App Store/);
});

test('no se anuncia lo que está apagado, congelado o sin publicar', () => {
  const texto = JSON.stringify([novedades.map(({ fuente: _f, ...n }) => n), CORRECCIONES_2027, ESCENAS_2027, PREGUNTAS_2027]);
  for (const no of [/reserva\w* por whatsapp/i, /tentare payments/i, /network/i, /kiosko/i, /editor de (tu|la) página/i, /wallet/i]) assert.doesNotMatch(texto, no);
  // Tentare Manager solo se cuenta como lo que es: una web para el móvil.
  assert.match(novedades.find((n) => n.id === 'tentare-manager')!.nota!, /no está en el App Store/);
});

test('las correcciones van aparte, de la más reciente a la más antigua y dentro del periodo de la edición', () => {
  const fechas = CORRECCIONES_2027.map((c) => c.fecha);
  assert.deepEqual(fechas, [...fechas].sort().reverse());
  for (const f of fechas) assert.ok(f >= '2026-11-23' && f <= '2026-12-31', f);
});

test('el índice busca sin tildes y filtra por estado, sitio, tipo y plan', () => {
  const filas = CAPITULOS_2027.flatMap((c) => [...c.lanzamientos.map((n) => filaDe(n, 'lanzamiento')), ...c.ademas.map((n) => filaDe(n, 'mejora'))]);
  const todo: Filtro = { texto: '', estado: 'todos', en: 'todos', tipo: 'todos', plan: false };
  const ids = (q: Partial<Filtro>) => filas.filter((f) => pasa(f, { ...todo, ...q })).map((f) => f.id);
  assert.equal(ids({}).length, novedades.length);
  assert.ok(ids({ texto: 'PAGINA tu' }).includes('pagina-de-reservas-a-tu-manera'));
  assert.deepEqual(ids({ estado: 'beta' }), ['urban-sports-club']);
  assert.deepEqual(ids({ estado: 'proximamente' }), ['wellhub']);
  assert.deepEqual(ids({ plan: true }), ['rendimiento', 'campanas-y-autopilot', 'tenti-en-inicio']);
  assert.ok(ids({ en: 'widget', tipo: 'mejora' }).includes('mapa-al-reservar'));
  assert.deepEqual(ids({ texto: 'zzz' }), []);
});
