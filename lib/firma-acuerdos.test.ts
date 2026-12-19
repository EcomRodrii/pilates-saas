import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarTrazo, necesitaFirma, esModoFirma, type EntradaNecesitaFirma } from './firma-acuerdos.ts';

const raya = (n = 40): [number, number][] => Array.from({ length: n }, (_, i) => [50 + i * 20, 300 + (i % 2) * 30] as [number, number]);

test('un trazo con firma de verdad se acepta y se redondea', () => {
  const r = validarTrazo([raya(), [[10.4, 20.6], [400, 80], [700, 20]]]);
  assert.equal(r.ok, true);
  if (r.ok) assert.deepEqual(r.trazo[1][0], [10, 21]);
});

test('vacío, un punto o una raya mínima no cuentan como firma', () => {
  for (const x of [undefined, null, [], [[]], [[[5, 5]]], [[[5, 5], [10, 5]]], 'firma', {}]) {
    assert.equal(validarTrazo(x).ok, false, JSON.stringify(x));
  }
});

test('fuera de la cuadrícula, no numérico o demasiado grande se rechaza', () => {
  assert.equal(validarTrazo([[[0, 0], [1001, 5]]]).ok, false);
  assert.equal(validarTrazo([[[0, 0], [-1, 5]]]).ok, false);
  assert.equal(validarTrazo([[[0, 0], ['a', 5]]]).ok, false);
  assert.equal(validarTrazo([[[0, 0], [Number.NaN, 5]]]).ok, false);
  assert.equal(validarTrazo([[[0, 0, 0], [5, 5]]]).ok, false);
  assert.equal(validarTrazo(Array.from({ length: 21 }, () => raya())).ok, false);
  assert.equal(validarTrazo([raya(801)]).ok, false);
  assert.equal(validarTrazo(Array.from({ length: 5 }, () => raya(700))).ok, false);
});

const base: EntradaNecesitaFirma = { activa: true, modo: 'una_vez', hash: 'h1', firmas: [], sesionId: 's1' };

test('apagado o sin texto, nunca se pide firma', () => {
  assert.equal(necesitaFirma({ ...base, activa: false }), false);
  assert.equal(necesitaFirma({ ...base, hash: null }), false);
});

test('«una vez»: firma una vez con el texto vigente y no vuelve a firmar', () => {
  assert.equal(necesitaFirma(base), true);
  assert.equal(necesitaFirma({ ...base, firmas: [{ texto_hash: 'h1', sesion_id: null }] }), false);
  // Firmó otra versión del texto: el estudio lo cambió, vuelve a firmar.
  assert.equal(necesitaFirma({ ...base, firmas: [{ texto_hash: 'h0', sesion_id: null }] }), true);
  // Firmó en una clase concreta con el texto vigente: vale para las demás.
  assert.equal(necesitaFirma({ ...base, firmas: [{ texto_hash: 'h1', sesion_id: 'otra' }] }), false);
});

test('«cada vez»: firma por clase', () => {
  const cada = { ...base, modo: 'cada_vez' as const };
  assert.equal(necesitaFirma(cada), true);
  assert.equal(necesitaFirma({ ...cada, firmas: [{ texto_hash: 'h1', sesion_id: 's1' }] }), false);
  assert.equal(necesitaFirma({ ...cada, firmas: [{ texto_hash: 'h1', sesion_id: 's2' }] }), true);
  assert.equal(necesitaFirma({ ...cada, firmas: [{ texto_hash: 'h0', sesion_id: 's1' }] }), true);
  assert.equal(necesitaFirma({ ...cada, sesionId: null, firmas: [{ texto_hash: 'h1', sesion_id: 's1' }] }), true);
});

test('modos válidos', () => {
  assert.equal(esModoFirma('una_vez'), true);
  assert.equal(esModoFirma('cada_vez'), true);
  assert.equal(esModoFirma('siempre'), false);
});

// ── Plantillas (fase 1) ──────────────────────────────────────────────────────
import { plantillaAplica, plantillasPendientes, pideFirmaEnCadaReserva, type PlantillaFirma } from './firma-acuerdos.ts';

const pl = (o: Partial<PlantillaFirma> = {}): PlantillaFirma => ({
  id: null, nombre: 'Acuerdos del estudio', texto: 't', hash: 'h1', modo: 'una_vez', obligatoria: true, tiposClase: null, ...o,
});
const pend = (plantillas: PlantillaFirma[], firmas: Parameters<typeof plantillasPendientes>[0]['firmas'] = [], tipoClaseId: string | null = 'reformer', sesionId: string | null = 's1') =>
  plantillasPendientes({ plantillas, firmas, sesionId, tipoClaseId });

test('plantillas: el texto histórico (sin plantilla) se comporta como siempre', () => {
  assert.equal(pend([pl()]).length, 1);
  assert.equal(pend([pl()], [{ texto_hash: 'h1', sesion_id: null }]).length, 0);
  assert.equal(pend([pl()], [{ texto_hash: 'h1', sesion_id: null, plantilla_id: null }]).length, 0);
});

test('plantillas: una firma de otra plantilla (aunque tenga el mismo hash) no vale', () => {
  const reformer = pl({ id: 'p-ref', hash: 'h1', nombre: 'Condiciones de Reformer' });
  assert.equal(pend([reformer], [{ texto_hash: 'h1', sesion_id: null, plantilla_id: null }]).length, 1);
  assert.equal(pend([reformer], [{ texto_hash: 'h1', sesion_id: null, plantilla_id: 'p-ref' }]).length, 0);
  assert.equal(pend([pl()], [{ texto_hash: 'h1', sesion_id: null, plantilla_id: 'p-ref' }]).length, 1);
});

test('plantillas: el ámbito por tipo de clase solo bloquea ese servicio', () => {
  const reformer = pl({ id: 'p-ref', hash: 'hr', tiposClase: ['reformer'] });
  assert.equal(pend([reformer], [], 'reformer').length, 1);
  assert.equal(pend([reformer], [], 'mat').length, 0);
  // Clase desconocida (p. ej. comprar un bono): un documento de un servicio no se aplica.
  assert.equal(pend([reformer], [], null).length, 0);
  assert.equal(plantillaAplica(pl(), null), true);
});

test('plantillas: la opcional nunca bloquea', () => {
  assert.equal(pend([pl({ id: 'p-op', obligatoria: false })]).length, 0);
});

test('plantillas: si cambia el texto (otro hash) se vuelve a pedir esa plantilla y solo esa', () => {
  const a = pl({ id: 'a', hash: 'a2' }), b = pl({ id: 'b', hash: 'b1' });
  const firmas = [
    { texto_hash: 'a1', sesion_id: null, plantilla_id: 'a' }, // versión anterior de A
    { texto_hash: 'b1', sesion_id: null, plantilla_id: 'b' },
  ];
  assert.deepEqual(pend([a, b], firmas).map((p) => p.id), ['a']);
});

test('plantillas: «cada vez» pide por clase y «una vez» no; el orden se conserva', () => {
  const cada = pl({ id: 'c', hash: 'hc', modo: 'cada_vez' }), una = pl({ id: 'u', hash: 'hu' });
  const f = [{ texto_hash: 'hc', sesion_id: 's1', plantilla_id: 'c' }];
  assert.deepEqual(pend([una, cada], f, 'x', 's1').map((p) => p.id), ['u']);
  assert.deepEqual(pend([una, cada], f, 'x', 's2').map((p) => p.id), ['u', 'c']);
});

test('plantillas: la tanda se frena si un documento YA aplicable pide firma en cada reserva (también con ámbito)', () => {
  const cada = pl({ id: 'c', modo: 'cada_vez', tiposClase: ['reformer'] });
  // Regresión: antes se volvía a filtrar con clase `null` y un documento por tipo nunca frenaba la tanda.
  const aplicables = [cada].filter((p) => plantillaAplica(p, 'reformer'));
  assert.equal(pideFirmaEnCadaReserva(aplicables), true);
  assert.equal(pideFirmaEnCadaReserva([cada].filter((p) => plantillaAplica(p, 'mat'))), false);
  assert.equal(pideFirmaEnCadaReserva([pl({ obligatoria: false, modo: 'cada_vez' })]), false);
  assert.equal(pideFirmaEnCadaReserva([pl({ modo: 'una_vez' })]), false);
});

test('ficha: estado de un documento para una clienta', async () => {
  const { estadoDocumentoSocia } = await import('./firma-acuerdos.ts');
  const doc = { id: 'p1', nombre: 'Reformer', texto: 't', hash: 'h2', modo: 'una_vez', obligatoria: true, tiposClase: null } as const;
  const f = (hash: string, en: string, pl: string | null) => ({ texto_hash: hash, sesion_id: null, plantilla_id: pl, firmado_en: en });
  assert.deepEqual(estadoDocumentoSocia(doc, []), { estado: 'pendiente', firmadoEn: null });
  assert.deepEqual(estadoDocumentoSocia({ ...doc, obligatoria: false }, []), { estado: 'opcional', firmadoEn: null });
  assert.deepEqual(estadoDocumentoSocia(doc, [f('h2', '2026-12-02T10:00:00Z', 'p1')]), { estado: 'firmado', firmadoEn: '2026-12-02T10:00:00Z' });
  // Firmó la versión anterior: toca firmar otra vez, y se ve cuándo firmó la vieja.
  assert.deepEqual(estadoDocumentoSocia(doc, [f('h1', '2026-12-01T10:00:00Z', 'p1')]), { estado: 'texto_nuevo', firmadoEn: '2026-12-01T10:00:00Z' });
  // La firma de otro documento (o del histórico) no cuenta para este.
  assert.deepEqual(estadoDocumentoSocia(doc, [f('h2', '2026-12-02T10:00:00Z', null), f('h2', '2026-12-02T10:00:00Z', 'p9')]), { estado: 'pendiente', firmadoEn: null });
  // Con varias firmas del vigente, la más reciente.
  assert.equal(estadoDocumentoSocia({ ...doc, modo: 'cada_vez' }, [f('h2', '2026-12-02T10:00:00Z', 'p1'), f('h2', '2026-12-05T10:00:00Z', 'p1')]).firmadoEn, '2026-12-05T10:00:00Z');
});
