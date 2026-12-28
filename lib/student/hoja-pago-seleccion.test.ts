// La hoja «Reserva» con las pantallas reales y sin navegador: elegir opción, descuento al cambiarla, consentimiento,
// pago en curso y «atrás». Los datos, Stripe y el resto de la interfaz van simulados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as formato from './formato.ts';
import * as seleccion from './seleccion-de-pago.ts';
import { atarAtras, type Ventana } from './atras-cierra.ts';

const ts = createRequire(import.meta.url)('typescript') as typeof import('typescript');
type Props = Record<string, unknown>;
type Nodo = { type: unknown; props: Props };

// ── React mínimo, con limpieza de efectos ──
type Hueco = { deps?: unknown[]; limpiar?: () => void };
let actual: { n: number; huecos: unknown[]; efectos: (() => void)[]; sucio: boolean };
const react = {
  useState<T>(inicial: T | (() => T)) {
    const m = actual, i = m.n++;
    if (!(i in m.huecos)) m.huecos[i] = typeof inicial === 'function' ? (inicial as () => T)() : inicial;
    return [m.huecos[i] as T, (v: T | ((x: T) => T)) => {
      const nuevo = typeof v === 'function' ? (v as (x: T) => T)(m.huecos[i] as T) : v;
      if (nuevo !== m.huecos[i]) { m.huecos[i] = nuevo; m.sucio = true; }
    }] as const;
  },
  useRef<T>(inicial: T) { const i = actual.n++; return (actual.huecos[i] ??= { current: inicial }) as { current: T }; },
  useCallback<T>(fn: T) { return fn; },
  useEffect(fn: () => unknown, deps?: unknown[]) {
    const m = actual, i = m.n++;
    const h = (m.huecos[i] ??= {}) as Hueco;
    if (!h.deps || !deps || deps.some((d, j) => d !== h.deps![j])) {
      m.efectos.push(() => { h.limpiar?.(); h.deps = deps ?? []; const r = fn(); h.limpiar = typeof r === 'function' ? r as () => void : undefined; });
    }
  },
};

const jsx = (type: unknown, props: Props) => ({ type, props });
const nada = () => new Proxy({} as Record<string, unknown>, { get: (o, k: string) => (k in o ? o[k] : (o[k] = Object.defineProperty(() => undefined, 'name', { value: k }))) });

const suelta = { tipo: 'suelta', planId: 's', nombre: 'Suelta', importe: 15, sesiones: 1 };
const bono = { tipo: 'bono', planId: 'b', nombre: 'Bono 10', importe: 120, sesiones: 10 };
const cuota = { tipo: 'cuota', planId: 'c', nombre: 'Mensual', importe: 89, sesiones: 0, meses: 1 };

function montarHoja({ conCondiciones = false } = {}) {
  const pedidos: { codigo: string; subtotal: number; responder: (r: unknown) => void }[] = [];
  const atrasRef = { current: () => false };
  let cierres = 0;
  const simulados: Record<string, Record<string, unknown>> = {
    react,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
    '@/lib/student/formato': formato,
    '@/lib/student/seleccion-de-pago': seleccion,
    '@/components/student/CondicionesPendientes': { useCondicionesAlAbrir: () => true },
    '@/lib/student/condiciones-pendientes': { condicionesAceptadas: async () => true },
    '@/lib/student/comprar': {
      clavePublicableStripe: () => 'pk_test',
      comprobarCodigo: (_s: string, codigo: string, subtotal: number) => new Promise((responder) => { pedidos.push({ codigo, subtotal, responder }); }),
    },
    '@/lib/student/pagar-clase': {
      pedirOpcionesClase: async () => ({ tipo: 'opciones', opciones: [suelta, bono, cuota] }),
      pedirSesionDeTarjetas: async () => null,
    },
  };
  const js = ts.transpileModule(readFileSync('components/student/domain/HojaPagarYReservar.tsx', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports: Record<string, unknown> = {};
  const vistos = new Map<string, Record<string, unknown>>();
  new Function('require', 'exports', js)((id: string) => {
    if (id === 'react' || id === 'react/jsx-runtime') return simulados[id];
    if (!vistos.has(id)) vistos.set(id, Object.assign(nada(), simulados[id]));
    return vistos.get(id);
  }, exports);
  const Hoja = exports.HojaPagarYReservar as (p: Props) => unknown;

  const props: Props = {
    slug: 'a', studioId: 'st', socioId: 'so', spotId: null, planes: [], stripeAccountId: 'acct',
    clase: { id: 'ses', nombre: 'Reformer', fecha: '2030-01-01', hora: '10:00' },
    textosLegales: conCondiciones ? { politicaPrivacidad: 'p', terminosServicio: 't' } : null,
    onCerrar: () => { cierres++; }, atrasRef,
  };
  const m = { n: 0, huecos: [] as unknown[], efectos: [] as (() => void)[], sucio: false };
  let arbol: unknown;
  const pintar = () => {
    for (let v = 0; v < 20; v++) {
      actual = m; m.n = 0; m.efectos = []; m.sucio = false;
      arbol = Hoja(props);
      for (const e of m.efectos) e();
      if (!m.sucio) return;
    }
    assert.fail('no se estabiliza');
  };
  pintar();

  const todos = (x: unknown): Nodo[] => {
    if (Array.isArray(x)) return x.flatMap(todos);
    if (!x || typeof x !== 'object') return [];
    // El pie de la hoja viaja dentro de un objeto (`completa.pie`): también se mira.
    if (!('props' in x)) return Object.getPrototypeOf(x) === Object.prototype ? Object.values(x).flatMap(todos) : [];
    const n = x as Nodo;
    return [n, ...Object.values(n.props).flatMap(todos)];
  };
  const nombre = (n: Nodo) => (typeof n.type === 'function' ? n.type.name : n.type);
  const texto = (x: unknown): string => Array.isArray(x) ? x.map(texto).join('')
    : typeof x === 'string' || typeof x === 'number' ? String(x)
    : x && typeof x === 'object' && Object.getPrototypeOf(x) === Object.prototype ? texto(Object.values('props' in x ? (x as Nodo).props : x)) : '';
  const uno = (si: (n: Nodo) => boolean) => { const n = todos(arbol).find(si); assert.ok(n, 'no está en pantalla'); return n; };

  return {
    pedidos, atrasRef, cierres: () => cierres,
    async asentar() { for (let i = 0; i < 5; i++) { await new Promise((r) => setImmediate(r)); pintar(); } },
    hay: (n: string) => todos(arbol).some((x) => nombre(x) === n),
    nodo: (n: string) => uno((x) => nombre(x) === n),
    selector: () => uno((x) => nombre(x) === 'SelectorDeOpciones').props,
    boton: () => uno((x) => nombre(x) === 'Button' && 'loading' in x.props).props,
    pantalla: () => texto(arbol),
    precio: () => texto(uno((x) => x.props.className === 'reserva__precio t-num').props.children),
    pulsar: (n: Nodo, evento: string, ...a: unknown[]) => { (n.props[evento] as (...x: unknown[]) => void)(...a); pintar(); },
    buscar: uno,
    /** La tarjeta ya puesta en el formulario de Stripe; `submit` es lo que tarda en contestar. */
    ponerTarjeta(submit: () => Promise<unknown>) {
      const t = uno((x) => nombre(x) === 'TarjetaEnLaReserva').props;
      (t.puenteRef as { current: unknown }).current = { stripe: {}, elements: { update: () => {}, submit } };
      (t.onListo as (v: boolean) => void)(true);
      (t.onPuesta as (v: unknown) => void)({});
      pintar();
    },
    elegir(planId: string) { (uno((x) => nombre(x) === 'SelectorDeOpciones').props.onElegir as (p: string) => void)(planId); pintar(); },
  };
}

test('elegir bono o cuota no cambia de pantalla: mismo selector, misma clase, y la X cierra', async () => {
  const h = montarHoja();
  await h.asentar();
  for (const [planId, rotulo] of [['b', 'Comprar ahora'], ['c', 'Comprar ahora'], ['s', 'Reservar ahora']]) {
    h.elegir(planId);
    assert.equal(h.selector().elegida, planId);
    assert.ok(h.hay('TarjetaClase'));
    assert.equal((h.nodo('Sheet').props.completa as { titulo: string }).titulo, 'Reserva');
    assert.ok(h.pantalla().includes(rotulo), rotulo);
  }
  (h.nodo('Sheet').props.onClose as () => void)();
  assert.equal(h.cierres(), 1);
});

async function conCodigoEnLaSuelta() {
  const h = montarHoja();
  await h.asentar();
  h.ponerTarjeta(async () => ({}));
  h.pulsar(h.buscar((n) => n.props.className === 'reserva__campo'), 'onClick');
  const respuesta = (h.nodo('HojaCodigo').props.comprobar as (t: string) => Promise<unknown>)('HOLA');
  h.pedidos[0].responder({ ok: true, descuento: 5 });
  await respuesta;
  await h.asentar();
  assert.equal(h.precio(), formato.euros(10));
  return h;
}

test('al cambiar de opción el descuento se vuelve a preguntar y entre tanto no se confirma', async () => {
  const h = await conCodigoEnLaSuelta();
  h.elegir('b');
  h.ponerTarjeta(async () => ({}));
  assert.equal(h.pedidos.at(-1)!.subtotal, 120);
  assert.equal(h.precio(), formato.euros(120));
  assert.equal(h.boton().disabled, true);
  assert.ok(h.pantalla().includes('comprobando…'));
  h.pedidos.at(-1)!.responder({ ok: true, descuento: 40 });
  await h.asentar();
  assert.equal(h.precio(), formato.euros(80));
  assert.equal(h.boton().disabled, false);
});

test('una respuesta del código para una opción que ya no está elegida se descarta', async () => {
  const h = await conCodigoEnLaSuelta();
  h.elegir('b');
  h.elegir('c');
  const [deBono, deCuota] = h.pedidos.slice(-2);
  assert.equal(deCuota.subtotal, 89);
  deBono.responder({ ok: true, descuento: 120 });
  await h.asentar();
  assert.equal(h.precio(), formato.euros(89));
  deCuota.responder({ ok: false, motivo: 'Este código no vale para una cuota.' });
  await h.asentar();
  assert.equal(h.precio(), formato.euros(89));
  assert.ok(h.pantalla().includes('Este código no vale para una cuota.'));
});

test('con condiciones del estudio no se confirma sin la casilla, también tras cambiar de opción', async () => {
  const h = montarHoja({ conCondiciones: true });
  await h.asentar();
  h.ponerTarjeta(async () => ({}));
  assert.equal(h.boton().disabled, true);
  h.pulsar(h.buscar((n) => n.props.type === 'checkbox'), 'onChange', { target: { checked: true } });
  assert.equal(h.boton().disabled, false);
  h.elegir('b');
  h.ponerTarjeta(async () => ({}));
  assert.equal(h.boton().disabled, false);
  h.pulsar(h.buscar((n) => n.props.type === 'checkbox'), 'onChange', { target: { checked: false } });
  assert.equal(h.boton().disabled, true);
});

test('con el pago en curso no se cambia de opción ni se cierra, tampoco con «atrás»', async () => {
  const h = montarHoja();
  await h.asentar();
  h.ponerTarjeta(() => new Promise(() => {}));
  (h.boton().onClick as () => void)();
  await h.asentar();
  assert.equal(h.selector().ocupado, true);
  assert.equal((h.nodo('Sheet').props.completa as { sinCerrar: boolean }).sinCerrar, true);
  (h.nodo('Sheet').props.onClose as () => void)();
  assert.equal(h.cierres(), 0);
  assert.equal(h.atrasRef.current(), true);
});

function historial() {
  const pila: unknown[] = [{ delRouter: 1 }];
  const oyentes = new Set<() => void>();
  const v: Ventana = {
    history: {
      get state() { return pila.at(-1); },
      pushState: (e) => { pila.push(e); },
      back: () => { pila.pop(); for (const f of [...oyentes]) f(); },
    },
    addEventListener: (_t, f) => { oyentes.add(f); },
    removeEventListener: (_t, f) => { oyentes.delete(f); },
  };
  return { v, pila };
}

test('«atrás» cierra la hoja sin salir, la X no deja entradas de más y con un pago en curso no cierra', () => {
  const { v, pila } = historial();
  let cerradas = 0, bloqueada = false;
  const a = atarAtras(v, { alCerrar: () => { cerradas++; }, retiene: () => bloqueada });
  assert.equal(pila.length, 2);
  assert.equal((pila[1] as { delRouter: number }).delRouter, 1, 'se conserva lo que guardaba el router');
  bloqueada = true;
  v.history.back();
  assert.deepEqual([cerradas, pila.length], [0, 2]);
  bloqueada = false;
  // Un refresco del router reescribe la entrada y se lleva la marca: cerrar sigue consumiéndola.
  pila[1] = { delRouter: 2 };
  a.cerrar();
  assert.deepEqual([cerradas, pila.length], [1, 1]);
  a.soltar();
});
