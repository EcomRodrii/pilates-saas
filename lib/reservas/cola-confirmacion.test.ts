// La cola del correo «Reserva confirmada» de punta a punta: el código real (cola, datos, plantilla y envío) contra una
// base de datos y un Resend simulados en `fetch`. No sale ni una petición a la red. El Resend simulado sigue su
// idempotencia documentada: misma clave y mismo cuerpo devuelve el primer envío; con otro cuerpo, 409.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';

process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'https://example.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'dummy-anon-key-for-ci';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'dummy-service-role-key-for-ci';
process.env.RESEND_API_KEY = 're_prueba';

const ESTUDIO = 'estudio-prueba';
const TABLA = 'correo_confirmacion_reserva';
type Fila = Record<string, unknown>;

// ── Base de datos ────────────────────────────────────────────────────────────
const bd: Record<string, Fila[]> = {};
/** Devuelve `true` para que esa operación falle. */
let falla: (tabla: string, metodo: string, cuerpo: Fila | null) => boolean = () => false;

function casa(fila: Fila, q: URLSearchParams): boolean {
  for (const [columna, filtro] of q) {
    if (['select', 'order', 'limit', 'on_conflict', 'offset', 'columns'].includes(columna)) continue;
    const punto = filtro.indexOf('.');
    const [op, valor] = [filtro.slice(0, punto), filtro.slice(punto + 1)];
    const v = String(fila[columna]);
    if (op === 'eq' && v !== valor) return false;
    if (op === 'neq' && v === valor) return false;
    if (op === 'lt' && !(v < valor)) return false;
    if (op === 'lte' && !(v <= valor)) return false;
    if (op === 'in' && !valor.slice(1, -1).split(',').map((x) => x.replace(/"/g, '')).includes(v)) return false;
  }
  return true;
}

const responder = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });

function postgrest(url: URL, init: RequestInit): Response {
  const tabla = url.pathname.split('/').pop()!;
  const metodo = init.method ?? 'GET';
  const cuerpo = init.body ? JSON.parse(String(init.body)) as Fila : null;
  if (falla(tabla, metodo, cuerpo)) return responder({ message: `fallo simulado en ${tabla}` }, 500);
  const filas = (bd[tabla] ??= []);
  const cabeceras = new Headers(init.headers);
  let salida: Fila[] = [];
  if (metodo === 'POST') {
    const nueva: Fila = tabla === TABLA
      ? { estado: 'PENDIENTE', intentos: 0, mensaje: null, primer_envio_en: null, envio_id: null, ultimo_error: null, creada_en: ahora(), proximo_intento_en: ahora(120_000), ...cuerpo }
      : { ...cuerpo };
    if (!(tabla === TABLA && filas.some((f) => f.reserva_id === nueva.reserva_id))) filas.push(nueva);
    salida = [nueva];
  } else {
    salida = filas.filter((f) => casa(f, url.searchParams));
    if (metodo === 'PATCH') for (const f of salida) Object.assign(f, structuredClone(cuerpo));
    if (metodo === 'DELETE') bd[tabla] = filas.filter((f) => !salida.includes(f));
  }
  if (cabeceras.get('accept')?.includes('pgrst.object')) {
    return salida.length === 1 ? responder(salida[0]) : responder({ code: 'PGRST116', message: 'sin filas', details: 'Results contain 0 rows' }, 406);
  }
  return responder(salida);
}

// ── Resend ───────────────────────────────────────────────────────────────────
const resend = {
  entregas: [] as { to: string; html: string; clave: string }[],
  claves: new Map<string, { cuerpo: string; id: string }>(),
  llamadas: 0,
  /** `caido`: no acepta nada. `mudo`: acepta y entrega, pero la respuesta nunca llega. */
  modo: 'bien' as 'bien' | 'caido' | 'mudo',
};

function proveedor(init: RequestInit): Response {
  resend.llamadas++;
  if (resend.modo === 'caido') return responder({ name: 'internal_server_error', message: 'caído', statusCode: 500 }, 500);
  const cuerpo = String(init.body);
  const clave = new Headers(init.headers).get('idempotency-key')!;
  let envio = resend.claves.get(clave);
  if (envio && envio.cuerpo !== cuerpo) return responder({ name: 'invalid_idempotent_request', message: 'otro cuerpo', statusCode: 409 }, 409);
  if (!envio) {
    envio = { cuerpo, id: `envio-${resend.claves.size + 1}` };
    resend.claves.set(clave, envio);
    const m = JSON.parse(cuerpo) as { to: string[]; html: string };
    resend.entregas.push({ to: m.to[0], html: m.html, clave });
  }
  if (resend.modo === 'mudo') throw new TypeError('fetch failed');
  return responder({ id: envio.id });
}

globalThis.fetch = (async (entrada: string | URL | Request, init: RequestInit = {}) => {
  const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
  if (url.hostname === 'api.resend.com') return proveedor(init);
  if (url.pathname.startsWith('/rest/v1/')) return postgrest(url, init);
  return responder({});
}) as typeof fetch;

const { anotarConfirmacion, cerrarSinEnviar, procesarConfirmacion } = await import('./cola-confirmacion.ts');
const { barrerCorreosDeConfirmacion } = await import('@/lib/db/supabase-data-admin');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, 'service', { auth: { persistSession: false } });

// ── Utilidades ───────────────────────────────────────────────────────────────
function ahora(mas = 0) { return new Date(Date.now() + mas).toISOString(); }
const DIA = 86_400_000;

function preparar() {
  for (const k of Object.keys(bd)) delete bd[k];
  Object.assign(bd, {
    studios: [{ id: ESTUDIO, nombre: 'Estudio de prueba', slug: 'estudio-de-prueba', direccion: 'Calle Mayor 1', ciudad: 'Almería', cancelacion_ventana_horas: 12 }],
    socios: [{ id: 'socia-1', studio_id: ESTUDIO, nombre: 'Ana', email: 'ana@estudio-prueba.es' }],
    sesiones: [{ id: 'ses-1', studio_id: ESTUDIO, inicio: ahora(7 * DIA), cancelada: false, tipo_clase_id: 'tipo-1', sala_id: 'sala-1', instructor_id: null }],
    tipos_clase: [{ id: 'tipo-1', studio_id: ESTUDIO, nombre: 'Reformer' }],
    salas: [{ id: 'sala-1', nombre: 'Sala 1' }],
    plantillas_email: [], reservas: [], [TABLA]: [],
  });
  falla = () => false;
  resend.entregas = []; resend.claves.clear(); resend.llamadas = 0; resend.modo = 'bien';
}
const reservar = (estado = 'CONFIRMADA', id = 'res-1', studio = ESTUDIO) =>
  bd.reservas.push({ id, studio_id: studio, estado, sesion_id: 'ses-1', socio_id: 'socia-1' });
const anotar = (id = 'res-1') => anotarConfirmacion(admin, { studioId: ESTUDIO, reservaId: id }, () => {});
const fila = () => bd[TABLA][0];
/** El barrido, como si ya hubiera llegado la hora del siguiente intento. */
async function barrer() {
  for (const f of bd[TABLA]) f.proximo_intento_en = ahora(-1000);
  return barrerCorreosDeConfirmacion(admin);
}

// ── Casos ────────────────────────────────────────────────────────────────────
test('caída ANTES de crear la reserva: no se envía nada y la intención huérfana se cierra', async () => {
  preparar();
  await anotar();
  assert.deepEqual(await barrer(), { espera: 1 });
  fila().creada_en = ahora(-20 * 60_000);
  assert.deepEqual(await barrer(), { descartada: 1 });
  assert.equal(resend.llamadas, 0);
  assert.equal(fila().ultimo_error, 'sin-reserva');
});

test('caída DESPUÉS de confirmar y antes de enviar: el barrido lo manda, una vez, y borra el mensaje', async () => {
  preparar();
  await anotar();
  reservar();
  assert.deepEqual(await barrer(), { enviada: 1 });
  assert.equal(resend.entregas.length, 1);
  assert.equal(resend.entregas[0].clave, 'reserva-res-1');
  assert.match(resend.entregas[0].html, /Calle Mayor 1/);
  assert.equal(fila().estado, 'ENVIADA');
  assert.equal(fila().mensaje, null);
  // Webhook repetido más tarde: ni fila nueva ni segundo correo.
  await anotar();
  await barrer();
  assert.equal(bd[TABLA].length, 1);
  assert.equal(resend.entregas.length, 1);
});

test('proveedor caído: queda pendiente con el mensaje guardado y sale al recuperarse', async () => {
  preparar();
  await anotar();
  reservar();
  resend.modo = 'caido';
  assert.deepEqual(await barrer(), { reintentara: 1 });
  assert.equal(fila().estado, 'PENDIENTE');
  assert.equal(fila().intentos, 1);
  assert.ok(fila().mensaje);
  assert.ok(Date.parse(String(fila().proximo_intento_en)) > Date.now());
  resend.modo = 'bien';
  assert.deepEqual(await barrer(), { enviada: 1 });
  assert.equal(resend.entregas.length, 1);
});

test('aceptado sin respuesta: el reintento repite clave y contenido aunque el estudio haya cambiado textos', async () => {
  preparar();
  await anotar();
  reservar();
  resend.modo = 'mudo';
  assert.deepEqual(await barrer(), { reintentara: 1 });
  bd.studios[0].direccion = 'Otra calle 9';
  resend.modo = 'bien';
  assert.deepEqual(await barrer(), { enviada: 1 });
  assert.equal(resend.entregas.length, 1);
  assert.equal(fila().envio_id, 'envio-1');
  assert.equal(fila().ultimo_error, null);
});

test('caída entre la aceptación y marcarlo como enviado: se repite el mismo envío, sin duplicar', async () => {
  preparar();
  await anotar();
  reservar();
  falla = (tabla, metodo, cuerpo) => tabla === TABLA && metodo === 'PATCH' && cuerpo?.estado === 'ENVIADA';
  await barrer();
  assert.equal(fila().estado, 'PENDIENTE');
  falla = () => false;
  assert.deepEqual(await barrer(), { enviada: 1 });
  assert.equal(resend.entregas.length, 1);
  assert.equal(fila().envio_id, 'envio-1');
});

test('pasadas las 24 h de la clave no se reenvía: queda como incidencia', async () => {
  preparar();
  await anotar();
  reservar();
  resend.modo = 'mudo';
  await barrer();
  resend.modo = 'bien';
  fila().primer_envio_en = ahora(-25 * 3_600_000);
  const antes = resend.llamadas;
  assert.deepEqual(await barrer(), { fallida: 1 });
  assert.equal(resend.llamadas, antes);
  assert.equal(fila().estado, 'FALLIDA');
  assert.match(String(fila().ultimo_error), /fuera de plazo/);
  assert.equal(fila().mensaje, null);
});

test('se agotan los reintentos: FALLIDA, no en bucle', async () => {
  preparar();
  await anotar();
  reservar();
  resend.modo = 'caido';
  for (let i = 0; i < 10; i++) await barrer();
  assert.equal(fila().estado, 'FALLIDA');
  assert.equal(fila().intentos, 7);
});

test('no se envía si está cancelada, la clase anulada, la reserva es de otro estudio o está apagado', async () => {
  for (const caso of ['cancelada', 'clase', 'otro-estudio', 'apagado']) {
    preparar();
    await anotar();
    if (caso === 'otro-estudio') { reservar('CONFIRMADA', 'res-1', 'estudio-ajeno'); fila().creada_en = ahora(-20 * 60_000); }
    else reservar(caso === 'cancelada' ? 'CANCELADA' : 'CONFIRMADA');
    if (caso === 'clase') bd.sesiones[0].cancelada = true;
    if (caso === 'apagado') bd.plantillas_email.push({ studio_id: ESTUDIO, tipo: 'reserva', enviar: false });
    assert.deepEqual(await barrer(), { descartada: 1 }, caso);
    assert.equal(resend.llamadas, 0, caso);
  }
});

test('cancelada DESPUÉS de un fallo: el reintento no manda una confirmación obsoleta', async () => {
  preparar();
  await anotar();
  reservar();
  resend.modo = 'caido';
  await barrer();
  bd.reservas[0].estado = 'CANCELADA';
  resend.modo = 'bien';
  assert.deepEqual(await barrer(), { descartada: 1 });
  assert.equal(resend.entregas.length, 0);
});

test('si la clase se mueve entre intentos no sale el texto viejo: a revisión', async () => {
  preparar();
  await anotar();
  reservar();
  resend.modo = 'caido';
  await barrer();
  bd.sesiones[0].inicio = ahora(9 * DIA);
  resend.modo = 'bien';
  assert.deepEqual(await barrer(), { fallida: 1 });
  assert.equal(resend.entregas.length, 0);
});

test('si no se puede leer la preferencia del estudio (o la reserva), no se envía y se vuelve a mirar', async () => {
  for (const tabla of ['plantillas_email', 'reservas', 'socios', 'sesiones']) {
    preparar();
    await anotar();
    reservar();
    falla = (t, metodo) => t === tabla && metodo === 'GET';
    assert.deepEqual(await barrer(), { reintentara: 1 }, tabla);
    assert.equal(resend.llamadas, 0, tabla);
    falla = () => false;
    assert.deepEqual(await barrer(), { enviada: 1 }, tabla);
  }
});

test('pendiente de aprobación: espera sin gastar intentos y sale al aprobarla', async () => {
  preparar();
  await anotar();
  reservar('PENDIENTE_APROBACION');
  assert.deepEqual(await barrer(), { espera: 1 });
  assert.equal(fila().intentos, 0);
  bd.reservas[0].estado = 'CONFIRMADA';
  assert.deepEqual(await barrer(), { enviada: 1 });
});

test('en lista de espera aguarda: sale al aceptar la plaza y se cierra si la clase empieza antes', async () => {
  preparar();
  await anotar();
  reservar('LISTA_ESPERA');
  assert.deepEqual(await barrer(), { espera: 1 });
  assert.equal(resend.llamadas, 0);
  bd.reservas[0].estado = 'CONFIRMADA';
  assert.deepEqual(await barrer(), { enviada: 1 });

  preparar();
  await anotar();
  reservar('LISTA_ESPERA');
  bd.sesiones[0].inicio = ahora(-1000);
  assert.deepEqual(await barrer(), { descartada: 1 });
  assert.equal(resend.llamadas, 0);
});

test('si sube sola de la lista de espera (que ya avisa) no se suma la confirmación', async () => {
  preparar();
  await anotar();
  reservar('LISTA_ESPERA');
  await barrer();
  bd.reservas[0].estado = 'CONFIRMADA';
  await cerrarSinEnviar(admin, { studioId: ESTUDIO, reservaId: 'res-1' }, 'avisada al subir de la lista de espera');
  await barrer();
  assert.equal(resend.llamadas, 0);
  assert.equal(fila().estado, 'DESCARTADA');
});

test('sin intención anotada (mostrador, app, API) no hay correo ni al aprobar', async () => {
  preparar();
  reservar();
  const deps = { componer: async () => assert.fail('no debe escribir'), entregar: async () => assert.fail('no debe enviar'), avisar: () => {} };
  assert.equal(await procesarConfirmacion(admin, 'res-1', deps, { inmediato: true }), 'sin-anotar');
});

test('dos intentos a la vez y una cancelación justo antes de enviar', async () => {
  preparar();
  await anotar();
  reservar();
  let envios = 0;
  const deps = {
    componer: async () => ({ to: 'ana@estudio-prueba.es' }),
    entregar: async () => { envios++; return { ok: true as const, id: 'x' }; },
    avisar: () => {},
  };
  await Promise.all([1, 2].map(() => procesarConfirmacion(admin, 'res-1', deps, { inmediato: true })));
  assert.equal(envios, 1);

  preparar();
  await anotar();
  reservar();
  const cancela = { ...deps, componer: async () => { bd.reservas[0].estado = 'CANCELADA'; return { to: 'ana@estudio-prueba.es' }; } };
  assert.equal(await procesarConfirmacion(admin, 'res-1', cancela, { inmediato: true }), 'descartada');
  assert.equal(envios, 1);
});

test('un proveedor que no contesta no deja el intento colgado', async () => {
  preparar();
  await anotar();
  reservar();
  const deps = { componer: async () => ({ to: 'ana@estudio-prueba.es' }), entregar: () => new Promise<never>(() => {}), avisar: () => {} };
  assert.equal(await procesarConfirmacion(admin, 'res-1', deps, { inmediato: true, topeMs: 20 }), 'reintentara');
  assert.equal(fila().estado, 'PENDIENTE');
});
