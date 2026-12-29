import { test, expect } from '@playwright/test';
import { build } from 'esbuild';
import { writeFile } from 'node:fs/promises';
import { SCRIPT_SOLO_MIRAR, NOMBRE_MARCO_SOLO_MIRAR } from '../lib/student/solo-mirar';

let bundle: string;
// Formato JWT válido para el parser del SDK; firma ficticia, sin credenciales reales.
const tokenFicticio = (exp: number) => [Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'), Buffer.from(JSON.stringify({ sub: 'cuenta-ficticia', exp, iat: 1, aud: 'authenticated', role: 'authenticated', email: 'cliente@example.com' })).toString('base64url'), 'c2ludGV0aWNv'].join('.');
const vencido = tokenFicticio(1);
const renovado = tokenFicticio(Math.floor(Date.now() / 1000) + 3600);
test.beforeAll(async () => {
  // SDK, almacenamiento, cabecera y carga de catálogo reales. Solo se excluye el servicio de push.
  const r = await build({ stdin: { contents: `import{cargarDatosPublicos}from'./lib/student/api-publica';import{supabasePortal,crearClienteAuxiliarPortal}from'./lib/db/supabase-portal';window.__cargar=()=>cargarDatosPublicos('estudio-sintetico');window.__auxiliar=async()=>{const r=await crearClienteAuxiliarPortal().getSession();return r.data.session?.access_token??null};window.__probarLimite=async()=>{const r=await supabasePortal.auth.signInWithOtp({email:'cliente@example.com'});return r.error?.message??null};`, resolveDir: process.cwd(), loader: 'ts' }, absWorkingDir: process.cwd(), bundle: true, write: false, format: 'iife', platform: 'browser', define: { 'process.env.NEXT_PUBLIC_SUPABASE_URL': '"https://example.supabase.co"', 'process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY': '"dummy-anon-key-for-ci"', 'process.env.NODE_ENV': '"test"' }, plugins: [{ name: 'solo-servicio-push', setup(b) {
    b.onResolve({ filter: /^@\/lib\/notifications\/push-dueno$/ }, () => ({ path: 'push', namespace: 'servicio' }));
    b.onLoad({ filter: /.*/, namespace: 'servicio' }, () => ({ contents: 'export const soltarSinSesion=async()=>{};', loader: 'ts' }));
  } }] });
  bundle = r.outputFiles[0].text;
});
for (const modo of ['reservas', 'app', 'fuera', 'fuera-marcada', 'widget-real'] as const) test(`SDK real con sesión vencida: ${modo}`, async ({ page }) => {
  const pedidos = { refresh: 0, catalogo: [] as string[], externosSinMock: [] as string[] };
  await page.addInitScript(token => {
    const w = window as unknown as { __inicial: string; __cambios: string[] };
    w.__inicial = JSON.stringify({ access_token: token, refresh_token: 'refresh-ficticio', expires_at: 1, expires_in: 0, token_type: 'bearer', user: { id: 'cuenta-ficticia', email: 'cliente@example.com', app_metadata: {}, user_metadata: {} } });
    localStorage.setItem('sb-portal-auth', w.__inicial);
    document.cookie = 'preview-test=estable; Path=/';
    w.__cambios = [];
    for (const metodo of ['setItem', 'removeItem', 'clear'] as const) {
      const original = Storage.prototype[metodo];
      Storage.prototype[metodo] = function (this: Storage, ...args: string[]) {
        if (metodo === 'clear' || /^(sb-portal|ps_portal_socia)/.test(args[0])) w.__cambios.push(`${metodo}:${args[0] ?? ''}`);
        return Reflect.apply(original, this, args);
      };
    }
  }, vencido);
  await page.route('**/*', r => {
    const u = new URL(r.request().url());
    if (u.hostname === 'example.supabase.co' && u.pathname === '/auth/v1/token') {
      pedidos.refresh++;
      return r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ access_token: renovado, refresh_token: 'refresh-nuevo-ficticio', expires_in: 3600, token_type: 'bearer', user: { id: 'cuenta-ficticia', email: 'cliente@example.com', app_metadata: {}, user_metadata: {} } }) });
    }
    if (u.hostname !== 'editor.local') { pedidos.externosSinMock.push(u.origin + u.pathname); return r.abort(); }
    if (u.pathname === '/api/public/studio-data') { pedidos.catalogo.push(r.request().headers().authorization ?? ''); return r.fulfill({ contentType: 'application/json', body: '{}' }); }
    const html = u.pathname === '/host'
      ? `<iframe ${modo === 'app' ? `name="${NOMBRE_MARCO_SOLO_MIRAR}"` : ''} src="${modo === 'app' ? '/portal/estudio' : modo === 'widget-real' ? '/reservar/estudio?embed=1' : '/reservar/estudio?vista-previa=1'}"></iframe>`
      : `${modo === 'app' ? `<script>${SCRIPT_SOLO_MIRAR}</script>` : ''}<script>${bundle}</script><script>window.__listo=window.__cargar().then(()=>true)</script>`;
    return r.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
  });
  const fuera = modo === 'fuera' || modo === 'fuera-marcada';
  await page.goto(fuera ? `http://editor.local/reservar/estudio${modo === 'fuera-marcada' ? '?vista-previa=1' : ''}` : 'http://editor.local/host');
  const doc = fuera ? page.locator('html') : page.frameLocator('iframe').locator('html');
  const estado = await doc.evaluate(async (_el, modo) => {
    const w = window as unknown as { __listo: Promise<boolean>; __inicial: string; __cambios: string[]; __auxiliar: () => Promise<string | null>; __probarLimite: () => Promise<string | null> };
    await w.__listo;
    const auxiliar = modo === 'app' ? null : await w.__auxiliar();
    const limite = modo === 'reservas' ? await w.__probarLimite() : null;
    // La inicialización real del SDK renueva aunque el helper del preview haya retornado antes.
    await new Promise(r => setTimeout(r, 200));
    return { intacta: localStorage.getItem('sb-portal-auth') === w.__inicial, cambios: w.__cambios, cookie: document.cookie, auxiliar, limite };
  }, modo);
  const evidencia = test.info().outputPath('observado.json');
  await writeFile(evidencia, JSON.stringify({ pedidos, estado }, null, 2));
  await test.info().attach('observado.json', { path: evidencia, contentType: 'application/json' });
  expect(pedidos.externosSinMock).toEqual([]);
  expect(pedidos.catalogo).toHaveLength(1);
  if (fuera || modo === 'widget-real') {
    expect(pedidos.refresh).toBe(1);
    expect(pedidos.catalogo).toEqual([`Bearer ${renovado}`]);
    expect(estado.intacta).toBe(false);
    expect(estado.auxiliar).toBe(renovado);
  } else {
    expect(pedidos.catalogo).toEqual(['']);
    expect(pedidos.refresh).toBe(0);
    expect(estado.intacta).toBe(true);
    expect(estado.cambios).toEqual([]);
    expect(estado.cookie).toBe('preview-test=estable');
    expect(estado.auxiliar).toBeNull();
    if (modo === 'reservas') expect(estado.limite).toContain('vista previa no se reserva de verdad');
  }
});
