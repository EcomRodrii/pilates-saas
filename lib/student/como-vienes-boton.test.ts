// «Cómo vienes»: con `onVerOpciones`, las opciones se abren sobre la ficha; sin él, el enlace de siempre.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';

type Nodo = { type: unknown; props: Record<string, unknown> & { children?: unknown } };

const require = createRequire(import.meta.url);
const Enlace = () => null;
const simulados: Record<string, unknown> = {
  'next/link': { __esModule: true, default: Enlace },
  '@/components/student/contexto': { usePortalHref: () => (r: string) => `/portal/a${r}` },
  '@/lib/student/transiciones': { TRANSICION_ADELANTE: ['adelante'] },
  '@/components/student/ui/Icono': { Icono: () => null },
  '@/components/student/domain/BookingSummary': { CARA: { coste: { clase: 'x', icono: 'x' } } },
};

function cargar(): (p: Record<string, unknown>) => Nodo {
  const fuente = readFileSync(new URL('../../components/student/domain/ComoVienes.tsx', import.meta.url), 'utf8');
  const js = ts.transpileModule(fuente, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const modulo = { exports: {} as { ComoVienes: (p: Record<string, unknown>) => Nodo } };
  new Function('require', 'module', 'exports', js)((id: string) => simulados[id] ?? require(id), modulo, modulo.exports);
  return modulo.exports.ComoVienes;
}

function todos(n: unknown): Nodo[] {
  if (Array.isArray(n)) return n.flatMap(todos);
  if (!n || typeof n !== 'object' || !('props' in n)) return [];
  const nodo = n as Nodo;
  return [nodo, ...todos(nodo.props.children)];
}

const ComoVienes = cargar();
const vista = (enlace: unknown) => ({ caso: 'sin-nada', titulo: 't', detalle: null, tono: 'coste', enlace });
const botones = (n: Nodo) => todos(n).filter((x) => x.type === 'button');
const enlaces = (n: Nodo) => todos(n).filter((x) => x.type === Enlace);

test('hacia la tienda y con `onVerOpciones`: un botón que abre un diálogo, sin enlace', () => {
  let veces = 0;
  const n = ComoVienes({ vista: vista({ texto: 'Ver opciones', destino: 'tienda' }), claseId: 'c1', onVerOpciones: () => { veces++; } });
  assert.equal(enlaces(n).length, 0);
  const [b] = botones(n);
  assert.equal(b.props.type, 'button');
  assert.equal(b.props['aria-haspopup'], 'dialog');
  (b.props.onClick as () => void)();
  assert.equal(veces, 1);
});

test('hacia la tienda y sin `onVerOpciones`: el enlace con la clase, como hasta ahora', () => {
  const n = ComoVienes({ vista: vista({ texto: 'Ver opciones', destino: 'tienda' }), claseId: 'c 1' });
  assert.equal(botones(n).length, 0);
  assert.equal(enlaces(n)[0].props.href, '/portal/a/comprar?para=c%201');
});

test('el enlace a su bono no cambia aunque llegue `onVerOpciones`', () => {
  const n = ComoVienes({ vista: vista({ texto: 'Ver', destino: 'bono', bonoId: 'b1' }), onVerOpciones: () => {} });
  assert.equal(botones(n).length, 0);
  assert.equal(enlaces(n)[0].props.href, '/portal/a/bonos/b1');
});
