import test from 'node:test';
import assert from 'node:assert/strict';
import { planLimpiezaHuerfanas } from './carpetas-huerfanas-r2.ts';
import { PROYECTO_PRODUCCION } from './fuente-estudios.ts';
import { inventarioABorrar, huellaBorrado, confirmacionDe, motivosParaAbortar } from './borrado-huerfanas-r2.ts';

const AHORA = new Date('2026-12-21T12:00:00Z');
const ms = (d: string) => Date.parse(d);
const k = (estudio: string, fecha: string, n = 'a') => `backups/${estudio}/bak-${ms(fecha)}-${n}.json`;
const VIVOS = ['vivo'];
const FUENTE = { ids: VIVOS, generadoEn: '2026-12-21T10:00:00Z', proyecto: PROYECTO_PRODUCCION, total: 1 };
const B = 'cuenta.eu.r2.cloudflarestorage.com/ue';

function estado(claves: string[], fuente = FUENTE, etiqueta = B) {
  const plan = planLimpiezaHuerfanas(claves, fuente.ids, []);
  const inv = inventarioABorrar(plan, [{ etiqueta, claves }]);
  return { plan, inv, huella: huellaBorrado(inv, fuente) };
}
const base = [k('vivo', '2026-12-01'), k('m1', '2026-08-01'), k('m2', '2026-08-02')];

test('mismo total con IDs distintos → huella distinta y la confirmación vieja se rechaza', () => {
  const revisado = estado([...base]);
  const ahora = estado([k('vivo', '2026-12-01'), k('m1', '2026-08-01'), k('m3', '2026-08-02')]); // 2 huérfanas otra vez, m2→m3
  assert.equal(revisado.plan.huerfanas.length, ahora.plan.huerfanas.length);
  assert.notEqual(revisado.huella, ahora.huella);
  const m = motivosParaAbortar({ plan: ahora.plan, fuente: FUENTE, ahora: AHORA, confirmoOperador: confirmacionDe(revisado.huella), huellaActual: ahora.huella });
  assert.ok(m.some(x => /no coincide/.test(x)));
});

test('mismo número de objetos por carpeta con otras claves también cambia la huella', () => {
  const a = estado([k('vivo', '2026-12-01'), k('m1', '2026-08-01', 'x')]);
  const b = estado([k('vivo', '2026-12-01'), k('m1', '2026-08-01', 'y')]);
  assert.notEqual(a.huella, b.huella);
});

test('con la misma confirmación, inventario y fuente no hay motivos', () => {
  const e = estado([...base]);
  assert.deepEqual(motivosParaAbortar({ plan: e.plan, fuente: FUENTE, ahora: AHORA, confirmoOperador: confirmacionDe(e.huella), huellaActual: e.huella }), []);
});

test('cambio de entorno (otro bucket) → la huella revisada ya no vale', () => {
  const rev = estado([...base]);
  const otro = estado([...base], FUENTE, 'cuenta.r2.cloudflarestorage.com/pruebas');
  assert.notEqual(rev.huella, otro.huella);
  assert.ok(motivosParaAbortar({ plan: otro.plan, fuente: FUENTE, ahora: AHORA, confirmoOperador: confirmacionDe(rev.huella), huellaActual: otro.huella }).length > 0);
});

test('lista de estudios distinta (misma antigüedad) → huella distinta', () => {
  const a = estado([...base]);
  const b = estado([...base], { ...FUENTE, ids: ['vivo', 'm9'], total: 2 });
  assert.notEqual(a.huella, b.huella);
});

test('fuente desactualizada, sin fecha o futura → aborta', () => {
  const e = estado([...base]);
  const c = confirmacionDe(e.huella);
  const f = (generadoEn: string) => motivosParaAbortar({ plan: e.plan, fuente: { ...FUENTE, generadoEn }, ahora: AHORA, confirmoOperador: c, huellaActual: e.huella });
  assert.ok(f('2026-12-20T10:00:00Z').some(x => /desactualizada/.test(x)));
  assert.ok(f('').some(x => /fecha de generación/.test(x)));
  assert.ok(f('2026-12-22T10:00:00Z').some(x => /futura/.test(x)));
});

test('carpeta con copias dentro de la retención (90 días) → aborta; sin fecha → aborta', () => {
  const reciente = estado([k('vivo', '2026-12-01'), k('m1', '2026-12-08')]);
  assert.ok(motivosParaAbortar({ plan: reciente.plan, fuente: FUENTE, ahora: AHORA, confirmoOperador: confirmacionDe(reciente.huella), huellaActual: reciente.huella }).some(x => /retención/.test(x)));
  const sinFecha = estado([k('vivo', '2026-12-01'), 'backups/m1/raro.json']);
  assert.ok(motivosParaAbortar({ plan: sinFecha.plan, fuente: FUENTE, ahora: AHORA, confirmoOperador: confirmacionDe(sinFecha.huella), huellaActual: sinFecha.huella }).some(x => /datar/.test(x)));
});

test('sin confirmación o sin carpetas coincidentes → aborta', () => {
  const e = estado([...base]);
  assert.ok(motivosParaAbortar({ plan: e.plan, fuente: FUENTE, ahora: AHORA, confirmoOperador: undefined, huellaActual: e.huella }).some(x => /Falta --confirmo/.test(x)));
  const otroEntorno = estado([k('m1', '2026-08-01')]); // ninguna carpeta de un estudio de la lista
  assert.ok(motivosParaAbortar({ plan: otroEntorno.plan, fuente: FUENTE, ahora: AHORA, confirmoOperador: confirmacionDe(otroEntorno.huella), huellaActual: otroEntorno.huella }).some(x => /otro entorno/.test(x)));
});

test('el inventario a borrar solo incluye claves de carpetas huérfanas, por bucket', () => {
  const plan = planLimpiezaHuerfanas([...base], VIVOS, []);
  const inv = inventarioABorrar(plan, [{ etiqueta: 'b', claves: [...base, 'temas/x.css'] }, { etiqueta: 'a', claves: [k('m1', '2026-08-01')] }]);
  assert.deepEqual(inv.map(b => b.etiqueta), ['a', 'b']);
  assert.deepEqual(inv[1].claves, [k('m1', '2026-08-01'), k('m2', '2026-08-02')].sort());
});

test('lista de fichero (sin proyecto), de otro proyecto o con total que no cuadra → no se borra', () => {
  const e = estado([...base]);
  const c = confirmacionDe(e.huella);
  const f = (fuente: typeof FUENTE | { ids: string[]; generadoEn: string }) => motivosParaAbortar({ plan: e.plan, fuente, ahora: AHORA, confirmoOperador: c, huellaActual: e.huella });
  assert.ok(f({ ids: VIVOS, generadoEn: FUENTE.generadoEn }).some(x => /en directo/.test(x)));
  assert.ok(f({ ...FUENTE, proyecto: 'abcdefghij0123456789' }).some(x => /en directo/.test(x)));
  assert.ok(f({ ...FUENTE, total: 2 }).some(x => /completa/.test(x)));
});
