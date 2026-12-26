// Un estudio con el panel cerrado por no pagar: qué rutas dejan de contestar, a quién, y sobre todo a quién NO.
// Se llama a las rutas de verdad (las de `app/api`), con una base en memoria. No sale nada de la máquina: ni a Stripe
// ni a la cerradura (el arnés corta y apunta cualquier petición a otro sitio). Los datos son inventados.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  arrancarArnes, baseEnMemoria, comoEstudio, comoInstructora, estado, fueraDeLocal, reiniciar, retocar, usarBase, type BaseMemoria,
} from './stripe-mock-arnes.ts';
import { hoyEnEstudio } from '../utils.ts';

const RAIZ = join(import.meta.dirname, '../..');
const ENTORNO = { BILLING_ENFORCED: 'true', FOUNDING_GRATIS: '', STRIPE_PRICE_BASE: 'p-base', STRIPE_PRICE_ESTUDIO: 'p-estudio', STRIPE_PRICE_CADENA: 'p-cadena' };
const antes = Object.fromEntries(Object.keys(ENTORNO).map((k) => [k, process.env[k]]));
let Peticion: new (url: string, init?: RequestInit) => unknown;
before(async () => {
  await arrancarArnes();
  Object.assign(process.env, ENTORNO);
  Peticion = (await import('next/server.js')).NextRequest as unknown as typeof Peticion;
});
after(() => { for (const [k, v] of Object.entries(antes)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });

const CENTRO = 'st-centro';
const NORTE = 'st-norte';
const ROLES = ['PROPIETARIO', 'MANAGER', 'RECEPCION', 'INSTRUCTOR'] as const;
type Rol = typeof ROLES[number];
const EQUIPO: readonly Rol[] = ['PROPIETARIO', 'MANAGER', 'RECEPCION'];

/** Cada ruta que mira el cierre: qué se le manda y a quién le contesta con el panel abierto. */
const RUTAS: Record<string, { cuerpo: unknown; quien: readonly Rol[] }> = {
  'acceso/escanear': { cuerpo: { lectura: 'esto no es un QR' }, quien: EQUIPO },
  'acceso/decidir': { cuerpo: { escaneoId: 1, decision: 'DEJAR_PASAR' }, quien: EQUIPO },
  'acceso/puerta': { cuerpo: { escaneoId: 1 }, quien: EQUIPO },
  'integrations/kisi/abrir': { cuerpo: { reservaId: 'r-1' }, quien: EQUIPO },
  'gestion/negocio': { cuerpo: { que: 'cobros' }, quien: ['PROPIETARIO'] },
  'gestion/cliente': { cuerpo: { accion: 'opciones' }, quien: EQUIPO },
  'gestion/membresias': { cuerpo: {}, quien: EQUIPO },
};

const minutos = (n: number) => new Date(Date.now() + n * 60_000).toISOString();
const AL_DIA = { subscription_status: 'active' };
const CERRADO = { subscription_status: 'canceled' };

/** Dos estudios de la misma persona, cada uno con su dinero, su gente y su puerta. */
function preparar(centro: Record<string, unknown>, norte: Record<string, unknown> = AL_DIA): BaseMemoria {
  reiniciar();
  const deUno = (id: string, extra: Record<string, unknown>) => ({
    id, slug: id, nombre: id, plan: 'ESTUDIO', subscription_id: 'sub_1', cadena_id: null, stripe_customer_id: null, supresion_pedida_en: null,
    trial_ends_at: null, owner_auth_user_id: 'u-1', control_acceso_qr: true, ...extra,
  });
  const hoy = hoyEnEstudio();
  const recibo = (id: string, studio_id: string, socio_id: string, importe: number, estado: string) => ({
    id, studio_id, socio_id, concepto: 'Bono', importe, estado, fecha_vencimiento: hoy, fecha_cobro: estado === 'COBRADO' ? hoy : null,
    cobrado_en: estado === 'COBRADO' ? minutos(0) : null, fecha_devolucion: null, intentos_reintento: 0, metodo_cobro: 'EFECTIVO',
    importe_devuelto: null, reembolso_stripe_id: null, reembolso_solicitado_en: null,
  });
  const socio = (id: string, studio_id: string, nombre: string) => ({ id, studio_id, nombre, apellidos: null, borrado_en: null, fecha_alta: hoy });
  const plan = (id: string, studio_id: string, precio: number) => ({
    id, studio_id, nombre: id, descripcion: null, precio, tipo: 'BONO', sesiones: 10, activo: true, archivado_en: null,
  });
  const suscripcion = (id: string, studio_id: string, plan_id: string, socio_id: string) => ({
    id, studio_id, plan_id, socio_id, estado: 'ACTIVA', fecha_inicio: hoy, fecha_fin: null,
  });
  const db = baseEnMemoria({
    planes_tarifa: [plan('Bono de Centro', CENTRO, 90), { ...plan('Archivado de Centro', CENTRO, 50), archivado_en: hoy }, plan('Bono de Norte', NORTE, 54321)],
    suscripciones: [suscripcion('su-1', CENTRO, 'Bono de Centro', 'c-1'), suscripcion('su-2', NORTE, 'Bono de Norte', 'n-1')],
    plan_tipos_clase: [],
    studios: [deUno(CENTRO, centro), deUno(NORTE, norte)],
    recibos: [
      recibo('rc-1', CENTRO, 'c-1', 40, 'COBRADO'), recibo('rc-2', CENTRO, 'c-1', 15, 'PENDIENTE'),
      recibo('rc-3', NORTE, 'n-1', 98765, 'COBRADO'), recibo('rc-4', NORTE, 'n-1', 87654, 'PENDIENTE'),
    ],
    socios: [socio('c-1', CENTRO, 'Cliente de Centro'), socio('n-1', NORTE, 'Cliente de Norte')],
    sesiones: [{ id: 's-1', studio_id: CENTRO, instructor_id: 'i-1', inicio: minutos(-5), fin: minutos(50), cancelada: false, tipo_clase_id: null, sala_id: null }],
    reservas: [{ id: 'r-1', studio_id: CENTRO, sesion_id: 's-1', socio_id: 'c-1', estado: 'ASISTIDA', sesiones: { inicio: minutos(-5), fin: minutos(50), cancelada: false } }],
    accesos_escaneos: [{ id: 1, studio_id: CENTRO, ocurrido_en: minutos(0), resultado: 'PERMITIDO', motivo: 'RESERVA_CONFIRMADA', decision_de: null, socio_id: 'c-1', sesion_id: 's-1', reserva_id: 'r-1' }],
    integraciones: [{ studio_id: CENTRO, tipo: 'KISI', activo: true, config: { apiKey: 'clave-de-mentira', lockId: '1' } }],
  });
  usarBase(db);
  return db;
}

async function llamar(ruta: string, cuerpo: unknown) {
  const { POST } = await import(`../../app/api/${ruta}/route.ts`) as { POST: (req: never) => Promise<Response> };
  const res = await POST(new Peticion(`http://localhost:3001/api/${ruta}?studioId=${NORTE}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo),
  }) as never);
  return { status: res.status, json: await res.json() as Record<string, unknown> };
}
const deStripe = () => estado().peticiones.map((p) => `${p.metodo} ${p.ruta}`);
const alaPuerta = () => fueraDeLocal().filter((p) => /unlock/.test(p));
const deEstudios = (db: BaseMemoria) => db.consultas.filter((c) => c.startsWith('studios '));

for (const [ruta, { cuerpo, quien }] of Object.entries(RUTAS)) {
  test(`${ruta}: cerrado, no contesta a quien podría usarla; a los demás, el «no» de siempre`, async () => {
    for (const rol of ROLES) {
      const puede = quien.includes(rol);
      const db = preparar(CERRADO);
      comoEstudio({ userId: 'u-1', studioId: CENTRO, rol });
      const cerrado = await llamar(ruta, cuerpo);
      assert.equal(cerrado.status, puede ? 402 : 403, `${rol}, cerrado`);
      if (puede) assert.equal(cerrado.json.code, 'PANEL_CERRADO');
      assert.deepEqual(db.escrituras, [], `${rol}: no ha escrito nada`);
      assert.deepEqual(db.consultas.filter((c) => /^(recibos|socios|accesos_escaneos|integraciones|planes_tarifa|suscripciones) /.test(c)), [], `${rol}: no ha leído nada del estudio`);
      assert.deepEqual([...alaPuerta(), ...deStripe()], [], `${rol}: ni la puerta ni Stripe`);

      preparar(AL_DIA);
      const abierto = await llamar(ruta, cuerpo);
      // 502 es la cerradura, que aquí no contesta: se ha llegado hasta ella.
      if (puede) assert.ok(![401, 402, 403, 500].includes(abierto.status), `${rol}, al día: ${abierto.status}`);
      else assert.equal(abierto.status, 403, `${rol}, al día`);
    }
  });
}

test('la puerta: al día se intenta abrir; cerrado, no', async () => {
  for (const ruta of ['acceso/puerta', 'integrations/kisi/abrir']) {
    comoEstudio({ userId: 'u-1', studioId: CENTRO, rol: 'RECEPCION' });
    preparar(AL_DIA);
    await llamar(ruta, RUTAS[ruta].cuerpo);
    assert.equal(alaPuerta().length, 1, `${ruta}, al día`);
    preparar(CERRADO);
    await llamar(ruta, RUTAS[ruta].cuerpo);
    assert.equal(alaPuerta().length, 0, `${ruta}, cerrado`);
  }
});

test('el instructor, en la app del estudio: con el panel cerrado sigue leyendo QR y viendo su lista', async () => {
  for (const centro of [CERRADO, AL_DIA]) {
    const db = preparar(centro);
    comoEstudio({ userId: 'u-2', studioId: CENTRO, rol: 'INSTRUCTOR' });
    comoInstructora({ userId: 'u-2', studioId: CENTRO, instructorId: 'i-1' });
    const qr = await llamar('portal/instructora/escanear', { slug: CENTRO, sesionId: 's-1', accion: 'escanear', lectura: 'esto no es un QR' });
    assert.deepEqual([qr.status, qr.json.motivo], [200, 'QR_NO_RECONOCIDO']);
    assert.deepEqual(db.escrituras.map((e) => e.tabla), ['accesos_escaneos'], 'y queda apuntado');
    const lista = await llamar('portal/instructora/lista', { slug: CENTRO, sesionId: 's-1', accion: 'leer' });
    assert.equal(lista.status, 200);
    assert.deepEqual(deStripe(), []);
  }
});

test('negocio: la sede es la de la sesión; ni pidiéndola ni con otra abierta se ve lo de la otra', async () => {
  const pide = { que: 'cobros', studioId: NORTE, sede: NORTE };
  comoEstudio({ userId: 'u-1', studioId: CENTRO, rol: 'PROPIETARIO' });
  for (const que of ['portada', 'cobros', 'informes']) {
    const db = preparar(AL_DIA);
    const r = await llamar('gestion/negocio', { ...pide, que });
    assert.deepEqual([r.status, r.json.studioId], [200, CENTRO], que);
    if (que !== 'informes') assert.equal((r.json.ingresos as { hoy: number }).hoy, 40, que);
    assert.doesNotMatch(JSON.stringify(r.json), /Norte|98765|87654/, que);
    const consultas = db.consultas.filter((c) => !c.startsWith('studios '));
    assert.ok(consultas.length > 0, que);
    for (const c of consultas) assert.ok(c.includes(`studio_id=${CENTRO}`), `${que}: ${c}`);
  }

  // La suya, cerrada: que la otra esté al día no la abre, ni al revés.
  preparar(CERRADO, AL_DIA);
  assert.equal((await llamar('gestion/negocio', pide)).status, 402);
  preparar(AL_DIA, CERRADO);
  assert.equal((await llamar('gestion/negocio', pide)).status, 200);
});

test('membresías: las de la sede de la sesión, sin las archivadas y sin decir quién las tiene', async () => {
  for (const rol of EQUIPO) {
    comoEstudio({ userId: 'u-1', studioId: CENTRO, rol });
    const db = preparar(AL_DIA);
    const r = await llamar('gestion/membresias', { studioId: NORTE });
    assert.deepEqual([r.status, r.json.studioId], [200, CENTRO], rol);
    assert.deepEqual((r.json.membresias as Array<{ nombre: string; precio: number; clientes: number }>).map((m) => [m.nombre, m.precio, m.clientes]), [['Bono de Centro', 90, 1]], rol);
    assert.doesNotMatch(JSON.stringify(r.json), /Norte|54321|c-1/, rol);
    const consultas = db.consultas.filter((c) => !c.startsWith('studios '));
    assert.ok(consultas.length >= 3, rol);
    for (const c of consultas) assert.ok(c.includes(`studio_id=${CENTRO}`), `${rol}: ${c}`);
    assert.deepEqual(db.escrituras, [], rol);
  }
});

test('cerrar unos días con otra sede delante no toca ninguna: ni la de la pantalla ni la activa', async () => {
  for (const rol of ['PROPIETARIO', 'MANAGER'] as const) {
    const db = preparar(AL_DIA);
    comoEstudio({ userId: 'u-1', studioId: CENTRO, rol });
    const r = await llamar('cierres', { desde: '2099-08-10', hasta: '2099-08-11', motivo: '', studioId: NORTE });
    assert.equal(r.status, 409, rol);
    assert.deepEqual(db.escrituras, [], rol);
  }
});

test('un fallo de paso no cierra nada, igual que en el panel: sin leer el estudio o sin respuesta de Stripe', async () => {
  comoEstudio({ userId: 'u-1', studioId: CENTRO, rol: 'PROPIETARIO' });
  for (const ruta of ['gestion/negocio', 'acceso/decidir']) {
    const { cuerpo } = RUTAS[ruta];
    const sinEstudio = preparar(CERRADO);
    const cliente = sinEstudio.cliente as { from: (t: string) => unknown };
    const { from } = cliente;
    cliente.from = (t) => from(t === 'studios' ? 'sin_filas' : t);
    assert.notEqual((await llamar(ruta, cuerpo)).status, 402, `${ruta}: sin leer el estudio`);

    preparar({ ...CERRADO, stripe_customer_id: 'cus_inventado' });
    // Con stripe-mock (en la CI) contesta un 500; sin él (en local), no hay nadie: lo mismo para quien pregunta.
    retocar(() => ({ __estado: 500, error: { message: 'caído' } }));
    assert.notEqual((await llamar(ruta, cuerpo)).status, 402, `${ruta}: Stripe caído`);
    // Lo mínimo para saberlo, sin repetir: sus suscripciones y sus pagos abiertos, a la vez (la ruta sigue con el primer fallo).
    for (let i = 0; i < 500 && deStripe().length < 2; i++) await new Promise((r) => { setTimeout(r, 10); });
    assert.deepEqual(deStripe().toSorted(), ['GET /v1/checkout/sessions', 'GET /v1/subscriptions'], ruta);
    assert.deepEqual(fueraDeLocal(), []);
  }
});

test('a quien paga no se le hace esperar: una lectura de su estudio y ninguna pregunta a Stripe; sin cobro forzoso, ni eso', async () => {
  comoEstudio({ userId: 'u-1', studioId: CENTRO, rol: 'PROPIETARIO' });
  for (const [forzoso, lecturas] of [['true', 1], ['', 0]] as const) {
    process.env.BILLING_ENFORCED = forzoso;
    try {
      const db = preparar({ ...AL_DIA, stripe_customer_id: 'cus_inventado' });
      assert.equal((await llamar('gestion/negocio', { que: 'portada' })).status, 200);
      assert.equal(deEstudios(db).length, lecturas);
      assert.deepEqual(deStripe(), []);
    } finally { process.env.BILLING_ENFORCED = 'true'; }
  }
});

const ficheros = (dir: string) => readdirSync(join(RAIZ, dir), { recursive: true, encoding: 'utf8' })
  .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f)).map((f) => `${dir}/${f}`);
const codigo = (f: string) => readFileSync(join(RAIZ, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

test('quién mira el cierre es una lista cerrada: nada de la alumna, del instructor ni del widget', () => {
  const miran = [...ficheros('app'), ...ficheros('lib'), ...ficheros('components')]
    .filter((f) => /\b(bloqueoPanelCerrado|panelCerrado|estadoDelPanel)\b/.test(codigo(f))).sort();
  assert.deepEqual(miran, [
    ...Object.keys(RUTAS).map((r) => `app/api/${r}/route.ts`), 'app/api/billing/status/route.ts', 'lib/billing/billing-guard.ts', 'lib/billing/estado-panel.ts',
  ].sort());
  // Y sus pantallas no llaman a ninguna de esas rutas.
  const llaman = [...ficheros('app/portal'), ...ficheros('app/app'), ...ficheros('components/student'), ...ficheros('lib/student')]
    .filter((f) => /\/api\/(acceso\/|integrations\/kisi\/abrir|gestion\/|billing\/status)/.test(codigo(f)));
  assert.deepEqual(llaman, []);
});
