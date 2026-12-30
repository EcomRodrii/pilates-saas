// Cambio de versión a mitad de ejecución, con el flujo REAL: Supabase y Resend son un `fetch` falso. Resend se comporta
// como el de verdad con la clave de idempotencia (misma clave y contenido = no entrega otra vez; otro contenido = 409).
import { test } from 'node:test';
import assert from 'node:assert/strict';

Object.assign(process.env, {
  NEXT_PUBLIC_SUPABASE_URL: 'http://supabase.falso', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'ficticia',
  SUPABASE_SERVICE_ROLE_KEY: 'ficticia', RESEND_API_KEY: 're_prueba_sin_red', SUSTITUCION_TOKEN_SECRET: 'secreto-de-prueba-no-real',
});

type Fila = Record<string, unknown>;
let tablas: Record<string, Fila[]> = {};
let entregas: string[] = [];
let claves = new Map<string, string>();
let perderRespuesta = false;
let fallo: (() => Response) | null = null; // Resend contesta esto UNA vez, sin aceptar nada
const escrituras: string[] = [];
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });

globalThis.fetch = (async (entrada: string | URL | Request, init: RequestInit = {}) => {
  const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
  const metodo = init.method ?? 'GET';
  if (url.host === 'api.resend.com') {
    if (fallo) { const r = fallo(); fallo = null; return r; }
    const cuerpo = String(init.body);
    const clave = new Headers(init.headers).get('idempotency-key');
    if (clave && claves.has(clave)) {
      if (claves.get(clave) !== cuerpo) return json({ name: 'invalid_idempotent_request', statusCode: 409, message: 'otro contenido' }, 409);
    } else {
      if (clave) claves.set(clave, cuerpo);
      entregas.push((JSON.parse(cuerpo) as { to: string[] }).to[0]);
    }
    if (perderRespuesta) { perderRespuesta = false; throw new TypeError('respuesta perdida'); }
    return json({ id: 'correo' });
  }
  const tabla = url.pathname.split('/').pop()!;
  if (metodo === 'POST' && tabla === 'webhook_events') {
    const fila = JSON.parse(String(init.body)) as Fila;
    if (tablas[tabla].some(f => f.id === fila.id)) return json({ code: '23505', message: 'duplicado' }, 409);
    tablas[tabla].push(fila);
    return json([], 201);
  }
  if (metodo !== 'GET' && metodo !== 'PATCH') { escrituras.push(tabla); return json([]); }
  let filas = tablas[tabla] ?? [];
  for (const [col, filtro] of url.searchParams) {
    const [, op, v] = filtro.match(/^(eq|neq|is|in)\.(.*)$/s) ?? [];
    if (!op) continue;
    filas = filas.filter(f => op === 'eq' ? String(f[col]) === v : op === 'neq' ? String(f[col]) !== v
      : op === 'is' ? (f[col] ?? null) === null : v.slice(1, -1).split(',').includes(String(f[col])));
  }
  if (metodo === 'PATCH') for (const f of filas) Object.assign(f, JSON.parse(String(init.body)));
  return json(filas);
}) as typeof fetch;

const { procesarValoracionesEstudio } = await import('./valoraciones.ts');
const fn = (procesarValoracionesEstudio as unknown as { fn: (ctx: { event: unknown; step: unknown }) => Promise<Record<string, number>> }).fn;

function preparar(solicitudes: Fila[] = []) {
  entregas = []; claves = new Map(); perderRespuesta = false; fallo = null; escrituras.length = 0;
  tablas = {
    studios: [{ id: 'st', pedir_valoracion_por_email: true, app_pide_valoracion: true }],
    socios: ['s1', 's2'].map(id => ({ id, studio_id: 'st', nombre: id, apellidos: null, email: `${id}@example.test`, borrado_en: null })),
    instructores: [{ id: 'i1', nombre: 'Instructora' }],
    valoraciones: [],
    webhook_events: [],
    valoraciones_solicitudes: ['s1', 's2'].map(s => ({ id: `sol-${s}`, studio_id: 'st', socio_id: s, tipo_clase_id: 't1', instructor_id: 'i1', sesion_id: 'c1', estado: 'PENDIENTE', canal: 'CORREO', correo_enviado_en: null })),
    solicitudes_derechos: solicitudes,
  };
}
const nueva = { v: 2 };
// Los mismos ids de paso que guarda la versión anterior.
function memoria(extra: Fila = {}, hasta: 'pedir' | 'aviso' = 'aviso') {
  const memo: Fila = {
    'clases-terminadas': [{ id: 'c1', inicio: '2026-12-20T10:00:00.000Z', tipo_clase_id: 't1', instructor_id: 'i1' }],
    'pedir-c1': {
      ...extra, pedida: true, ajustes: { pedirPorEmail: true, pedirEnApp: true },
      datos: { claseNombre: 'Reformer', marca: { estudioNombre: 'Estudio', colorPrimario: '#000000', logoUrl: null }, replyTo: undefined },
      lista: ['s1', 's2'].map(s => ({ socio_id: s, reserva_id: `r-${s}`, conCuenta: true, tieneEmail: true, solicitudId: `sol-${s}` })),
    },
    ...(hasta === 'aviso' ? { 'valorar-inapp-c1': { creadas: 0, conAviso: [] }, 'valoracion-email-activo-c1': true } : {}),
  };
  const step = { run: async (id: string, f: () => Promise<unknown>) => (id in memo ? memo[id] : (memo[id] = await f())) };
  return { memo, step };
}
const evento = (ms = Date.now()) => ({ data: { studioId: 'st', nowISO: new Date(ms).toISOString() } });

test('versión anterior: s1 entregado y respuesta perdida; al reanudar se concilia y s2 sale una vez', async () => {
  preparar();
  entregas.push('s1@example.test'); // lo mandó el código anterior: sin clave, y liberó el reclamo al no oír respuesta
  const m = memoria();
  const r = await fn({ event: evento(), step: m.step });
  assert.deepEqual(entregas, ['s1@example.test', 's2@example.test'], 'ni repetido ni perdido');
  assert.deepEqual([m.memo['valorar-c1-s1'], m.memo['valorar-c1-s2'], r.emailsEnviados, r.porConciliar], [2, 1, 1, 1]);
  assert.deepEqual(await fn({ event: evento(), step: m.step }), r, 'repetir la reanudación no cambia nada');
  assert.equal(entregas.length, 2);
  assert.deepEqual(tablas.webhook_events.map(f => [f.id, f.tipo, f.estado]), [
    ['valoracion:c1:s1', 'valoracion-por-conciliar', 'fallido'], ['valoracion:c1:s2', 'valoracion-enviada', 'completado'],
  ]);
});

test('versión anterior con s1 ya guardado: la duda es s2, y lo guardado como `true` sigue contando', async () => {
  preparar();
  const m = memoria();
  m.memo['valorar-c1-s1'] = true;
  const r = await fn({ event: evento(), step: m.step });
  assert.deepEqual([entregas.length, m.memo['valorar-c1-s2'], r.emailsEnviados, r.porConciliar], [0, 2, 1, 1]);
});

test('versión nueva: respuesta perdida y reanudación dentro de la ventana = una sola entrega', async () => {
  preparar();
  const m = memoria(nueva), ev = evento();
  perderRespuesta = true;
  await assert.rejects(fn({ event: ev, step: m.step }), /enviarEmailPedirValoracion/);
  assert.notEqual(tablas.valoraciones_solicitudes[0].correo_enviado_en, null, 'sin saber si salió, no se suelta');
  const r = await fn({ event: ev, step: m.step });
  assert.deepEqual(entregas, ['s1@example.test', 's2@example.test']);
  assert.deepEqual([r.emailsEnviados, r.porConciliar], [2, 0]);
});

test('versión nueva: respuesta perdida y reanudación pasadas 24 h = ni se repite ni se calla', async () => {
  preparar();
  const m = memoria(nueva), ev = evento(Date.now() - 25 * 3600_000);
  perderRespuesta = true;
  await assert.rejects(fn({ event: ev, step: m.step }));
  claves.clear(); // Resend ya olvidó la clave
  const r = await fn({ event: ev, step: m.step });
  assert.deepEqual(entregas, ['s1@example.test', 's2@example.test']);
  assert.deepEqual([m.memo['valorar-c1-s1'], r.porConciliar], [2, 1]);
});

test('la ficha cambia entre intentos: Resend rechaza la clave y queda por conciliar, sin segunda entrega', async () => {
  preparar();
  const m = memoria(nueva), ev = evento();
  perderRespuesta = true;
  await assert.rejects(fn({ event: ev, step: m.step }));
  tablas.socios[0].nombre = 'Otro nombre';
  const r = await fn({ event: ev, step: m.step });
  assert.equal(entregas.filter(e => e === 's1@example.test').length, 1);
  assert.equal(r.porConciliar, 1);
});

test('oposición registrada después de preparar: con la lista guardada no hay bandeja, push ni correo', async () => {
  preparar(['s1', 's2'].map(s => ({ studio_id: 'st', socio_id: s, tipo: 'oposicion', estado: 'resuelta' })));
  const m = memoria({}, 'pedir');
  const r = await fn({ event: evento(), step: m.step });
  assert.deepEqual(m.memo['valorar-inapp-c1'], { creadas: 0, conAviso: [] });
  assert.deepEqual([escrituras, entregas, r.emailsEnviados], [[], [], 0]);
});

const respuesta = (status: number, name: string) => () => json({ name, statusCode: status, message: name }, status);
for (const [nombre, contesta, rechazo] of [
  ['429', respuesta(429, 'rate_limit_exceeded'), true],
  ['422', respuesta(422, 'validation_error'), true],
  ['408', respuesta(408, 'application_error'), false],
  ['409 en curso', respuesta(409, 'concurrent_idempotent_requests'), false],
  ['500', respuesta(500, 'application_error'), false],
  ['502 con HTML', () => new Response('<html>Bad gateway</html>', { status: 502 }), false],
] as const) {
  test(`Resend ${nombre}: ${rechazo ? 'consta que no salió y se suelta' : 'no consta, se conserva el reclamo'}; el reintento entrega una vez`, async () => {
    preparar();
    const m = memoria(nueva), ev = evento();
    fallo = contesta;
    await assert.rejects(fn({ event: ev, step: m.step }), /enviarEmailPedirValoracion/);
    assert.deepEqual([tablas.valoraciones_solicitudes[0].correo_enviado_en === null, tablas.webhook_events[0].tipo],
      [rechazo, rechazo ? 'valoracion-no-enviada' : 'valoracion-sin-confirmar']);
    await fn({ event: ev, step: m.step });
    assert.deepEqual(entregas, ['s1@example.test', 's2@example.test']);
    assert.equal(tablas.webhook_events[0].tipo, 'valoracion-enviada');
  });
}
