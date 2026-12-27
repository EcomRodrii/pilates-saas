// I-085: un número sin verificar no comparte consulta con nadie, y el estudio recibe un aviso por remitente cada 24 h.
// Datos ficticios, Meta y base de datos falsos.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { idsNueva, MARCA_SIN_VERIFICAR } from './dialogo.ts';
import { atenderMensajeWhatsApp, avisarHablarConEstudio } from './servidor.ts';

type Fila = Record<string, string>;
const fetchReal = globalThis.fetch;
let consultas: Fila[] = [];
let enviados: string[] = [];
let ventanas = new Map<string, number>();
let avisos = 0;
let ahora = 0;
let serie = 0;
let admin: ReturnType<typeof createClient>;

before(() => {
  process.env.RATE_LIMIT_HMAC_SECRET = 'secreto-de-prueba';
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  globalThis.fetch = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
    if (url.hostname !== 'prueba.invalid') { enviados.push(String(init?.body)); return json({ messages: [{ id: 'wamid.x' }] }); }
    const ruta = url.pathname.replace('/rest/v1/', '');
    const uno = new Headers(init?.headers).get('accept')?.includes('vnd.pgrst.object');
    const filas = (f: unknown[]) => json(uno ? f[0] ?? null : f);
    // La ventana fija de `rate_limit_hit`.
    if (ruta === 'rpc/rate_limit_hit') {
      const { p_key, p_window_seconds } = JSON.parse(String(init?.body)) as { p_key: string; p_window_seconds: number };
      const libre = (ventanas.get(p_key) ?? -1) <= ahora;
      if (libre) { ventanas.set(p_key, ahora + p_window_seconds * 1000); avisos++; }
      return json([{ allowed: libre, remaining: 0, reset_at: new Date().toISOString() }]);
    }
    if (ruta === 'rate_limits') { ventanas.delete(url.searchParams.get('bucket_key')!.slice(3)); return json([]); }
    if (ruta !== 'consultas_contacto') return filas(ruta === 'studios' ? [{ nombre: 'Estudio', slug: 'estudio' }] : []);
    const casa = (f: Fila) => [...url.searchParams].every(([k, v]) => {
      if (v.startsWith('eq.')) return f[k] === v.slice(3);
      if (v.startsWith('not.like.')) return !f[k].startsWith(v.slice(9, -1));
      return true;
    });
    if (init?.method === 'POST') {
      const nueva = JSON.parse(String(init.body)) as Fila;
      if (consultas.some((f) => f.id === nueva.id)) return json({ code: '23505', message: 'duplicada' }, 409);
      consultas.push(nueva);
      return filas([]);
    }
    if (init?.method === 'PATCH') { consultas.filter(casa).forEach((f) => Object.assign(f, JSON.parse(String(init.body)))); return filas([]); }
    return filas(consultas.filter(casa).reverse());
  }) as typeof fetch;
  admin = createClient('https://prueba.invalid', 'servicio', { auth: { persistSession: false } });
});
after(() => { globalThis.fetch = fetchReal; });
beforeEach(() => { consultas = []; enviados = []; ventanas = new Map(); avisos = 0; ahora = 0; });

const escribe = (
  nombrePerfil: string, mensaje: { text: string } | { boton: string },
  { studioId = 'e', de = '34600000001', id = `wamid.${++serie}` } = {},
) => atenderMensajeWhatsApp(admin, {
  studioId, creds: { token: 't', phoneId: 'p' }, baseUrl: 'https://tentare.invalid', nombrePerfil,
  mensaje: 'text' in mensaje
    ? { id, from: de, type: 'text', text: { body: mensaje.text } }
    : { id, from: de, type: 'interactive', interactive: { button_reply: { id: mensaje.boton } } },
});

// Primero: sin las variables del servidor, crear el aviso falla.
test('si el aviso no llega a crearse, la ventana se suelta y el mensaje siguiente lo reintenta', async () => {
  await escribe('Ana Ficticia', { text: 'uno' });
  await escribe('Ana Ficticia', { text: 'dos' });
  assert.equal(avisos, 2);
  assert.equal(ventanas.size, 0);
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://prueba.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'servicio';
});

test('cada mensaje es su consulta, marcada como no verificada, aunque coincidan número y nombre', async () => {
  await escribe('Alex', { text: 'texto de la primera Alex' });
  await escribe('Alex', { text: 'texto de la otra Alex' });
  assert.equal(consultas.length, 2);
  for (const f of consultas) assert.ok(f.mensaje.startsWith(MARCA_SIN_VERIFICAR), f.mensaje);
  assert.ok(!consultas[0].mensaje.includes('otra Alex'));
  assert.ok(!consultas[1].mensaje.includes('primera Alex'));
});

test('un aviso por remitente y estudio cada 24 h desde el primero', async () => {
  await escribe('Ana Ficticia', { text: 'uno' });
  await escribe('Otro Nombre', { text: 'dos' });
  ahora = 86_400_000 - 1;
  await escribe('Ana Ficticia', { boton: idsNueva.probar });
  assert.equal(avisos, 1);
  await escribe('Ana Ficticia', { text: 'otro número' }, { de: '34600000002' });
  await escribe('Ana Ficticia', { text: 'otro estudio' }, { studioId: 'otro' });
  assert.equal(avisos, 3);
  ahora = 86_400_000;
  await escribe('Ana Ficticia', { text: 'pasadas las 24 h' });
  assert.equal(avisos, 4);
});

test('dos mensajes a la vez: dos consultas y un solo aviso', async () => {
  await Promise.all([escribe('Ana Ficticia', { text: 'a' }), escribe('Ana Ficticia', { text: 'b' })]);
  assert.equal(consultas.length, 2);
  assert.equal(avisos, 1);
});

test('el mismo evento de Meta repetido no duplica la consulta ni el aviso', async () => {
  await escribe('Ana Ficticia', { text: 'hola' }, { id: 'wamid.igual' });
  await escribe('Ana Ficticia', { text: 'hola' }, { id: 'wamid.igual' });
  assert.equal(consultas.length, 1);
  assert.equal(avisos, 1);
});

test('a quien escribe no se le devuelve nada de lo guardado', async () => {
  await escribe('Ana Ficticia', { text: 'texto privado' });
  enviados = [];
  await escribe('Bea Ficticia', { text: 'otra cosa' });
  assert.ok(enviados.every((e) => !e.includes('texto privado') && !e.includes('Ana')));
  assert.ok(enviados.at(-1)!.includes('Recibido'));
});

test('las respuestas no cambian: bienvenida al empezar, «Recibido» tras «Otra consulta» y después silencio', async () => {
  await escribe('Ana Ficticia', { text: 'hola' });
  assert.match(enviados.at(-1)!, /Quiero probar/);
  await escribe('Ana Ficticia', { boton: idsNueva.otra });
  assert.equal(avisos, 1);
  await escribe('Ana Ficticia', { text: 'mi consulta' });
  assert.ok(enviados.at(-1)!.includes('Recibido'));
  const antes = enviados.length;
  await escribe('Ana Ficticia', { text: 'y otra cosa' });
  assert.equal(enviados.length, antes);
});

test('«Hablar con el estudio» sin verificar: consulta propia; verificada: una abierta, sin tocar las no verificadas', async () => {
  const pide = (verificada: boolean, evento: string) => avisarHablarConEstudio(admin, {
    studioId: 'e', telefono: '+34600000001', contactoRef: 'tel:+34600000001', nombre: 'Ana Ficticia', verificada, evento,
  });
  await pide(false, 'w1');
  await pide(false, 'w2');
  assert.equal(consultas.length, 2);
  assert.equal(avisos, 1);
  await pide(true, 'w3');
  await pide(true, 'w4');
  assert.equal(consultas.length, 3);
  assert.ok(!consultas[2].mensaje.startsWith(MARCA_SIN_VERIFICAR));
});
