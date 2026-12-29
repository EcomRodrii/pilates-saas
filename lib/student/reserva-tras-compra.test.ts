import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

// Recorrido tienda → hoja de compra → ficha con las pantallas reales y sin navegador: un montaje mínimo de React ejecuta
// los componentes y se cuentan las peticiones de reserva que salen. Los datos y el resto de la interfaz van simulados.
const ts = createRequire(import.meta.url)('typescript') as typeof import('typescript');

type Props = Record<string, unknown>;
type Nodo = { type: unknown; props: Props };
type Modulo = Record<string, unknown>;

// ── React mínimo: un estado por montaje ──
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
    const antes = m.huecos[i] as unknown[] | undefined;
    if (!antes || !deps || deps.some((d, j) => d !== antes[j])) m.efectos.push(() => { m.huecos[i] = deps ?? []; fn(); });
  },
  Suspense: 'suspense',
};

function montar(componente: (p: Props) => unknown, props: Props = {}) {
  const m = { n: 0, huecos: [] as unknown[], efectos: [] as (() => void)[], sucio: false };
  let arbol: unknown;
  const pintar = () => {
    for (let vuelta = 0; vuelta < 20; vuelta++) {
      actual = m; m.n = 0; m.efectos = []; m.sucio = false;
      arbol = componente(props);
      for (const e of m.efectos) e();
      if (!m.sucio) return;
    }
    assert.fail('no se estabiliza');
  };
  pintar();
  return {
    async asentar() { for (let i = 0; i < 5; i++) { await new Promise((r) => setImmediate(r)); pintar(); } },
    buscar(si: (n: Nodo) => boolean): Nodo | undefined {
      const mirar = (x: unknown): Nodo | undefined => {
        if (Array.isArray(x)) { for (const h of x) { const r = mirar(h); if (r) return r; } return; }
        if (!x || typeof x !== 'object' || !('props' in x)) return;
        const n = x as Nodo;
        return si(n) ? n : mirar(Object.values(n.props));
      };
      return mirar(arbol);
    },
  };
}

// ── Cargador: lo indicado es código real del repo; todo lo demás, simulado (una función que no devuelve nada) ──
const REALES: Record<string, string> = {
  '@/lib/student/marcas-reserva': 'lib/student/marcas-reserva.ts',
  '@/lib/student/use-hoja-reserva': 'lib/student/use-hoja-reserva.ts',
  '@/lib/student/reservar': 'lib/student/reservar.ts',
};
const nada = () => new Proxy({} as Modulo, { get: (o, k: string) => (k in o ? o[k] : (o[k] = Object.defineProperty(() => undefined, 'name', { value: k }))) });
function cargar(fichero: string, simulados: Record<string, Modulo>): Modulo {
  const js = ts.transpileModule(readFileSync(fichero, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const jsx = (type: unknown, props: Props) => ({ type, props });
  const exports: Modulo = {};
  new Function('require', 'exports', js)((id: string) => {
    if (id === 'react') return react;
    if (id === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'fragment' };
    // Un módulo simulado solo define lo que importa al recorrido; el resto de sus funciones, como las demás.
    return REALES[id] ? cargar(REALES[id], simulados) : Object.assign(nada(), simulados[id]);
  }, exports);
  return exports;
}

// ── El escenario ──
const CLASE = { id: 'ses-1', nombre: 'Reformer', fecha: '2030-01-01', hora: '10:00', plazasLibres: 3, tipoClaseId: 't', instructoraId: 'i', salaId: 's' };
const PLAN = { id: 'plan-1', nombre: 'Bono 5', precio: 50, tipo: 'BONO' };

function escenario() {
  const guardado = new Map<string, string>();
  Object.assign(globalThis, {
    // La ficha limpia su dirección con el historial, sin pasar por el router.
    window: { history: { replaceState: () => { sesion.consulta = ''; } }, sessionStorage: { getItem: (k: string) => guardado.get(k) ?? null, setItem: (k: string, v: string) => { guardado.set(k, v); }, removeItem: (k: string) => { guardado.delete(k); } } },
  });
  const reservas: unknown[] = [];
  const idas: string[] = [];
  const sesion = { socioId: 'so-1', consulta: '' };

  const simulados = (datos: () => unknown): Record<string, Modulo> => ({
    'next/navigation': {
      useParams: () => ({ claseId: CLASE.id }),
      useRouter: () => ({ push: (u: string) => { idas.push(u); }, replace: () => { sesion.consulta = ''; } }),
      useSearchParams: () => new URLSearchParams(sesion.consulta),
    },
    '@/components/student/contexto': { useEstudio: () => ({ estudio: { id: 'st-1', slug: 'a', nombre: 'A' } }), usePortalHref: () => (r: string) => `/portal/a${r}` },
    '@/lib/student/useAsync': { useAsync: () => ({ data: datos(), estado: 'ok', reintentar: () => {}, refrescar: async () => {} }) },
    '@/lib/student/useOnline': { useOnline: () => ({ online: true }) },
    '@/lib/student/use-cobertura-reserva': { useCoberturaReserva: () => ({ estado: { fase: 'nada' } }) },
    '@/lib/student/sesion': { useSesionStudent: () => ({ socia: { socioId: sesion.socioId }, sinFicha: false }) },
    '@/lib/student/bono-cubre': { bonoParaClase: () => ({ id: 'bono-1' }), tieneBonoQueNoCubre: () => false },
    '@/lib/student/maquina-reserva': { disponibilidad: () => 'disponible', avisoCancelacion: () => null, transicionValida: () => true },
    '@/lib/student/desenlace-hoja': { desenlaceDeLaHoja: () => null },
    '@/lib/student/comprar': { clavePublicableStripe: () => 'pk_test', iniciarCompra: async () => ({ ok: true, clientSecret: 'pi_1_secret_x', importe: 50, total: 50, descuento: 0, matricula: 0 }) },
    '@/lib/billing/estado-pago-publico': { piDeClientSecret: () => 'pi_1' },
    '@/lib/student/estado-compra': { esperarCompraEntregada: async () => ({ tipo: 'entregada', compra: {} }) },
    '@/lib/student/api-publica': { portalAuthHeader: async () => ({}) },
    '@/lib/student/condiciones-pendientes': { fetchConCondiciones: async (url: string, init: { body: string }) => {
      reservas.push({ url, ...JSON.parse(init.body) });
      return { status: 200, json: async () => ({ ok: true }) };
    } },
    '@/lib/student/ficha-clase-textos': { textoDonde: () => ({ linea: '' }) },
    '@/lib/student/reserva-codigos': { desenlaceDeRespuesta: () => ({ state: 'confirmed' }), esRechazoConocido: () => true },
  });

  return {
    reservas, idas, sesion,
    /** Abre la ficha como lo hace una dirección: con su consulta y la cuenta que haya entrado. */
    async abrirFicha(consulta: string) {
      sesion.consulta = consulta;
      const Ficha = cargar('app/portal/[slug]/reservar/[claseId]/page.tsx', simulados(() => ({
        clase: CLASE, reservas: [], bonos: [], instructoras: [], favoritos: new Set(), clases: [CLASE], pagos: [], planesTarifa: [],
        suscripciones: [], recuperaciones: [], nombresTipo: {}, formasDeGanar: [], socioId: sesion.socioId,
      }))).default as (p: Props) => unknown;
      await montar(Ficha).asentar();
    },
    /** Compra para la clase en la tienda y la hoja: pagar y, ya entregada, pulsar «Reservar» las veces que se diga. */
    async comprarYPulsar(veces: number) {
      sesion.consulta = `para=${CLASE.id}`;
      const mundo = simulados(() => ({ clase: { id: CLASE.id, nombre: CLASE.nombre, cuando: '', planIds: new Set([PLAN.id]) }, productos: [{ id: PLAN.id, familia: 'bono' }], planes: [PLAN], nombresTipo: new Map(), planesTarifa: [] }));
      const envoltorio = montar(cargar('app/portal/[slug]/comprar/page.tsx', mundo).default as (p: Props) => unknown);
      const hijo = envoltorio.buscar((n) => typeof n.type === 'function' && n.type.name === 'Comprar')!;
      const tienda = montar(hijo.type as (p: Props) => unknown);
      (tienda.buscar((n) => typeof n.props.onComprar === 'function')!.props.onComprar as () => void)();
      await tienda.asentar();
      const props = tienda.buscar((n) => typeof n.type === 'function' && n.type.name === 'HojaCompra')!.props;

      const hoja = montar(cargar('components/student/domain/HojaCompra.tsx', mundo).HojaCompra as (p: Props) => unknown, { ...props, stripeAccountId: 'acct_1' });
      const texto = (n: Nodo) => [n.props.children].flat().join('');
      const boton = (que: RegExp) => hoja.buscar((n) => typeof n.props.onClick === 'function' && que.test(texto(n)));
      assert.equal(boton(/^Reservar /), undefined, 'sin compra entregada no hay botón de reservar');
      (hoja.buscar((n) => typeof n.props.onClick === 'function' && /pagar|continuar/i.test(texto(n)))!.props.onClick as () => void)();
      await hoja.asentar();
      (hoja.buscar((n) => typeof n.props.onExito === 'function')!.props.onExito as (r: unknown) => void)({ enProceso: false });
      await hoja.asentar();
      for (let i = 0; i < veces; i++) (boton(/^Reservar /)!.props.onClick as () => void)();
    },
  };
}

const consultaDe = (url: string) => url.split('?')[1] ?? '';

test('abrir la dirección de una clase, sin tocar nada, no pide ninguna reserva', async () => {
  const e = escenario();
  await e.abrirFicha('reservar=auto');
  await e.abrirFicha('reservar=1');
  assert.deepEqual(e.reservas, []);
});

test('compra entregada y «Reservar»: una sola petición, aunque se toque dos veces o se recargue', async () => {
  const e = escenario();
  await e.comprarYPulsar(2);
  assert.deepEqual(e.reservas, [], 'comprar no reserva');
  const destino = consultaDe(e.idas.at(-1)!);
  await e.abrirFicha(destino);
  await e.abrirFicha(destino);
  assert.deepEqual(e.reservas, [{ url: '/api/public/reserva', accion: 'crear', origen: 'app', studioId: 'st-1', sesionId: CLASE.id, spotId: null }]);
});

test('si entre medias cambia la cuenta, no se pide nada, tampoco al volver la primera', async () => {
  const e = escenario();
  await e.comprarYPulsar(1);
  const destino = consultaDe(e.idas.at(-1)!);
  e.sesion.socioId = 'so-2';
  await e.abrirFicha(destino);
  e.sesion.socioId = 'so-1';
  await e.abrirFicha(destino);
  assert.deepEqual(e.reservas, []);
});
