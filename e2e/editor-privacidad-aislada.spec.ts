import { test, expect } from '@playwright/test';
import { build } from 'esbuild';
import { SCRIPT_SOLO_MIRAR, NOMBRE_MARCO_SOLO_MIRAR } from '../lib/student/solo-mirar';
let bundle: string;
test.beforeAll(async () => {
  const virtual: Record<string, string> = {
    '@/lib/db/supabase-portal': `export const supabasePortal={auth:{getSession:async()=>{window.__sesiones++;return {data:{session:{access_token:'token-ficticio',user:{id:'alumna-ficticia'}}},error:null}}}};`,
    '@/lib/student/cuenta-prevista': `export const cuentaPrevista=()=>{window.__lecturasCuenta++;return null};export const avisarSiEsOtraCuenta=()=>{window.__cuentas++};`,
  };
  const r = await build({ stdin: { contents: `import{portalAuthHeader,cargarDatosPublicos}from'./lib/student/api-publica';window.__sesiones=0;window.__cuentas=0;window.__lecturasCuenta=0;window.__cabecera=portalAuthHeader;window.__catalogo=cargarDatosPublicos;`, resolveDir: process.cwd(), loader: 'ts' }, absWorkingDir: process.cwd(), bundle: true, write: false, format: 'iife', platform: 'browser', plugins: [{ name: 'solo-servicios-de-sesion', setup(b) {
    b.onResolve({ filter: /.*/ }, a => virtual[a.path] ? { path: a.path, namespace: 'sesion' } : undefined);
    b.onLoad({ filter: /.*/, namespace: 'sesion' }, a => ({ contents: virtual[a.path], loader: 'ts' }));
  } }] });
  bundle = r.outputFiles[0].text;
});
test('la cabecera real no consulta ni envía la sesión en preview; fuera la conserva', async ({ page }) => {
  const autorizaciones: string[] = [];
  let catalogos = 0;
  await page.addInitScript(() => { localStorage.setItem('sb-portal-auth', 'sesion-ficticia-conservada'); document.cookie = 'preferencia-test=estable; Path=/'; });
  await page.route('http://editor.local/**', r => {
    const path = new URL(r.request().url()).pathname;
    if (path === '/api/public/studio-data') {
      catalogos++;
      if (r.request().headers().authorization) autorizaciones.push(r.request().headers().authorization);
      return r.fulfill({ contentType: 'application/json', body: '{}' });
    }
    return r.fulfill({ contentType: 'text/html; charset=utf-8', body: path === '/editor'
      ? `<iframe name="${NOMBRE_MARCO_SOLO_MIRAR}" src="/marco"></iframe>`
      : `<script>${SCRIPT_SOLO_MIRAR}</script><script>${bundle}</script>` });
  });
  await page.goto('http://editor.local/editor');
  const marco = page.frameLocator('iframe');
  await expect(marco.locator('html')).toHaveAttribute('data-solo-mirar', '');
  const resultado = await marco.locator('html').evaluate(async () => {
    const h = await (window as any).__cabecera();
    await (window as any).__catalogo('estudio-sintetico');
    return { h, sesiones: (window as any).__sesiones, cuentas: (window as any).__cuentas, lecturasCuenta: (window as any).__lecturasCuenta, storage: localStorage.getItem('sb-portal-auth'), cookie: document.cookie };
  });
  expect(resultado).toEqual({ h: {}, sesiones: 0, cuentas: 0, lecturasCuenta: 0, storage: 'sesion-ficticia-conservada', cookie: 'preferencia-test=estable' });
  expect(catalogos).toBe(1);
  expect(autorizaciones).toEqual([]);
  await page.goto('http://editor.local/real');
  const real = await page.evaluate(async () => ({ h: await (window as any).__cabecera(), sesiones: (window as any).__sesiones, cuentas: (window as any).__cuentas, lecturasCuenta: (window as any).__lecturasCuenta, storage: localStorage.getItem('sb-portal-auth'), cookie: document.cookie }));
  expect(real).toEqual({ h: { Authorization: 'Bearer token-ficticio' }, sesiones: 1, cuentas: 1, lecturasCuenta: 1, storage: 'sesion-ficticia-conservada', cookie: 'preferencia-test=estable' });
});
