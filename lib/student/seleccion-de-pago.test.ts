// Selector de la «Reserva»: una elegida cada vez, el descuento solo vale para lo que se preguntó y sin consentimiento
// no se confirma.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import type { OpcionDeClase } from '../reservar/opciones-de-clase.ts';
import * as comoSePaga from './como-se-paga.ts';
import * as formato from './formato.ts';
import { codigoPorRevalidar, descuentoVisible, puedeConfirmar, type CodigoDicho } from './seleccion-de-pago.ts';

type Nodo = { type: unknown; props: Record<string, unknown> & { children?: unknown } };

const require = createRequire(import.meta.url);
// Sus dos estados, en su orden: si se ha tocado «Ver todo» y si ha elegido alguna.
let verTodo = false;
let tocada = false;
let n = 0;
const simulados: Record<string, unknown> = {
  react: { useState: () => (n++ % 2 === 0 ? [verTodo, (si: boolean) => { verTodo = si; }] : [tocada, (si: boolean) => { tocada = si; }]) },
  '@/components/student/ui/Icono': { Icono: 'Icono' },
  '@/lib/student/como-se-paga': comoSePaga, '@/lib/student/formato': formato,
};
const fuente = readFileSync(new URL('../../components/student/domain/SelectorDeOpciones.tsx', import.meta.url), 'utf8');
const js = ts.transpileModule(fuente, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
}).outputText;
const modulo = { exports: {} as { SelectorDeOpciones: (p: Record<string, unknown>) => Nodo } };
new Function('require', 'module', 'exports', js)((id: string) => simulados[id] ?? require(id), modulo, modulo.exports);
const Selector = modulo.exports.SelectorDeOpciones;

function todos(n: unknown): Nodo[] {
  if (Array.isArray(n)) return n.flatMap(todos);
  if (!n || typeof n !== 'object' || !('props' in n)) return [];
  const nodo = n as Nodo;
  return [nodo, ...todos(nodo.props.children)];
}
const texto = (n: unknown): string => Array.isArray(n) ? n.map(texto).join(' ')
  : typeof n === 'string' || typeof n === 'number' ? String(n)
  : n && typeof n === 'object' && 'props' in n ? texto((n as Nodo).props.children) : '';
const radios = (n: Nodo) => todos(n).filter((x) => x.type === 'input');

const base = { sesiones: 1, precioPorClase: 15, validezDias: null, quedanTrasEsta: 0 };
const suelta = { ...base, tipo: 'suelta', planId: 's', nombre: 'Suelta', importe: 15 } as OpcionDeClase;
const bono = { ...base, tipo: 'bono', planId: 'b', nombre: 'Bono 10', importe: 120, sesiones: 10, precioPorClase: 12, validezDias: 90 } as OpcionDeClase;
const cuota = { ...base, tipo: 'cuota', planId: 'c', nombre: 'Trimestral', importe: 180, sesiones: 0, meses: 3, matricula: 20 } as OpcionDeClase;
const opciones = [suelta, bono, cuota];
const dicho: CodigoDicho = { codigo: 'HOLA', planId: 'b', importe: 120, descuento: 12 };

test('todas a la vista, una marcada; elegir avisa con su plan y las demás siguen ahí', () => {
  const pedidas: string[] = [];
  for (const elegida of ['s', 'b', 'c']) {
    const n = Selector({ opciones, elegida, onElegir: (p: string) => pedidas.push(p) });
    assert.deepEqual(radios(n).map((r) => r.props.value), ['b', 'c', 's'], 'la clase suelta, la última, como en la referencia');
    assert.deepEqual(radios(n).filter((r) => r.props.checked).map((r) => r.props.value), [elegida]);
  }
  const n = Selector({ opciones, elegida: 's', onElegir: (p: string) => pedidas.push(p) });
  (radios(n)[1].props.onChange as () => void)();
  assert.deepEqual(pedidas, ['c']);
  tocada = false;
});

test('de entrada se compra la clase y ninguna membresía sale marcada; al tocar una, sí', () => {
  const marcadas = (elegida: string) => todos(Selector({ opciones, elegida, onElegir: () => {} }))
    .filter((x) => x.type === 'label' && x.props['data-elegida'] !== undefined).map((x) => x.props['data-plan']);
  assert.deepEqual(marcadas('s'), []);
  // Sin clase suelta (o con la prueba por delante) lo elegido de entrada sí es una membresía: se ve cuál.
  assert.deepEqual(marcadas('b'), ['b']);
  (radios(Selector({ opciones, elegida: 's', onElegir: () => {} }))[0].props.onChange as () => void)();
  assert.deepEqual(marcadas('b'), ['b']);
  assert.deepEqual(marcadas('s'), ['s'], 'volver a la suelta después de mirar un bono se nota');
  tocada = false;
});

test('con muchas, las primeras y la elegida; «Ver todo» enseña el resto', () => {
  const muchas = ['1', '2', '3', '4', '5', '6', '7'].map((planId) => ({ ...bono, planId }) as OpcionDeClase);
  const pinta = () => Selector({ opciones: muchas, elegida: '7', onElegir: () => {} });
  const valores = () => radios(pinta()).map((r) => r.props.value);
  assert.deepEqual(valores(), ['1', '2', '3', '4', '5', '7'], 'la elegida no se esconde nunca');
  (todos(pinta()).find((x) => x.type === 'button')!.props.onClick as () => void)();
  assert.deepEqual(valores(), ['1', '2', '3', '4', '5', '6', '7']);
  assert.ok(!todos(pinta()).some((x) => x.type === 'button'));
  verTodo = false;
  // Con clase suelta: cuatro membresías, la suelta y «Ver todo».
  const conSuelta = () => Selector({ opciones: [suelta, ...muchas], elegida: 's', onElegir: () => {} });
  assert.deepEqual(radios(conSuelta()).map((r) => r.props.value), ['1', '2', '3', '4', 's']);
});

test('con un pago en marcha no se cambia de opción', () => {
  assert.ok(radios(Selector({ opciones, elegida: 's', onElegir: () => {}, ocupado: true })).every((r) => r.props.disabled === true));
});

test('cada tarjeta dice lo que trae y cómo se cobra', () => {
  const t = texto(Selector({ opciones, elegida: 's', onElegir: () => {} })).replace(/\s+/g, ' ');
  for (const frase of ['Suelta', '1 clase', '10 clases', '/clase', 'caduca a los 90 días', 'cada 3 meses', 'se cobra cada 3 meses', 'matrícula']) {
    assert.ok(t.includes(frase), frase);
  }
});

test('el descuento solo se enseña para la opción y el importe con que se preguntó', () => {
  assert.equal(descuentoVisible(dicho, bono), 12);
  assert.equal(descuentoVisible(dicho, suelta), 0);
  assert.equal(descuentoVisible(dicho, { ...bono, importe: 130 }), 0);
  assert.equal(codigoPorRevalidar(dicho, suelta), true);
  // Volver a la opción de antes lo recupera sin preguntar otra vez.
  assert.equal(codigoPorRevalidar(dicho, bono), false);
  // Una respuesta que llega tarde, preguntada para otra opción, no descuenta nada en la de ahora.
  assert.equal(descuentoVisible({ ...dicho, planId: 's', importe: 15 }, bono), 0);
});

test('no se confirma con un total viejo', () => {
  const p = { hayCondiciones: false, acepta: false };
  assert.equal(puedeConfirmar({ ...p, op: bono, dicho }), true);
  assert.equal(puedeConfirmar({ ...p, op: cuota, dicho }), false);
  assert.equal(puedeConfirmar({ ...p, op: cuota, dicho: null }), true);
  assert.equal(puedeConfirmar({ ...p, op: { ...bono, agotada: true }, dicho: null }), false);
  assert.equal(puedeConfirmar({ ...p, op: null, dicho: null }), false);
});

test('con condiciones del estudio, sin la casilla no se confirma; lo gratis no la pide', () => {
  for (const op of opciones) {
    assert.equal(puedeConfirmar({ op, hayCondiciones: true, acepta: false, dicho: null }), false);
    assert.equal(puedeConfirmar({ op, hayCondiciones: true, acepta: true, dicho: null }), true);
  }
  const gratis = { ...base, tipo: 'prueba', planId: 'p', nombre: 'Prueba', importe: 0, gratis: true } as OpcionDeClase;
  // Un código de otra opción no estorba a lo que no admite código.
  assert.equal(puedeConfirmar({ op: gratis, hayCondiciones: true, acepta: false, dicho }), true);
});
