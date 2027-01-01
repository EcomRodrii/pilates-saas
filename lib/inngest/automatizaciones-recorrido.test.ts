// El recorrido entero de un estudio por la cola: despachador → cron → ruta real → cola → cola-tick →
// trabajador → correo. Corren el código de la app y sus clientes; dobles son la base (PostgREST y las
// funciones de la cola, cuyo SQL se prueba aparte en supabase/tests), Resend y el servidor de eventos.
// Lo que Inngest llegaría a guardar (eventos, nombres y resultados de paso, salidas y errores) se apunta.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { hoyEnEstudio, masDias } from '../utils.ts';

Object.assign(process.env, {
  NEXT_PUBLIC_SUPABASE_URL: 'http://supabase.falso', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'ficticia',
  SUPABASE_SERVICE_ROLE_KEY: 'ficticia', SUPABASE_CRON_SECRET: 'secreto-ficticio',
  RESEND_API_KEY: 're_ficticia', OAUTH_STATE_SECRET: 'secreto-de-test', SUSTITUCION_TOKEN_SECRET: 'secreto-de-test',
});

const PILOTO = 'st-piloto';
const RESTO = 'st-resto';
process.env.COLA_FRANJA_UTC = '0-24'; // la prueba corre a cualquier hora
const hoy = hoyEnEstudio(new Date());
// Todo lo que identifica al estudio elegido o a su alumna.
const DEL_PILOTO = /st-piloto|soc-piloto|regla-piloto|alumna-piloto|Piloto/i;

const { textoConsentimientoMarketing } = await import('../legal-textos.ts');

type Fila = Record<string, unknown>;
type Tarea = {
  id: string; tipo: string; clave: string; carga: Fila; pasos: Fila; estado: string; intentos: number;
  ficha: string | null; disponibleEn: number; codigo: string | null;
};
let tablas: Record<string, Fila[]>;
let cola: Tarea[];
let envios: { para: string; clave: string }[];
let entregados: Map<string, string>;
let inngestRecibe: unknown[];
let fallos: Record<string, number>;

/** Falla las próximas `veces` llamadas de esa escritura o función. */
const fallara = (que: string) => (fallos[que] ?? 0) > 0 && fallos[que]-- > 0;

function sembrar(id: string, nombre: string, sufijo: string) {
  tablas.studios.push({ id, nombre, suspendido_en: null, color_primario: null, logo_url: null });
  tablas.automation_rules.push({
    id: `regla-${sufijo}`, studio_id: id, nombre: 'Bienvenida', descripcion: '', icono: '', trigger: 'NUEVA_SOCIA',
    condicion: {}, pasos: [], activa: true, ejecutada_veces: 0, ultima_ejecucion: null, creada_en: '2026-01-01T00:00:00.000Z',
  });
  tablas.socios.push({
    id: `soc-${sufijo}`, studio_id: id, nombre: 'Alumna', apellidos: 'Ficticia', email: `alumna-${sufijo}@tentare.app`,
    fecha_alta: masDias(hoy, -3), activo: true, excluir_de_perfilado: false, consentimiento_marketing_texto: textoConsentimientoMarketing({ nombre }),
  });
}

beforeEach(() => {
  tablas = { studios: [], automation_rules: [], socios: [], automation_logs: [], automatizaciones: [] };
  sembrar(PILOTO, 'Piloto', 'piloto');
  sembrar(RESTO, 'Resto', 'resto');
  cola = []; envios = []; entregados = new Map(); inngestRecibe = []; fallos = {};
  delete process.env.COLA_AUTOMATIZACIONES; delete process.env.COLA_ESTUDIOS;
});

// ── La base: las funciones de cola-tareas.sql en memoria y PostgREST con filtros ──
const viva = (t: Tarea) => t.estado === 'pendiente' || t.estado === 'en_curso';
const propia = (p: Fila) => cola.find(t => t.id === p.p_id && t.ficha === p.p_ficha && t.estado === 'en_curso');
const RPC: Record<string, (p: Fila) => unknown> = {
  cola_encolar_dia: p => {
    if (cola.some(t => t.tipo === p.p_tipo && t.clave === p.p_clave)) return false;
    cola.push({
      id: `t${cola.length}`, tipo: String(p.p_tipo), clave: String(p.p_clave), carga: p.p_carga as Fila, pasos: {},
      estado: 'pendiente', intentos: 0, ficha: null, disponibleEn: 0, codigo: null,
    });
    return true;
  },
  cola_reclamar: p => {
    const t = cola.find(x => x.tipo === p.p_tipo && x.estado === 'pendiente' && x.disponibleEn <= Date.now());
    if (!t) return null;
    t.estado = 'en_curso'; t.intentos++; t.ficha = `f${t.intentos}-${Math.random()}`;
    return { id: t.id, tipo: t.tipo, carga: t.carga, pasos: structuredClone(t.pasos), intentos: t.intentos, ficha: t.ficha };
  },
  cola_guardar_paso: p => {
    const t = propia(p);
    if (!t) return false;
    t.pasos[String(p.p_paso)] = p.p_valor; t.intentos = 1;
    return true;
  },
  cola_completar: p => {
    const t = propia(p);
    if (!t) return false;
    Object.assign(t, { estado: 'hecha', carga: {}, pasos: {}, ficha: null });
    return true;
  },
  cola_soltar: p => {
    const t = propia(p);
    if (!t) return false;
    Object.assign(t, {
      estado: p.p_muerto ? 'muerta' : 'pendiente', disponibleEn: Date.now() + Number(p.p_espera_s) * 1000,
      codigo: p.p_codigo, ficha: null,
    });
    return true;
  },
  cola_proximo_en_s: () => {
    const vivas = cola.filter(viva);
    return vivas.length ? Math.max(0, Math.ceil((Math.min(...vivas.map(t => t.disponibleEn)) - Date.now()) / 1000)) : null;
  },
};

function cumple(f: Fila, campo: string, filtro: string): boolean {
  const punto = filtro.indexOf('.');
  const op = filtro.slice(0, punto), v = filtro.slice(punto + 1);
  if (!(campo in f)) return true;
  const x = String(f[campo]);
  if (op === 'eq') return x === v;
  if (op === 'in') return v.slice(1, -1).split(',').map(s => s.replaceAll('"', '')).includes(x);
  if (op === 'like') return x.endsWith(v.replace(/^[%*]/, ''));
  if (op === 'gte') return Date.parse(x) >= Date.parse(v);
  if (op === 'lt') return Date.parse(x) < Date.parse(v);
  return true;
}

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });

globalThis.fetch = (async (entrada: string | URL | Request, init: RequestInit = {}) => {
  const req = new Request(entrada as never, init);
  const url = new URL(req.url);
  const cuerpo = req.method === 'GET' || req.method === 'HEAD' ? null : await req.text();

  if (url.host === 'api.resend.com') {
    const clave = req.headers.get('idempotency-key') ?? '';
    assert.ok(clave, 'todo correo lleva clave de idempotencia');
    const para = [JSON.parse(cuerpo!).to].flat().join();
    envios.push({ para, clave });
    if (!entregados.has(clave)) entregados.set(clave, para);
    return json({ id: clave });
  }
  assert.equal(url.host, 'supabase.falso', 'nada sale fuera');

  const [, , , ...resto] = url.pathname.split('/');
  if (resto[0] === 'rpc') {
    const fn = resto[1];
    if (fallara(fn)) return json({ message: 'fallo simulado' }, 500);
    return json(RPC[fn] ? RPC[fn](cuerpo ? JSON.parse(cuerpo) : {}) : null);
  }
  const tabla = resto[0];
  if (tabla === 'cola_tareas') {
    const patron = (url.searchParams.get('clave') ?? '').replace(/^like\.[%*]/, '');
    return json(cola.filter(t => t.tipo === 'automatizaciones' && t.clave.endsWith(patron)).map(t => ({ clave: t.clave })));
  }
  const filas = tablas[tabla] ?? [];
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    if (fallara(tabla)) return json({ message: 'fallo simulado' }, 500);
    if (tabla === 'automation_logs' && req.method === 'POST') {
      for (const fila of [JSON.parse(cuerpo!)].flat() as Fila[]) {
        const previo = tablas.automation_logs.findIndex(l => l.id === fila.id);
        if (previo >= 0) tablas.automation_logs[previo] = fila; else tablas.automation_logs.push(fila);
      }
    }
    return new Response(null, { status: 201 });
  }
  const sinFiltro = ['select', 'order', 'limit', 'offset', 'on_conflict', 'columns', 'or'];
  let sale = filas.filter(f => [...url.searchParams].every(([k, v]) => sinFiltro.includes(k) || cumple(f, k, v)));
  const desde = Number(url.searchParams.get('offset') ?? 0);
  sale = sale.slice(desde, desde + Number(url.searchParams.get('limit') ?? 1000));
  if (req.headers.get('accept')?.includes('vnd.pgrst.object')) {
    return sale[0] ? json(sale[0]) : json({ code: 'PGRST116', message: 'sin filas' }, 406);
  }
  return json(sale);
}) as typeof fetch;

// ── Inngest: se apunta todo lo que guardaría ──
const { inngest } = await import('./client.ts');
(inngest as unknown as { send: (e: unknown) => Promise<unknown> }).send = async e => { inngestRecibe.push(e); return { ids: [] }; };
const automatizaciones = await import('./automatizaciones.ts');
const { colaTick } = await import('./cola-tick.ts');
const { POST } = await import('../../app/api/cron/cola-automatizaciones/route.ts');
const { NextRequest } = await import('next/server');

type Funcion = { fn: (ctx: { step: unknown; event?: unknown }) => Promise<unknown> };
type Evento = { name: string; data: Fila };

async function ejecutar(f: unknown, event?: Evento) {
  const eventos: Evento[] = [];
  const step = {
    async run<T>(id: string, fn: () => Promise<T>) {
      try {
        const v = await fn();
        inngestRecibe.push({ paso: id, resultado: v });
        return v;
      } catch (e) {
        inngestRecibe.push({ paso: id, error: `${(e as Error).message}\n${(e as Error).stack}` });
        throw e;
      }
    },
    async sendEvent(id: string, e: Evento | Evento[]) { eventos.push(...[e].flat()); inngestRecibe.push({ paso: id, eventos: e }); },
    async sleep() {},
  };
  try {
    const salida = await (f as Funcion).fn({ step, event });
    inngestRecibe.push({ salida });
    return { eventos, salida, error: null };
  } catch (e) {
    inngestRecibe.push({ error: `${(e as Error).message}\n${(e as Error).stack}` });
    return { eventos, salida: null, error: e as Error };
  }
}

/** Las 07:00: el despachador y, por cada evento que emite, la función de estudio de Inngest. */
async function pasadaDeInngest() {
  const d = await ejecutar(automatizaciones.automatizacionesDispatcher);
  for (const e of d.eventos.filter(x => x.name !== 'cola/tick')) {
    const r = await ejecutar(automatizaciones.procesarEstudioAutomatizaciones, e);
    assert.ifError(r.error);
  }
  // Lo ya emitido corre aunque el despachador termine en fallo.
  if (d.error) throw d.error;
}

async function cron() {
  const res = await POST(new NextRequest('http://app.falsa/api/cron/cola-automatizaciones', {
    method: 'POST', headers: { authorization: 'Bearer secreto-ficticio' },
  }));
  return { status: res.status, cuerpo: await res.json() };
}
const tick = async () => (await ejecutar(colaTick)).salida as Record<string, number>;

function encender() {
  process.env.COLA_AUTOMATIZACIONES = 'on';
  process.env.COLA_ESTUDIOS = `${PILOTO}@${hoy}`;
}
const paraCada = () => [...entregados.values()].sort();
const AMBAS = ['alumna-piloto@tentare.app', 'alumna-resto@tentare.app'];
/** Lo propio del otro estudio en lo que Inngest guarda (su evento, sus pasos y su salida), sin horas. */
const delResto = () => JSON.stringify(inngestRecibe.flatMap(x => {
  const r = x as { eventos?: Evento | Evento[]; salida?: Fila | null; paso?: string };
  if (r.eventos) return [r.eventos].flat().filter(e => e.data.studioId === RESTO);
  if (r.salida) return r.salida.studioId === RESTO ? [r] : [];
  return r.paso && r.paso !== 'list-studios-con-hora' && /(regla|soc)-resto/.test(JSON.stringify(r)) ? [r] : [];
})).replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g, 'HORA');

test('control: apagada, los dos estudios van por Inngest y el elegido aparece en lo que guarda', async () => {
  await pasadaDeInngest();
  assert.deepEqual(paraCada(), AMBAS);
  assert.match(JSON.stringify(inngestRecibe), DEL_PILOTO);
  assert.deepEqual(await cron(), { status: 200, cuerpo: { modo: 'off' } });
  assert.deepEqual(cola, []);
});

test('encendida: el elegido sale entero de Inngest, recibe su aviso y el otro queda igual que apagada', async () => {
  await pasadaDeInngest();
  const antes = delResto();
  const correosAntes = envios.filter(e => e.para.includes('resto')).length;
  tablas.automation_logs = []; envios = []; entregados = new Map(); inngestRecibe = [];

  encender();
  await pasadaDeInngest();
  // El cron ejecuta él la tarea: sin despertador de Inngest y sin mandarle nada.
  const enInngest = inngestRecibe.length;
  assert.deepEqual(await cron(), { status: 200, cuerpo: { creadas: 0 } });
  assert.equal(inngestRecibe.length, enInngest);

  assert.deepEqual(paraCada(), AMBAS);
  assert.equal(envios.filter(e => e.para.includes('resto')).length, correosAntes);
  assert.doesNotMatch(JSON.stringify(inngestRecibe), DEL_PILOTO);
  // Su evento, sus pasos (lote y contadores) y su salida: idénticos.
  assert.ok((JSON.parse(antes) as unknown[]).length >= 4, antes);
  assert.equal(delResto(), antes);
  assert.deepEqual(cola.map(t => [t.clave, t.estado, t.carga]), [[`${PILOTO}@${hoy}`, 'hecha', {}]]);
});

test('con Inngest sin cuota: el cron encola, ejecuta y entrega sin llamarle', async () => {
  encender();
  const enviar = (inngest as unknown as { send: unknown }).send;
  (inngest as unknown as { send: () => Promise<never> }).send = async () => { throw new Error('cuota agotada'); };
  try {
    assert.deepEqual(await cron(), { status: 200, cuerpo: { creadas: 1 } });
  } finally { (inngest as unknown as { send: unknown }).send = enviar; }
  assert.deepEqual(envios.map(e => e.para), ['alumna-piloto@tentare.app']);
  assert.deepEqual(cola.map(t => t.estado), ['hecha']);
});

test('falla el encolado de las 07:00: el cron crea la tarea una vez y el aviso sale una vez', async () => {
  encender();
  fallos.cola_encolar_dia = 1;
  await assert.rejects(pasadaDeInngest(), /cola_no_disponible/);
  assert.deepEqual(cola, []);
  // El reparto salió antes del fallo: el otro estudio ya tiene su aviso.
  assert.deepEqual(paraCada(), ['alumna-resto@tentare.app']);

  assert.deepEqual(await cron(), { status: 200, cuerpo: { creadas: 1 } });
  assert.deepEqual(await cron(), { status: 200, cuerpo: { creadas: 0 } });
  await tick();
  await cron();
  await tick();
  assert.equal(cola.length, 1);
  assert.deepEqual(envios.map(e => e.para).sort(), AMBAS);
  assert.doesNotMatch(JSON.stringify(inngestRecibe), DEL_PILOTO);
});

test('el correo sale y falla el registro: el reintento repite la llamada con la MISMA clave, una sola entrega', async () => {
  encender();
  await automatizaciones.encolarAutomatizacionesDelDia();
  fallos.automation_logs = 1;
  assert.equal((await tick()).reintentos, 1);
  assert.equal(cola[0].codigo, 'paso_fallido');
  assert.equal((await tick()).reclamados, 0, 'espera antes de reintentar');
  cola[0].disponibleEn = 0;
  assert.equal((await tick()).completados, 1);

  assert.equal(envios.length, 2);
  assert.equal(new Set(envios.map(e => e.clave)).size, 1);
  assert.equal(entregados.size, 1);
  assert.equal(tablas.automation_logs.length, 1);
  assert.doesNotMatch(JSON.stringify(inngestRecibe), DEL_PILOTO);
});

test('el correo y el registro salen y falla guardar el paso: el reintento ya no llama al proveedor', async () => {
  encender();
  await automatizaciones.encolarAutomatizacionesDelDia();
  // El primer guardado es el de la hora; se deja pasar y falla el del lote.
  const guardar = RPC.cola_guardar_paso;
  let fallado = false;
  RPC.cola_guardar_paso = p => {
    if (!fallado && String(p.p_paso).startsWith('procesar-lote')) { fallado = true; return false; }
    return guardar(p);
  };
  try {
    assert.equal((await tick()).perdidos, 1);
    // Quien perdió su plazo no escribe; se retoma al vencer.
    Object.assign(cola[0], { estado: 'pendiente', ficha: null, disponibleEn: 0 });
    assert.equal((await tick()).completados, 1);
  } finally { RPC.cola_guardar_paso = guardar; }
  assert.equal(envios.length, 1);
  assert.equal(entregados.size, 1);
});
