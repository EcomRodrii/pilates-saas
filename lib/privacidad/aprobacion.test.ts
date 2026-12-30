// La ruta real `POST /api/emails/send` con base de datos, acceso y Resend simulados: no sale nada a la red.
// El cuerpo es el de un panel abierto ANTES del cambio (sin ningún identificador de la propuesta).
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'https://example.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'dummy-anon-key-for-ci';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'dummy-service-role-key-for-ci';
process.env.RESEND_API_KEY = 're_prueba';

const USUARIA = '11111111-1111-4111-8111-111111111111';
const ESTUDIO = 'estudio-prueba';
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const TOKEN = [b64({ alg: 'HS256', typ: 'JWT' }), b64({ sub: USUARIA, role: 'authenticated', aud: 'authenticated', aal: 'aal1', session_id: 'sesion-1', email: 'duena@estudio-prueba.es', exp: Math.floor(Date.now() / 1000) + 3600 }), 'firma'].join('.');

const PROPUESTA = 'Te guardamos un hueco con descuento.';
const ASUNTO = 'Te guardamos un hueco 💛';
let opuesta = true;
let caida = false;
let limitada = false;
const entregas: string[] = [];
const responder = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });

globalThis.fetch = (async (entrada: unknown, init: RequestInit = {}) => {
  const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
  if (url.hostname === 'api.resend.com') { entregas.push(String(init.body)); return responder({ id: 'envio-1' }); }
  if (url.pathname.startsWith('/auth/v1/user')) return responder({ id: USUARIA, email: 'duena@estudio-prueba.es', role: 'authenticated', aud: 'authenticated', factors: [] });
  if (url.pathname.startsWith('/auth/')) return responder({ keys: [] });
  if (url.pathname.startsWith('/rest/v1/rpc/')) return responder([]);
  const tabla = url.pathname.replace('/rest/v1/', '');
  const q = url.searchParams;
  if (tabla === 'studios') return responder(q.get('exigir_doble_factor') ? [] : [{ id: ESTUDIO, nombre: 'Estudio de prueba', slug: 'estudio-de-prueba' }]);
  if (tabla === 'socios' && q.get('excluir_de_perfilado')) {
    return caida ? responder({ message: 'caído' }, 500) : responder(opuesta ? [{ id: 'socia-1' }] : []);
  }
  if (tabla === 'socios') return responder([{ id: 'socia-1' }]);
  if (tabla === 'automation_logs') return responder([{ mensaje_cliente: PROPUESTA }]);
  // La limitación pendiente cuenta igual que la oposición.
  if (tabla === 'solicitudes_derechos') return responder(limitada ? [{ socio_id: 'socia-1' }] : []);
  return responder([]);
}) as typeof fetch;

async function enviar(mensaje: string, titulo = ASUNTO): Promise<number> {
  const { POST } = await import('@/app/api/emails/send/route');
  const { NextRequest } = await import('next/server');
  const res = await POST(new NextRequest('https://tentare.test/api/emails/send', {
    method: 'POST',
    headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ tipo: 'automatizacion', to: 'clienta@estudio-prueba.es', toName: 'Clienta', data: { titulo, mensaje } }),
  }));
  return res.status;
}

test('un panel antiguo no puede aprobar una propuesta, aunque el texto ya no coincida con el registro', async () => {
  assert.equal(await enviar(PROPUESTA), 409);
  assert.equal(await enviar('Texto retocado después.'), 409);
  opuesta = false;
  limitada = true;
  assert.equal(await enviar(PROPUESTA), 409);
  limitada = false;
  opuesta = true;
  assert.equal(entregas.length, 0);
});

test('lo escrito a mano sale, y la propuesta a quien no se opuso también', async () => {
  assert.equal(await enviar('Mañana abrimos a las diez.', 'Horario'), 200);
  opuesta = false;
  assert.equal(await enviar(PROPUESTA), 200);
  assert.equal(entregas.length, 2);
});

test('sin poder leer la oposición, la propuesta espera y lo escrito a mano sale', async () => {
  caida = true;
  const antes = entregas.length;
  assert.equal(await enviar(PROPUESTA), 409);
  assert.equal(await enviar('Cambio de sala esta tarde.', 'Cambio de sala'), 200);
  assert.equal(entregas.length, antes + 1);
});

test('cambiar el asunto no autoriza: la propuesta consta en el servidor', async () => {
  caida = false;
  opuesta = true;
  const antes = entregas.length;
  assert.equal(await enviar(PROPUESTA, 'Hola'), 409);
  assert.equal(await enviar(`  ${PROPUESTA}\n`, 'Otro asunto'), 409);
  assert.equal(await enviar('Recuerda traer calcetines.', 'Hola'), 200);
  assert.equal(entregas.length, antes + 1);
});
