// La ruta real `POST /api/emails/send` con todo lo de fuera simulado en `fetch`: la base de datos, el acceso y Resend.
// No sale ni una petición a la red. El Resend simulado sigue su idempotencia documentada: misma clave y mismo cuerpo
// devuelve el primer envío; si el primero aún está en curso, 409; con otro cuerpo, 409.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enTandas } from '../en-tandas.ts';
import { AVISOS_A_LA_VEZ } from './ritmo.ts';

process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'https://example.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'dummy-anon-key-for-ci';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'dummy-service-role-key-for-ci';
process.env.RESEND_API_KEY = 're_prueba';

const USUARIA = '11111111-1111-4111-8111-111111111111';
const ESTUDIO = 'estudio-prueba';
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const TOKEN = [b64({ alg: 'HS256', typ: 'JWT' }), b64({ sub: USUARIA, role: 'authenticated', aud: 'authenticated', aal: 'aal1', session_id: 'sesion-1', email: 'duena@estudio-prueba.es', exp: Math.floor(Date.now() / 1000) + 3600 }), 'firma'].join('.');

const correo = {
  entregas: [] as string[], claves: new Map<string, { cuerpo: string; id: string; hecho: boolean }>(),
  llamadas: 0, enVuelo: 0, maximo: 0,
  // Fallos a inyectar la PRIMERA vez que se ve cada destinataria.
  fallo: null as null | 'limite' | 'corte', vistas: new Set<string>(),
  reiniciar(fallo: null | 'limite' | 'corte' = null) {
    this.entregas = []; this.claves.clear(); this.llamadas = 0; this.enVuelo = 0; this.maximo = 0; this.vistas.clear(); this.fallo = fallo;
  },
};

const responder = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });
const error = (name: string, status: number) => responder({ name, message: name, statusCode: status }, status);

async function resend(init: RequestInit): Promise<Response> {
  const cuerpo = String(init.body);
  const clave = new Headers(init.headers).get('idempotency-key');
  assert.ok(clave, 'todo envío lleva clave');
  const para = (JSON.parse(cuerpo) as { to: string[] }).to[0];
  correo.llamadas++;
  const previo = correo.claves.get(clave);
  if (previo) {
    if (previo.cuerpo !== cuerpo) return error('invalid_idempotent_request', 409);
    if (!previo.hecho) return error('concurrent_idempotent_requests', 409);
    return responder({ id: previo.id });
  }
  const primera = !correo.vistas.has(para);
  correo.vistas.add(para);
  if (primera && correo.fallo === 'limite') return error('rate_limit_exceeded', 429);
  const envio = { cuerpo, id: `envio-${correo.claves.size + 1}`, hecho: false };
  correo.claves.set(clave, envio);
  correo.maximo = Math.max(correo.maximo, ++correo.enVuelo);
  await new Promise((r) => setTimeout(r, 30));
  correo.enVuelo--;
  envio.hecho = true;
  correo.entregas.push(para);
  // Aceptado y entregado, pero la respuesta no llega.
  if (primera && correo.fallo === 'corte') throw new TypeError('fetch failed');
  return responder({ id: envio.id });
}

// Las reservas de la clase ya canceladas: la consulta de plaza viva no devuelve nada.
let reservasCanceladas = false;

function filas(tabla: string, q: URLSearchParams): unknown[] {
  const de = (columna: string) => q.get(columna) ?? '';
  switch (tabla) {
    case 'studios': return de('exigir_doble_factor') ? [] : [{ id: ESTUDIO, nombre: 'Estudio de prueba', slug: 'estudio-de-prueba' }];
    case 'instructores': return de('id') ? [{ id: 'ins-1', nombre: 'Ana' }] : [];
    case 'socios': return [{ id: `socia-${de('email').replace(/^ilike\./, '').split('@')[0]}` }];
    case 'sesiones': return [{ id: 'ses-1', inicio: '2027-01-06T09:00:00Z', instructor_id: 'ins-1', cancelada: true, tipo_clase_id: 'tipo-1', sala_id: 'sala-1' }];
    case 'tipos_clase': return [{ id: 'tipo-1', nombre: 'Reformer' }];
    case 'salas': return [{ id: 'sala-1', nombre: 'Sala 1' }];
    case 'reservas': {
      if (reservasCanceladas) return [];
      // Sin filtro de clienta es «quién tiene plaza en la clase».
      const de1 = /socia-([a-z0-9]+)/.exec(de('socio_id'))?.[1];
      return de1 ? [{ id: `reserva-${de1}` }] : [{ id: 'reserva-clienta3', socio_id: 'socia-clienta3' }];
    }
    default: return [];
  }
}

globalThis.fetch = (async (entrada: unknown, init: RequestInit = {}) => {
  const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
  if (url.hostname === 'api.resend.com') return resend(init);
  assert.equal(url.hostname, new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname, `petición no prevista a ${url.hostname}`);
  if (url.pathname.startsWith('/auth/v1/user')) return responder({ id: USUARIA, email: 'duena@estudio-prueba.es', role: 'authenticated', aud: 'authenticated', factors: [] });
  if (url.pathname.startsWith('/auth/')) return responder({ keys: [] });
  if (url.pathname.startsWith('/rest/v1/rpc/')) return responder([]);
  return responder(filas(url.pathname.replace('/rest/v1/', ''), url.searchParams));
}) as typeof fetch;

const destinataria = (i: number) => `clienta${i}@estudio-prueba.es`;

async function cancelar(para: string, comprobante?: string): Promise<{ status: number; cuerpo: { id?: string; omitido?: string; error?: string } }> {
  const { POST } = await import('@/app/api/emails/send/route');
  const { NextRequest } = await import('next/server');
  const res = await POST(new NextRequest('https://tentare.test/api/emails/send', {
    method: 'POST',
    headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ tipo: 'cancelacion', to: para, toName: 'Clienta', data: { sesionId: 'ses-1', comprobante } }),
  }));
  return { status: res.status, cuerpo: await res.json() };
}

test('dos cancelaciones iguales a la vez: un solo correo y las dos reciben el mismo envío', async () => {
  correo.reiniciar();
  const [a, b] = await Promise.all([cancelar(destinataria(0)), cancelar(destinataria(0))]);
  assert.deepEqual([a.status, b.status], [200, 200], JSON.stringify([a.cuerpo, b.cuerpo]));
  assert.ok(a.cuerpo.id && a.cuerpo.id === b.cuerpo.id);
  assert.deepEqual(correo.entregas, [destinataria(0)]);
});

test('se corta la respuesta después de aceptarlo, y luego se repite la cancelación: un solo correo', async () => {
  correo.reiniciar('corte');
  const primera = await cancelar(destinataria(1));
  const repetida = await cancelar(destinataria(1));
  assert.deepEqual([primera.status, repetida.status], [200, 200], JSON.stringify([primera.cuerpo, repetida.cuerpo]));
  assert.equal(primera.cuerpo.id, repetida.cuerpo.id);
  assert.deepEqual(correo.entregas, [destinataria(1)]);
  assert.equal(correo.llamadas, 3);
});

test('una serie con 429: todas reciben uno y nunca hay más de AVISOS_A_LA_VEZ en curso', async () => {
  correo.reiniciar('limite');
  const todas = Array.from({ length: 9 }, (_, i) => destinataria(i));
  const r = await enTandas(todas, AVISOS_A_LA_VEZ, (p) => cancelar(p));
  assert.ok(r.every((x) => x.status === 200 && x.cuerpo.id), JSON.stringify(r.find((x) => x.status !== 200)?.cuerpo));
  assert.deepEqual([...correo.entregas].sort(), [...todas].sort());
  assert.equal(correo.llamadas, 18);
  assert.equal(correo.maximo, AVISOS_A_LA_VEZ);
});

test('la misma serie lanzada dos veces a la vez: cada destinataria, un correo', async () => {
  correo.reiniciar('corte');
  const todas = Array.from({ length: 9 }, (_, i) => destinataria(i));
  const [a, b] = await Promise.all([enTandas(todas, AVISOS_A_LA_VEZ, (p) => cancelar(p)), enTandas(todas, AVISOS_A_LA_VEZ, (p) => cancelar(p))]);
  assert.ok([...a, ...b].every((x) => x.status === 200), JSON.stringify([...a, ...b].find((x) => x.status !== 200)?.cuerpo));
  assert.deepEqual([...correo.entregas].sort(), [...todas].sort());
});

test('con las reservas ya canceladas, sale el correo de quien trae su comprobante y de nadie más', async () => {
  const { firmarPlaza } = await import('./comprobante-plaza.ts');
  const plaza = { studioId: ESTUDIO, sesionId: 'ses-1', socioId: 'socia-clienta2', reservaId: 'reserva-clienta2' };
  const bueno = firmarPlaza(plaza);
  correo.reiniciar();
  reservasCanceladas = true;
  try {
    const no = [
      undefined,
      `${bueno}x`,
      firmarPlaza({ ...plaza, studioId: 'otro-estudio' }),
      firmarPlaza({ ...plaza, sesionId: 'otra-clase' }),
      firmarPlaza({ ...plaza, socioId: 'socia-otra' }),
      firmarPlaza(plaza, Date.now() - 61 * 60_000),
    ];
    for (const c of no) assert.equal((await cancelar(destinataria(2), c)).status, 403);
    assert.deepEqual(correo.entregas, []);
    assert.equal((await cancelar(destinataria(2), bueno)).status, 200);
    assert.deepEqual(correo.entregas, [destinataria(2)]);
  } finally { reservasCanceladas = false; }
});

test('el comprobante que da el aviso in-app sirve para enviar el correo con la reserva ya cancelada', async () => {
  const { POST } = await import('@/app/api/clases/avisar-cancelada/route');
  const { NextRequest } = await import('next/server');
  correo.reiniciar();
  const res = await POST(new NextRequest('https://tentare.test/api/clases/avisar-cancelada', {
    method: 'POST',
    headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ sesionId: 'ses-1' }),
  }));
  const { comprobantes } = await res.json() as { comprobantes: Record<string, string> };
  reservasCanceladas = true;
  try {
    assert.equal((await cancelar(destinataria(3), comprobantes['socia-clienta3'])).status, 200);
    assert.deepEqual(correo.entregas, [destinataria(3)]);
  } finally { reservasCanceladas = false; }
});
