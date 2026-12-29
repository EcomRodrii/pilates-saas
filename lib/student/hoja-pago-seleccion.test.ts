// La hoja «Reserva» con las pantallas reales y sin navegador: elegir opción, descuento al cambiarla, consentimiento,
// pago en curso y «atrás». Los datos, Stripe y el resto de la interfaz van simulados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as formato from './formato.ts';
import * as huecosSala from './huecos-sala.ts';
import * as seleccion from './seleccion-de-pago.ts';
import { leerInicioPagoClase } from './pagar-clase-reglas.ts';
import * as errorDePago from '../billing/error-de-pago.ts';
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

type Cobro = Record<string, unknown>;
/** `huecos`: los sitios de la sala. `cobrar`: lo que contesta el servidor a cada petición de cobro. */
function montarHoja({ conCondiciones = false, huecos = null as unknown, cobrar = null as null | ((p: Cobro) => unknown), opciones = [suelta, bono, cuota] as unknown[] } = {}) {
  const gratis: Cobro[] = [];
  const cobros: Cobro[] = [];
  /** Los pagos por los que se ha preguntado si la plaza está confirmada. */
  const estados: string[] = [];
  const pedidos: { codigo: string; subtotal: number; responder: (r: unknown) => void }[] = [];
  const atrasRef: { current: (conLaX: boolean) => boolean } = { current: () => false };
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
      pedirOpcionesClase: async () => ({ tipo: 'opciones', opciones }),
      pedirSesionDeTarjetas: async () => null,
      iniciarPagoDeClase: async (p: Cobro) => { cobros.push(p); return cobrar ? cobrar(p) : { tipo: 'error', mensaje: 'sin simular' }; },
      esperarReservaDePago: async (_s: string, pi: string) => { estados.push(pi); return { tipo: 'cancelado' }; },
      reservarPruebaGratis: async (p: Cobro) => { gratis.push(p); return { tipo: 'confirmada' }; },
    },
    '@/lib/student/huecos-sala': huecosSala,
    '@/lib/billing/error-de-pago': errorDePago,
    '@/lib/billing/estado-pago-publico': { piDeClientSecret: (x: string) => x.split('_secret')[0] },
    '@/lib/student/firma-acuerdos': { getEstadoFirma: async () => null },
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
    slug: 'a', studioId: 'st', socioId: 'so', onReservada: () => {}, huecos, planes: [], stripeAccountId: 'acct',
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
    pedidos, cobros, gratis, estados, atrasRef,
    /** El aforo en vivo: cambian los sitios cogidos con la pantalla abierta. */
    sala(h: unknown) { props.huecos = h; pintar(); }, cierres: () => cierres,
    async asentar() { for (let i = 0; i < 5; i++) { await new Promise((r) => setImmediate(r)); pintar(); } },
    hay: (n: string) => todos(arbol).some((x) => nombre(x) === n),
    nodo: (n: string) => uno((x) => nombre(x) === n),
    selector: () => uno((x) => nombre(x) === 'SelectorDeOpciones').props,
    /** El del pie: «Continuar» en el primer paso, el que cobra en el segundo. */
    boton: () => uno((x) => x.props.className === 'reserva__pagar').props.children as Nodo,
    pulsarBoton(this: { boton(): Nodo }) { (this.boton().props.onClick as () => void)(); pintar(); },
    /** Lo que dura el cambio de paso: mientras, no se toca nada. */
    async trasElCambio() { await new Promise((r) => setTimeout(r, 450)); pintar(); },
    pantalla: () => texto(arbol),
    precio: () => texto(uno((x) => x.props.className === 'reserva__precio t-num').props.children),
    pulsar: (n: Nodo, evento: string, ...a: unknown[]) => { (n.props[evento] as (...x: unknown[]) => void)(...a); pintar(); },
    buscar: uno,
    /** La tarjeta ya puesta en el formulario de Stripe; `submit` es lo que tarda en contestar. */
    ponerTarjeta(submit: () => Promise<unknown>, stripe: Record<string, unknown> = {}) {
      const t = uno((x) => nombre(x) === 'TarjetaEnLaReserva').props;
      (t.puenteRef as { current: unknown }).current = { stripe, elements: { update: () => {}, submit } };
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
    // El primer paso no cobra: el botón que lo hace, con su nombre, solo está en el segundo.
    h.ponerTarjeta(async () => ({}));
    assert.ok(h.pantalla().includes('Continuar') && !h.pantalla().includes(rotulo), 'el primer paso no cobra');
    h.pulsarBoton();
    assert.ok(h.pantalla().includes(rotulo), rotulo);
    await h.trasElCambio();
    segundo(h).onVolver!();
    await h.trasElCambio();
  }
  (h.nodo('Sheet').props.onClose as () => void)();
  assert.equal(h.cierres(), 1);
});

/** El segundo paso, tal como la hoja se lo pasa a `Sheet`. */
const segundo = (h: ReturnType<typeof montarHoja>) =>
  (h.nodo('Sheet').props.completa as { segundo: { abierto: boolean; onVolver?: () => void } }).segundo;

test('«atrás» en el resumen vuelve al primer paso; en el primero, cierra', async () => {
  const h = montarHoja();
  await h.asentar();
  h.ponerTarjeta(async () => ({}));
  h.pulsarBoton();
  assert.equal(segundo(h).abierto, true);
  assert.equal(h.atrasRef.current(true), false, 'la X no se queda en el primer paso: cierra');
  assert.equal(h.atrasRef.current(false), true);
  await h.asentar();
  assert.equal(segundo(h).abierto, false);
  assert.equal(h.atrasRef.current(false), false);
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
  assert.equal(h.boton().props.disabled, true);
  assert.ok(h.pantalla().includes('comprobando…'));
  h.pedidos.at(-1)!.responder({ ok: true, descuento: 40 });
  await h.asentar();
  assert.equal(h.precio(), formato.euros(80));
  assert.equal(h.boton().props.disabled, false);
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

test('con condiciones del estudio no se pasa al resumen sin aceptarlas, y siguen aceptadas al cambiar de opción', async () => {
  const h = montarHoja({ conCondiciones: true });
  await h.asentar();
  h.ponerTarjeta(async () => ({}));
  assert.equal(h.boton().props.disabled, true);
  h.pulsar(h.buscar((n) => n.props.children === 'Aceptar'), 'onClick');
  assert.equal(h.boton().props.disabled, false);
  h.elegir('b');
  h.ponerTarjeta(async () => ({}));
  assert.equal(h.boton().props.disabled, false);
});

test('con el pago en curso no se cambia de opción ni se cierra, tampoco con «atrás»', async () => {
  const h = montarHoja();
  await h.asentar();
  let intentos = 0;
  h.ponerTarjeta(() => { intentos++; return new Promise(() => {}); });
  // Un doble toque en «Continuar»: el segundo cae donde ahora está el botón que cobra, y no cobra.
  h.pulsarBoton();
  h.pulsarBoton();
  await h.asentar();
  assert.equal(intentos, 0, 'el segundo toque de un doble toque no paga');
  assert.equal(h.selector().ocupado, false);
  await h.trasElCambio();
  h.pulsarBoton();
  await h.asentar();
  assert.equal(intentos, 1);
  assert.equal(h.selector().ocupado, true);
  assert.equal((h.nodo('Sheet').props.completa as { sinCerrar: boolean }).sinCerrar, true);
  (h.nodo('Sheet').props.onClose as () => void)();
  assert.equal(h.cierres(), 0);
  assert.equal(h.atrasRef.current(false), true);
  assert.equal(h.atrasRef.current(true), true, 'tampoco con la X, si el pago ha empezado mientras se cerraba');
});

test('si ha cerrado la hoja antes de que el pago saliera, ya no sale', async () => {
  const h = montarHoja();
  await h.asentar();
  let intentos = 0;
  h.ponerTarjeta(() => { intentos++; return new Promise(() => {}); });
  h.pulsarBoton();
  await h.trasElCambio();
  assert.equal(h.atrasRef.current(true), false);
  h.pulsarBoton();
  await h.asentar();
  assert.equal(intentos, 0);
});

const PLAZAS = { spots: [{ id: 'p1', nombre: '1' }, { id: 'p2', nombre: '2' }, { id: 'p3', nombre: '3' }], ocupados: new Set(['p1']) };
const plazas = (h: ReturnType<typeof montarHoja>) =>
  h.nodo('PlazaEnLaReserva').props as { elegido: string | null; falta: boolean; abierta: boolean; huecos: { ocupados: Set<string> } };
/** Hasta el resumen, con la tarjeta puesta. */
async function enElResumen(o: Parameters<typeof montarHoja>[0], stripe?: Record<string, unknown>) {
  const h = montarHoja(o);
  await h.asentar();
  h.ponerTarjeta(async () => ({}), stripe);
  h.pulsarBoton();
  await h.trasElCambio();
  return h;
}

test('con sitios libres en la sala hay que elegir uno antes de pagar, y se dice cuál falta sin salir del resumen', async (t) => {
  const h = await enElResumen({ huecos: PLAZAS });
  assert.equal(h.boton().props.disabled, true);
  // La lleva a la vista: aquí no hay documento que mover.
  Object.assign(globalThis, { document: { querySelector: () => null } });
  t.after(() => { Reflect.deleteProperty(globalThis, 'document'); });
  h.pulsar(h.buscar((n) => n.props.className === 'reserva__pagar'), 'onClick');
  assert.equal(segundo(h).abierto, true);
  assert.equal(plazas(h).falta, true);
  h.pulsar(h.nodo('PlazaEnLaReserva'), 'onElegir', 'p2');
  assert.equal(plazas(h).elegido, 'p2');
  assert.equal(h.boton().props.disabled, false);
});

test('sin mapa, o con todos los sitios del mapa cogidos, no se pide ninguno', async () => {
  for (const huecos of [null, { ...PLAZAS, ocupados: new Set(['p1', 'p2', 'p3']) }]) {
    const h = await enElResumen({ huecos });
    assert.equal(h.hay('PlazaEnLaReserva'), false);
    assert.equal(h.boton().props.disabled, false);
  }
});

test('«atrás» con el mapa de plazas abierto cierra el mapa, no el resumen', async () => {
  const h = await enElResumen({ huecos: PLAZAS });
  h.pulsar(h.nodo('PlazaEnLaReserva'), 'onAbierta', true);
  assert.equal(plazas(h).abierta, true);
  assert.equal(h.atrasRef.current(false), true);
  await h.asentar();
  assert.deepEqual([plazas(h).abierta, segundo(h).abierto], [false, true]);
});

test('le quitan el sitio al ir a pagar: se dice, se quita y elige otro sin salir del resumen', async () => {
  const h = await enElResumen({
    huecos: PLAZAS,
    cobrar: (p) => (p.spotId === 'p2' ? { tipo: 'rechazo', codigo: 'spot-ocupado', mensaje: 'Ese sitio se acaba de ocupar: elige otro. No te hemos cobrado nada.' } : { tipo: 'error', mensaje: 'x' }),
  });
  h.pulsar(h.nodo('PlazaEnLaReserva'), 'onElegir', 'p2');
  h.pulsarBoton();
  await h.asentar();
  assert.equal(h.cobros[0].spotId, 'p2');
  assert.ok(h.pantalla().includes('Ese sitio se acaba de ocupar'));
  assert.equal(segundo(h).abierto, true);
  assert.equal(plazas(h).elegido, null);
  assert.ok(plazas(h).huecos.ocupados.has('p2'), 'ya no se le ofrece');
  assert.equal(h.boton().props.disabled, true);
  h.pulsar(h.nodo('PlazaEnLaReserva'), 'onElegir', 'p3');
  h.pulsarBoton();
  await h.asentar();
  assert.equal(h.cobros[1].spotId, 'p3');
});

test('⚠️ con otra plaza no se reutiliza el cobro de la anterior', async (t) => {
  Object.assign(globalThis, { window: { location: { href: 'https://estudio.test/' } } });
  t.after(() => { Reflect.deleteProperty(globalThis, 'window'); });
  const cobrados: string[] = [];
  const h = await enElResumen({
    huecos: PLAZAS,
    cobrar: (p) => ({ tipo: 'ok', clientSecret: `pi_${p.spotId}_secret_x`, importe: 15, total: 15, matricula: 0, descuento: 0, motivoCodigo: null }),
  }, {
    // El banco la rechaza: el cobro sigue vivo y se puede volver a pagar.
    confirmPayment: async ({ clientSecret }: { clientSecret: string }) => { cobrados.push(clientSecret); return { error: { type: 'card_error', message: 'rechazada' } }; },
    retrievePaymentIntent: async () => ({ paymentIntent: { status: 'requires_payment_method' } }),
  });
  const pagar = async () => { h.pulsarBoton(); await h.asentar(); };
  h.pulsar(h.nodo('PlazaEnLaReserva'), 'onElegir', 'p2');
  await pagar();
  await pagar();
  assert.deepEqual(cobrados, ['pi_p2_secret_x', 'pi_p2_secret_x']);
  assert.equal(h.cobros.length, 2, 'cada intento pasa por el servidor, que mira otra vez la clase y devuelve el mismo cobro');
  h.pulsar(h.nodo('PlazaEnLaReserva'), 'onElegir', 'p3');
  await pagar();
  assert.equal(h.cobros.at(-1)!.spotId, 'p3');
  assert.equal(cobrados.at(-1), 'pi_p3_secret_x');
  // Solo se deja el de antes al abrir la hoja o al cambiar de plaza: reintentar el mismo pago no lo abandona.
  assert.deepEqual(h.cobros.map((c) => c.abandona), [true, false, true]);
});

test('⚠️ con la hoja de Apple Pay abierta le quitan la plaza: no se pide ningún cobro y se le dice que elija otra', async () => {
  const h = await enElResumen({ huecos: PLAZAS });
  h.pulsar(h.nodo('PlazaEnLaReserva'), 'onElegir', 'p2');
  h.sala({ ...PLAZAS, ocupados: new Set(['p1', 'p2']) });
  // Stripe llama siempre a la última versión de esta función, con el botón ya desactivado o no.
  const r = await (h.nodo('PagoExpres').props.crearCobro as () => Promise<{ ok: boolean; mensaje: string; luego?: () => void }>)();
  assert.equal(r.ok, false);
  assert.match(r.mensaje, /elige otra/);
  assert.equal(h.cobros.length, 0);
  r.luego?.();
  await h.asentar();
  assert.equal(plazas(h).falta, true);
});

test('un pago a medias en el banco y otra plaza: se le dice, y volviendo a la suya lo retoma sin salir del resumen', async (t) => {
  Object.assign(globalThis, { window: { location: { href: 'https://estudio.test/' } } });
  t.after(() => { Reflect.deleteProperty(globalThis, 'window'); });
  const cobrados: string[] = [];
  const h = await enElResumen({
    huecos: PLAZAS,
    cobrar: (p) => (p.spotId === 'p2'
      ? { tipo: 'ok', clientSecret: 'pi_p2_secret_x', importe: 15, total: 15, matricula: 0, descuento: 0, motivoCodigo: null }
      : { tipo: 'rechazo', codigo: 'pago-a-medias', mensaje: 'Tu banco todavía está esperando que confirmes un pago de esta clase.' }),
  }, {
    confirmPayment: async ({ clientSecret }: { clientSecret: string }) => { cobrados.push(clientSecret); return { error: { type: 'card_error', message: 'sin terminar' } }; },
    retrievePaymentIntent: async () => ({ paymentIntent: { status: 'requires_action' } }),
  });
  const pagarCon = async (plaza: string) => { h.pulsar(h.nodo('PlazaEnLaReserva'), 'onElegir', plaza); h.pulsarBoton(); await h.asentar(); };
  await pagarCon('p2');
  await pagarCon('p3');
  assert.ok(h.pantalla().includes('Tu banco todavía está esperando'));
  assert.equal(segundo(h).abierto, true);
  await pagarCon('p2');
  assert.deepEqual(cobrados, ['pi_p2_secret_x', 'pi_p2_secret_x']);
  assert.equal(h.cobros.length, 3, 'también al retomarlo se vuelve a mirar la clase');
  assert.deepEqual(h.cobros.map((c) => c.abandona), [true, true, false], 'con otra plaza lo deja; retomarlo no');
});

const LLENA = { tipo: 'rechazo', codigo: 'llena-con-espera', mensaje: 'La clase se acaba de llenar. No te hemos cobrado nada.' };
const COBRO = { tipo: 'ok', clientSecret: 'pi_1_secret_x', importe: 15, total: 15, matricula: 0, descuento: 0, motivoCodigo: null };
for (const [caso, status] of [['tarjeta rechazada', 'requires_payment_method'], ['verificación del banco a medias', 'requires_action']] as const) {
  test(`⚠️ ${caso}, la clase se llena y vuelve a pulsar: no se le cobra y se le dice`, async (t) => {
    Object.assign(globalThis, { window: { location: { href: 'https://estudio.test/' } } });
    t.after(() => { Reflect.deleteProperty(globalThis, 'window'); });
    let peticion = 0;
    const cobrados: string[] = [];
    const h = await enElResumen({ cobrar: () => (++peticion === 1 ? COBRO : LLENA) }, {
      confirmPayment: async ({ clientSecret }: { clientSecret: string }) => { cobrados.push(clientSecret); return { error: { type: 'card_error', message: 'rechazada' } }; },
      retrievePaymentIntent: async () => ({ paymentIntent: { status } }),
    });
    h.pulsarBoton();
    await h.asentar();
    assert.equal(cobrados.length, 1);
    h.pulsarBoton();
    await h.asentar();
    assert.equal(peticion, 2, 'se ha preguntado al servidor');
    assert.equal(cobrados.length, 1, 'no se vuelve a cobrar');
    assert.ok(h.pantalla().includes('La clase se acaba de llenar'));
  });
}

test('la verificación a medias se retoma con el cobro de antes cuando la clase sigue teniendo sitio', async (t) => {
  Object.assign(globalThis, { window: { location: { href: 'https://estudio.test/' } } });
  t.after(() => { Reflect.deleteProperty(globalThis, 'window'); });
  let peticion = 0;
  const cobrados: string[] = [];
  const h = await enElResumen({ cobrar: () => (++peticion === 1 ? COBRO : { tipo: 'rechazo', codigo: 'pago-a-medias', mensaje: 'Tu banco está esperando.' }) }, {
    confirmPayment: async ({ clientSecret }: { clientSecret: string }) => { cobrados.push(clientSecret); return { error: { type: 'card_error', message: 'sin terminar' } }; },
    retrievePaymentIntent: async () => ({ paymentIntent: { status: 'requires_action' } }),
  });
  h.pulsarBoton();
  await h.asentar();
  h.pulsarBoton();
  await h.asentar();
  assert.equal(peticion, 2);
  assert.deepEqual(cobrados, ['pi_1_secret_x', 'pi_1_secret_x']);
  assert.deepEqual(h.cobros.map((c) => c.abandona), [true, false], 'retomar la verificación no la cancela');
});

// Se cobró y se perdió la respuesta: el siguiente toque puede acabar antes de llegar al servidor (cierra la hoja de Apple Pay,
// el formulario falla). Lo que se diga ahí tiene que mirar primero el cobro de antes.
for (const [caso, recoger] of [
  ['cierra la hoja de Apple Pay', async () => ({ error: { type: 'card_error', message: 'cancelado' } })],
  ['el formulario de Stripe falla', async () => { throw new Error('IntegrationError'); }],
] as const) {
  for (const [queda, status] of [['cobrado', 'succeeded'], ['sin saberse', undefined]] as const) {
    test(`⚠️ respuesta perdida, vuelve a pulsar y ${caso}; el cobro de antes, ${queda}: nunca «no te hemos cobrado»`, async (t) => {
      Object.assign(globalThis, { window: { location: { href: 'https://estudio.test/' } } });
      t.after(() => { Reflect.deleteProperty(globalThis, 'window'); });
      let toques = 0;
      let confirmaciones = 0;
      const h = montarHoja({ cobrar: () => COBRO });
      await h.asentar();
      h.ponerTarjeta(async () => (++toques === 1 ? {} : recoger()), {
        confirmPayment: async () => { confirmaciones++; throw new Error('sin respuesta'); },
        retrievePaymentIntent: async () => { if (!status) throw new Error('sin red'); return { paymentIntent: { status } }; },
      });
      h.pulsarBoton();
      await h.trasElCambio();
      h.pulsarBoton();
      await h.asentar();
      assert.match(h.pantalla(), /No sabemos si el pago se ha completado/);
      h.pulsarBoton();
      await h.asentar();
      assert.doesNotMatch(h.pantalla(), /cobrado nada/);
      if (!status) assert.match(h.pantalla(), /No podemos comprobar tu pago anterior/);
      assert.deepEqual([h.estados, confirmaciones, h.cobros.length], [status ? ['pi_1'] : [], 1, 1], 'si se cobró, a esperar su plaza; y en ningún caso otro cobro');
    });
  }
}

test('⚠️ el servidor no sabe cómo quedó el pago de antes: se enseña su texto y no se cobra', async () => {
  const mensaje = 'No hemos podido comprobar tu pago anterior de esta clase, así que no hemos abierto otro.';
  const h = await enElResumen({ cobrar: () => leerInicioPagoClase(503, { codigo: 'error', error: mensaje }) }, {
    confirmPayment: async () => { throw new Error('no se puede cobrar sin saber cómo quedó el de antes'); },
  });
  h.pulsarBoton();
  await h.asentar();
  assert.ok(h.pantalla().includes(mensaje));
  assert.equal(h.pantalla().includes('cobrado nada'), false);
});

test('se cogen todos los sitios con el mapa abierto: el mapa se va, y si se libera uno no se reabre solo', async () => {
  const h = await enElResumen({ huecos: PLAZAS });
  h.pulsar(h.nodo('PlazaEnLaReserva'), 'onAbierta', true);
  h.sala({ ...PLAZAS, ocupados: new Set(['p1', 'p2', 'p3']) });
  assert.equal(h.hay('PlazaEnLaReserva'), false);
  h.sala(PLAZAS);
  assert.equal(plazas(h).abierta, false);
});

test('⚠️ le quitan la última plaza del mapa: se le dice antes de cobrar, y solo si vuelve a pulsar va sin plaza', async () => {
  const h = await enElResumen({ huecos: { ...PLAZAS, ocupados: new Set(['p1', 'p3']) } });
  h.pulsar(h.nodo('PlazaEnLaReserva'), 'onElegir', 'p2');
  h.sala({ ...PLAZAS, ocupados: new Set(['p1', 'p2', 'p3']) });
  h.pulsarBoton();
  await h.asentar();
  assert.equal(h.cobros.length, 0);
  assert.ok(h.pantalla().includes(huecosSala.SIN_MAS_PLAZAS));
  assert.equal(segundo(h).abierto, true);
  h.pulsarBoton();
  await h.asentar();
  assert.deepEqual(h.cobros.map((c) => c.spotId), [null]);
});

test('la prueba gratis, con dos toques seguidos, se reserva una sola vez', async () => {
  const h = montarHoja({ opciones: [{ tipo: 'prueba', planId: 'g', nombre: 'Prueba', importe: 0, sesiones: 1, gratis: true }] });
  await h.asentar();
  h.pulsarBoton();
  await h.trasElCambio();
  const tocar = h.boton().props.onClick as () => void;
  tocar();
  tocar();
  await h.asentar();
  assert.equal(h.gratis.length, 1);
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

test('la X cierra también en el segundo paso, donde el gesto de «atrás» vuelve al primero', () => {
  const { v, pila } = historial();
  let cerradas = 0;
  const a = atarAtras(v, { alCerrar: () => { cerradas++; }, retiene: (conLaX) => !conLaX });
  v.history.back();
  assert.deepEqual([cerradas, pila.length], [0, 2]);
  a.cerrar();
  assert.deepEqual([cerradas, pila.length], [1, 1]);
  a.soltar();
});

test('con un pago que empieza mientras se cierra con la X, la hoja se queda', () => {
  const { v, pila } = historial();
  let cerradas = 0;
  // El toque de pagar y el de la X, casi a la vez: cuando el historial contesta, ya se está cobrando.
  const a = atarAtras(v, { alCerrar: () => { cerradas++; }, retiene: () => true });
  a.cerrar();
  assert.deepEqual([cerradas, pila.length], [0, 2]);
  a.soltar();
});
