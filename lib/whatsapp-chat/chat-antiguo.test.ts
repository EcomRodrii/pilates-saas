// El chat de botones con datos ficticios: nada personal. Ni ficha, ni reservas, ni nombre; para lo suyo, la app.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { ids, idsNueva } from './dialogo.ts';
import { atenderMensajeWhatsApp } from './servidor.ts';

const fetchReal = globalThis.fetch;
let tablas: string[] = [];
let enviados: string[] = [];
let consultaAbierta = false;
let admin: ReturnType<typeof createClient>;

before(() => {
  globalThis.fetch = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
    if (url.hostname !== 'prueba.invalid') { enviados.push(String(init?.body)); return json({ messages: [{ id: 'wamid.x' }] }); }
    const ruta = url.pathname.replace('/rest/v1/', '');
    tablas.push(ruta);
    const uno = new Headers(init?.headers).get('accept')?.includes('vnd.pgrst.object');
    const filas = (f: unknown[]) => json(uno ? f[0] ?? null : f);
    if (ruta === 'studios') return filas([{ nombre: 'Estudio', slug: 'estudio' }]);
    if (ruta === 'consultas_contacto' && consultaAbierta) return filas([{ id: 'c1', mensaje: 'Consulta', origen: 'chat-duda' }]);
    return filas([]);
  }) as typeof fetch;
  admin = createClient('https://prueba.invalid', 'servicio', { auth: { persistSession: false } });
});
after(() => { globalThis.fetch = fetchReal; });

async function escribe(mensaje: { text: string } | { boton: string }) {
  tablas = []; enviados = [];
  await atenderMensajeWhatsApp(admin, {
    studioId: 'e', creds: { token: 't', phoneId: 'p' }, baseUrl: 'https://tentare.invalid',
    mensaje: 'text' in mensaje
      ? { id: 'm', from: '34600000001', type: 'text', text: { body: mensaje.text } }
      : { id: 'm', from: '34600000001', type: 'interactive', interactive: { button_reply: { id: mensaje.boton } } },
  });
  const personales = tablas.filter((t) => ['socios', 'reservas', 'bonos', 'rpc/reservar_plaza'].includes(t));
  assert.deepEqual(personales, [], 'ni ficha ni reservas');
  return enviados.join('\n');
}

for (const [nombre, mensaje] of [
  ['ver mis clases', { boton: ids.listarCancelables }], ['reservar (botón viejo)', { boton: ids.reservar('s1') }],
  ['cancelar (botón viejo)', { boton: ids.cancelarEjecutar('r1') }], ['«Ya voy a clase»', { boton: idsNueva.yaVoy }],
  ['escribir «quiero cancelar»', { text: 'quiero cancelar' }],
] as const) {
  test(`${nombre}: enlace a la app del estudio`, async () => {
    const e = await escribe(mensaje);
    assert.match(e, /cta_url/);
    assert.match(e, /https:\/\/tentare\.invalid\/portal\/estudio/);
  });
}

test('saludar: la bienvenida pública, sin nombre', async () => {
  assert.match(await escribe({ text: 'hola' }), /Quiero probar/);
});

test('con una consulta abierta, un texto que dice «reserva» se guarda en ella', async () => {
  consultaAbierta = true;
  const e = await escribe({ text: 'tengo un problema con mi reserva' });
  consultaAbierta = false;
  assert.ok(!e.includes('cta_url'), e);
});
