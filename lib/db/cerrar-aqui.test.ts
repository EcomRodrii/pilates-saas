import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AuthClient } from '@supabase/auth-js';
import { alQuitarSesion, cerrarAqui, esDeOtraPestana } from './cerrar-aqui.ts';

// La librería de verdad, con el almacén en memoria y un servidor que contesta solo cuando la prueba lo dice.
const CLAVE = 'sb-prueba';
const VIVA = 4_102_444_800;
const CADUCADA = 1000;
/** Como los de verdad: el token cambia al renovar, la sesión a la que pertenece no. `ana-renovada` es la de `ana`. */
const token = (quien: string) => `h.${Buffer.from(JSON.stringify({ session_id: quien.split('-')[0], quien })).toString('base64url')}.f`;
const sesion = (quien: string, expires_at: number) => ({
  access_token: token(quien), refresh_token: `r-${quien}`, token_type: 'bearer', expires_in: 3600, expires_at, user: { id: quien.split('-')[0], aud: 'authenticated' },
});
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { 'Content-Type': 'application/json' } });
const muerta = () => json({ code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' }, 400);

type AuthDePrueba = InstanceType<typeof AuthClient>;
interface Pedida { ruta: string; token: string | null; keepalive?: boolean; contestar: (r: Response) => void; cortar: () => void }

async function navegador(o: { caducada?: boolean; yaAlAbrir?: boolean; esperaMs?: number } = {}) {
  const guardado = new Map<string, string>([[CLAVE, JSON.stringify(sesion('ana', o.yaAlAbrir ? CADUCADA : VIVA))]]);
  const escrito: string[] = [];
  const pedidas: Pedida[] = [];
  const eventos: string[] = [];
  const auth = cerrarAqui(new AuthClient({
    url: 'https://prueba.supabase.test/auth/v1', storageKey: CLAVE, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false,
    headers: { apikey: 'anon', Authorization: 'Bearer anon' },
    storage: { getItem: (k) => guardado.get(k) ?? null, setItem: (k, v) => { escrito.push(v); guardado.set(k, v); }, removeItem: (k) => void guardado.delete(k) },
    fetch: (url, init) => new Promise<Response>((ok, no) => {
      pedidas.push({
        ruta: String(url).split('/auth/v1/')[1], token: new Headers(init?.headers).get('Authorization'), keepalive: init?.keepalive,
        contestar: ok, cortar: () => no(new TypeError('sin red')),
      });
    }),
  }), o.esperaMs ?? 30);
  if (!o.yaAlAbrir) await auth.initialize();
  auth.onAuthStateChange((e) => { eventos.push(e); });
  await vuelta();
  if (o.caducada) guardado.set(CLAVE, JSON.stringify(sesion('ana', CADUCADA)));
  return {
    auth, guardado, escrito, pedidas, eventos,
    quien: () => (JSON.parse(guardado.get(CLAVE) ?? 'null') as { user: { id: string } } | null)?.user.id ?? null,
    entra: (quien: string) => guardado.set(CLAVE, JSON.stringify(sesion(quien, VIVA))),
    fin: () => auth.stopAutoRefresh(),
  };
}
/** Deja correr todo lo que ya puede correr. Sin relojes: ninguna espera de la red termina aquí. */
const vuelta = async () => { for (let i = 0; i < 5; i++) await new Promise((ok) => setImmediate(ok)); };

for (const caducada of [false, true]) test(`servidor congelado, sesión ${caducada ? 'caducada' : 'viva'}: se va del navegador antes de que conteste nadie`, async () => {
  const n = await navegador({ caducada });
  const cierre = n.auth.signOut({ scope: 'local' });
  await vuelta();
  assert.equal(n.quien(), null);
  assert.equal(n.eventos.filter((e) => e === 'SIGNED_OUT').length, 1);
  assert.deepEqual(await cierre, { error: null });
  assert.deepEqual(n.pedidas.map((p) => [p.ruta, p.keepalive]), [[caducada ? 'token?grant_type=refresh_token' : 'logout?scope=local', true]]);
  n.fin();
});

test('caducada y con red: el servidor también la cierra, y lo renovado no se guarda en ningún sitio', async () => {
  const n = await navegador({ caducada: true, esperaMs: 5000 });
  const cierre = n.auth.signOut({ scope: 'local' });
  await vuelta();
  n.pedidas[0].contestar(json(sesion('ana-renovada', VIVA)));
  assert.deepEqual(await cierre, { error: null });
  assert.deepEqual(n.pedidas.map((p) => [p.ruta, p.token]), [['token?grant_type=refresh_token', 'Bearer anon'], ['logout?scope=local', `Bearer ${token('ana-renovada')}`]]);
  assert.equal(n.quien(), null);
  assert.deepEqual(n.escrito, []);
  n.fin();
});

test('caducada y sin red, o ya muerta en el servidor: se cierra igual y sin errores sueltos', async () => {
  for (const final of ['cortar', 'muerta'] as const) {
    const n = await navegador({ caducada: true, esperaMs: 5000 });
    const cierre = n.auth.signOut({ scope: 'local' });
    await vuelta();
    if (final === 'cortar') n.pedidas[0].cortar(); else n.pedidas[0].contestar(muerta());
    assert.deepEqual(await cierre, { error: null }, final);
    assert.equal(n.quien(), null, final);
    assert.equal(n.pedidas.length, 1, final);
    n.fin();
  }
});

// Lo que puede llegar tarde: la renovación que ya estaba en marcha (de la librería) y la que lanza el cierre.
const tardias: Record<string, (p: Pedida) => void> = {
  'renovada': (p) => p.contestar(json(sesion('ana-renovada', VIVA))),
  'rechazada': (p) => p.contestar(muerta()),
  'cortada, y rechazada al reintentar': (p) => p.cortar(),
};
for (const [nombre, llega] of Object.entries(tardias)) {
  for (const alAbrir of [false, true]) test(`entra otra persona y llega tarde lo de la anterior (${nombre}${alAbrir ? ', caducada ya al abrir' : ''}): su sesión no se toca`, async () => {
    const n = await navegador({ caducada: true, yaAlAbrir: alAbrir });
    // La librería ya la estaba renovando cuando se cierra.
    const leyendo = n.auth.getSession();
    await vuelta();
    assert.equal(n.pedidas.length, 1);
    await n.auth.signOut({ scope: 'local' });
    assert.equal(n.quien(), null);
    n.entra('berta');
    let vistas = 0;
    const contestarTodo = () => { for (; vistas < n.pedidas.length; vistas++) (vistas < 2 ? llega : (p: Pedida) => p.contestar(muerta()))(n.pedidas[vistas]); };
    contestarTodo();
    const repaso = setInterval(contestarTodo, 5);
    const leida = await leyendo;
    clearInterval(repaso);
    contestarTodo();
    await vuelta();
    assert.notEqual(leida.data.session?.user.id, 'ana');
    assert.equal(n.quien(), 'berta');
    assert.equal((await n.auth.getSession()).data.session?.user.id, 'berta');
    assert.ok(!n.escrito.some((v) => v.includes(token('ana-renovada'))), 'se ha guardado la sesión que ya estaba cerrada');
    assert.ok(n.pedidas.filter((p) => p.ruta.startsWith('logout')).every((p) => p.token !== `Bearer ${token('berta')}`), 'se ha cerrado en el servidor la de quien ha entrado');
    n.fin();
  });
}

// El peor momento: la renovación empieza a la vez que el cierre, y su foto del almacén ya sale vacía.
for (const primero of ['renovar', 'cerrar'] as const) for (const entra of [false, true]) test(`renovar y cerrar a la vez (primero ${primero}${entra ? ', y entra otra persona' : ''}): la sesión cerrada no vuelve`, async () => {
  const n = await navegador({ caducada: true });
  const leer = () => n.auth.getSession();
  const cerrar = () => n.auth.signOut({ scope: 'local' });
  const [leyendo, cierre] = primero === 'renovar' ? [leer(), cerrar()] : ((c) => [leer(), c] as const)(cerrar());
  await cierre;
  if (entra) n.entra('berta');
  for (const p of n.pedidas) p.contestar(json(sesion('ana-renovada', VIVA)));
  await leyendo;
  await vuelta();
  assert.equal(n.quien(), entra ? 'berta' : null);
  assert.deepEqual(n.eventos.filter((e) => e !== 'INITIAL_SESSION'), ['SIGNED_OUT']);
  n.fin();
});

const usuario = () => json({ id: 'ana', aud: 'authenticated' });
const yaNoExiste = () => json({ code: 'session_not_found', error_code: 'session_not_found', msg: 'Session from session_id claim in JWT does not exist' }, 403);
for (const [nombre, pide, respuesta] of [
  ['un cambio de datos que sí se guarda', (a: AuthDePrueba) => a.updateUser({ data: { nombre: 'Ana' } }), usuario],
  ['un «esa sesión ya no existe»', (a: AuthDePrueba) => a.getUser(), yaNoExiste],
] as const) test(`llega tarde ${nombre} de quien salió: la de quien ha entrado sigue igual`, async () => {
  const n = await navegador();
  const pedido = pide(n.auth);
  await vuelta();
  await n.auth.signOut({ scope: 'local' });
  n.entra('berta');
  n.pedidas[0].contestar(respuesta());
  assert.ok((await pedido).error);
  await vuelta();
  assert.equal(n.quien(), 'berta');
  assert.deepEqual(n.eventos.filter((e) => e !== 'INITIAL_SESSION'), ['SIGNED_OUT']);
  n.fin();
});

test('la propia sesión, si el servidor dice que ya no existe, se quita como siempre', async () => {
  const n = await navegador();
  const pedido = n.auth.getUser();
  await vuelta();
  n.pedidas[0].contestar(yaNoExiste());
  assert.ok((await pedido).error);
  assert.equal(n.quien(), null);
  n.fin();
});

test('cerrar mientras la app arranca sin red: la pantalla se entera en el acto, y nadie más después', async () => {
  const n = await navegador({ yaAlAbrir: true });
  await n.auth.signOut({ scope: 'local' });
  assert.deepEqual(n.eventos, ['SIGNED_OUT']);
  n.entra('berta');
  for (const p of n.pedidas) p.contestar(muerta());
  await n.auth.initialize();
  await vuelta();
  assert.equal(n.quien(), 'berta');
  assert.equal(n.eventos.filter((e) => e === 'SIGNED_OUT').length, 1);
  n.fin();
});

test('a punto de caducar se renueva antes de avisar: con el reloj atrasado, el servidor rechazaría el cierre', async () => {
  const n = await navegador();
  n.guardado.set(CLAVE, JSON.stringify(sesion('ana', Math.round(Date.now() / 1000) + 60)));
  await n.auth.signOut({ scope: 'local' });
  assert.equal(n.pedidas[0].ruta, 'token?grant_type=refresh_token');
  n.fin();
});

test('una pantalla que no acaba de atender el aviso no retiene la salida', async () => {
  const n = await navegador();
  n.auth.onAuthStateChange((e) => (e === 'SIGNED_OUT' ? new Promise<void>(() => {}) : undefined));
  await vuelta();
  assert.deepEqual(await n.auth.signOut({ scope: 'local' }), { error: null });
  assert.equal(n.quien(), null);
  n.fin();
});

test('sin nadie dentro no se pide nada', async () => {
  const n = await navegador();
  n.guardado.clear();
  assert.deepEqual(await n.auth.signOut({ scope: 'local' }), { error: null });
  assert.equal(n.pedidas.length, 0);
  n.fin();
});

test('cerrar las de otros dispositivos espera su respuesta de verdad y no quita la de aquí', async () => {
  const n = await navegador();
  const cierre = n.auth.signOut({ scope: 'others' });
  await vuelta();
  assert.equal(n.pedidas[0].ruta, 'logout?scope=others');
  n.pedidas[0].contestar(json({ msg: 'no ha podido ser' }, 400));
  assert.ok((await cierre).error);
  assert.equal(n.quien(), 'ana');
  n.fin();
});

test('si auth-js deja de tener lo que esto usa por dentro, se cierra como antes', async () => {
  const llamadas: unknown[] = [];
  const falso = { signOut: async (o: unknown) => { llamadas.push(o); return { error: null }; } };
  await cerrarAqui(falso as unknown as Parameters<typeof cerrarAqui>[0]).signOut({ scope: 'local' });
  assert.deepEqual(llamadas, [{ scope: 'local' }]);
});

test('los dos clientes del navegador lo usan', () => {
  assert.match(readFileSync(new URL('supabase.ts', import.meta.url), 'utf8'), /cerrarAqui\(cliente\.auth\)/);
  assert.match(readFileSync(new URL('supabase-portal.ts', import.meta.url), 'utf8'), /auth: cerrarAqui\(new AuthClient\(/);
});

// Quien llama cambia de página al volver `signOut`: con el token caducado, si vuelve antes de que salga el `/logout`, el
// servidor no se entera y la sesión sigue viva en él.
test('caducada y con la red lenta: no se vuelve hasta haber pedido el cierre al servidor', async () => {
  const n = await navegador({ caducada: true, esperaMs: 40 });
  let vuelto = false;
  const cierre = n.auth.signOut({ scope: 'local' }).then(() => { vuelto = true; });
  await new Promise((ok) => setTimeout(ok, 90));
  assert.equal(n.quien(), null);
  assert.equal(vuelto, false);
  n.pedidas[0].contestar(json(sesion('ana-renovada', VIVA)));
  await cierre;
  assert.deepEqual(n.pedidas.map((p) => p.ruta), ['token?grant_type=refresh_token', 'logout?scope=local']);
  assert.deepEqual(n.escrito, []);
  n.fin();
});

// `signOut` puede tardar en volver (espera a pedir el cierre): lo guardado se borra con el aviso de `SIGNED_OUT`, no después.
test('los datos de quien sale se borran con la sesión, sin esperar al servidor', () => {
  const trozo = (f: string, desde: string) => { const s = readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8'); return s.slice(s.indexOf(desde), s.indexOf("signOut({ scope: 'local' })", s.indexOf(desde))); };
  assert.match(trozo('components/manager/ShellManager.tsx', 'let cerrada = false;'), /'SIGNED_OUT'\) \{[^}]*limpiar\(\)/);
  assert.match(trozo('lib/auth-context.tsx', 'async function signOut()'), /'SIGNED_OUT'\) limpiar\(\)/);
});

test('si mientras tanto ha entrado otra cuenta, el repaso final no le borra nada', () => {
  for (const f of ['components/manager/ShellManager.tsx', 'lib/auth-context.tsx']) {
    assert.match(readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8'), /if \(!usuarioDeLaSesion\([^)]*\)?\)\) limpiar\(\);/, f);
  }
});

test('dos pestañas: un cambio de datos que vuelve en la otra no resucita la sesión cerrada en esta', async () => {
  const locales = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => locales.get(k) ?? null, setItem: (k: string, v: string) => void locales.set(k, v) } });
  const n = await navegador();
  const b: Pedida[] = [];
  const otra = cerrarAqui(new AuthClient({
    url: 'https://prueba.supabase.test/auth/v1', storageKey: CLAVE, autoRefreshToken: false, persistSession: true, detectSessionInUrl: false,
    headers: { apikey: 'anon', Authorization: 'Bearer anon' },
    storage: { getItem: (k) => n.guardado.get(k) ?? null, setItem: (k, v) => void n.guardado.set(k, v), removeItem: (k) => void n.guardado.delete(k) },
    fetch: (url, init) => new Promise<Response>((ok, no) => { b.push({ ruta: String(url).split('/auth/v1/')[1], token: new Headers(init?.headers).get('Authorization'), contestar: ok, cortar: () => no(new TypeError('sin red')) }); }),
  }), 30);
  await otra.initialize();
  const leyendo = otra.updateUser({ data: { a: 1 } });
  await vuelta();
  const token = JSON.stringify(sesion('ana', VIVA));
  await n.auth.signOut({ scope: 'local' });
  for (const p of b) p.contestar(json((JSON.parse(token) as { user: unknown }).user));
  await leyendo;
  await vuelta();
  assert.equal(n.quien(), null);
  n.fin();
  Reflect.deleteProperty(globalThis, 'localStorage');
});

// Pestaña atrasada: sigue enseñando a Ana, pero en el navegador ya está la sesión de Berta.
test('cerrar sesión desde una pestaña atrasada no cierra la de quien entró después', async () => {
  const n = await navegador();
  n.entra('berta');
  await n.auth.signOut({ scope: 'local' });
  assert.equal(n.quien(), 'berta');
  assert.equal(n.pedidas.filter((p) => p.ruta.startsWith('logout')).length, 0);
  n.fin();
});

test('solo la pestaña que quita una sesión lo cuenta: otra sin sesión no suelta nada', async () => {
  for (const vacia of [false, true]) {
    const n = await navegador();
    const quitadas: unknown[] = [];
    alQuitarSesion(n.auth, (c) => quitadas.push(c.quien));
    if (vacia) n.guardado.delete(CLAVE);
    await n.auth.signOut({ scope: 'local' });
    assert.deepEqual(quitadas, vacia ? [] : ['ana']);
    n.fin();
  }
});


test('pestaña atrasada: insistir tampoco cierra la de la otra persona', async () => {
  const n = await navegador();
  n.entra('berta');
  for (let i = 0; i < 3; i++) await n.auth.signOut({ scope: 'local' });
  assert.equal(n.quien(), 'berta');
  n.fin();
});

test('pestaña atrasada: que la renovación traiga la sesión ajena no la convierte en la de quien pulsa', async () => {
  const n = await navegador();
  n.guardado.set(CLAVE, JSON.stringify(sesion('berta', CADUCADA)));
  const leyendo = n.auth.getSession();
  await vuelta();
  n.pedidas[0].contestar(json(sesion('berta', VIVA)));
  await leyendo;
  await n.auth.signOut({ scope: 'local' });
  assert.equal(n.quien(), 'berta');
  n.fin();
});

type Interno = { _saveSession: (s: unknown) => Promise<void>; _notifyAllSubscribers: (e: string, s: unknown, difundir?: boolean) => Promise<void> };
test('enterarse de que otra pestaña ha entrado no convierte esa sesión en la de quien pulsa aquí', async () => {
  for (const difundir of [false, true]) {
    const n = await navegador();
    n.entra('berta');
    await (n.auth as unknown as Interno)._notifyAllSubscribers('SIGNED_IN', sesion('berta', VIVA), difundir);
    await n.auth.signOut({ scope: 'local' });
    assert.equal(n.quien(), 'berta');
    n.fin();
  }
});

test('quien entra en ESTA pestaña con otra cuenta sí puede cerrarla', async () => {
  const n = await navegador();
  const dentro = n.auth as unknown as Interno;
  await dentro._saveSession(sesion('berta', VIVA));
  await dentro._notifyAllSubscribers('SIGNED_IN', sesion('berta', VIVA));
  await n.auth.signOut({ scope: 'local' });
  assert.equal(n.quien(), null);
  n.fin();
});

test('pestaña atrasada: ni renovando ella la sesión ajena y enterándose después la puede cerrar', async () => {
  const n = await navegador();
  n.entra('berta');
  const dentro = n.auth as unknown as Interno;
  await dentro._saveSession(sesion('berta', VIVA));
  await dentro._notifyAllSubscribers('TOKEN_REFRESHED', sesion('berta', VIVA));
  await dentro._notifyAllSubscribers('SIGNED_IN', sesion('berta', VIVA));
  await n.auth.signOut({ scope: 'local' });
  assert.equal(n.quien(), 'berta');
  n.fin();
});

test('una pestaña atrasada en una app no frena el soltar los avisos de la otra', async () => {
  const guardado = new Map([['sb-portal-auth', JSON.stringify(sesion('xim', VIVA))]]);
  const portal = cerrarAqui(new AuthClient({
    url: 'https://prueba.supabase.test/auth/v1', storageKey: 'sb-portal-auth', autoRefreshToken: false, detectSessionInUrl: false,
    storage: { getItem: (k) => guardado.get(k) ?? null, setItem: (k, v) => void guardado.set(k, v), removeItem: (k) => void guardado.delete(k) },
  }));
  await portal.initialize();
  guardado.set('sb-portal-auth', JSON.stringify(sesion('zoe', VIVA)));
  assert.equal(esDeOtraPestana('zoe', 'alumna'), true);
  assert.equal(esDeOtraPestana('zoe', 'panel'), false);
});
