import { test, expect } from '@playwright/test';
import { build } from 'esbuild';
import { resolve } from 'node:path';

// El contenedor y el Marco REALES. Los tres formularios son sondas con estado:
// aislamos navegación, persistencia, retorno y guardias sin compilar Next ni usar backend.
let bundle: string;
test.beforeAll(async () => {
  const raiz = process.cwd();
  const r = await build({
    stdin: { contents: `import React from 'react'; import {createRoot} from 'react-dom/client';
      import {EditorWeb} from './components/editor-web/editor-web';
      for(const k of ['pushState','replaceState']) { const f=history[k].bind(history); history[k]=(...a)=>{f(...a);window.dispatchEvent(new Event('editor-url'));}; }
      window.__envios=[];
      const disponibles=new URLSearchParams(location.search).get('solo')==='app' ? ['app','widgets'] : ['app','widgets','reservas'];
      createRoot(document.getElementById('root')).render(<EditorWeb slug="estudio-sintetico" disponibles={disponibles}/>);`,
      resolveDir: raiz, loader: 'tsx', sourcefile: 'entrada-editor-test.tsx' },
    absWorkingDir: raiz, bundle: true, write: false, format: 'iife', platform: 'browser', jsx: 'automatic',
    plugins: [{ name: 'servicios-de-navegacion-y-sondas', setup(b) {
      b.onResolve({ filter: /^next\/(navigation|dynamic)$/ }, a => ({ path: a.path, namespace: 'test' }));
      b.onResolve({ filter: /^\.\/pagina-(app|widgets|reservas|bio)$/ }, a => a.importer.endsWith('/editor-web.tsx') ? ({ path: a.path, namespace: 'sonda' }) : undefined);
      b.onLoad({ filter: /.*/, namespace: 'test' }, a => ({ contents: a.path.endsWith('dynamic') ? `
        import React,{lazy,Suspense} from 'react'; export default function dynamic(loader){const C=lazy(()=>loader().then(C=>({default:C})));return p=><Suspense fallback={<p>Cargando modo</p>}><C {...p}/></Suspense>;}` : `
        import {useSyncExternalStore} from 'react'; const sub=f=>{window.addEventListener('editor-url',f);window.addEventListener('popstate',f);return()=>{window.removeEventListener('editor-url',f);window.removeEventListener('popstate',f)}};
        export const useSearchParams=()=>new URLSearchParams(useSyncExternalStore(sub,()=>location.search,()=>''));
        const router={push:u=>history.pushState({...history.state},'',u),replace:u=>history.replaceState({...history.state},'',u)};export const useRouter=()=>router;`, loader: 'tsx', resolveDir: raiz }));
      b.onLoad({ filter: /.*/, namespace: 'sonda' }, () => ({ contents: `
        import React,{useState} from 'react'; import {Marco} from ${JSON.stringify(resolve(raiz, 'components/editor-web/marco.tsx'))};
        function Sonda({modo,onPagina}) {const [valor,setValor]=useState(modo+' publicado'); const [publicado,setPublicado]=useState(valor);
          return <Marco pagina={modo} onPagina={onPagina} verHref={'/portal/estudio-sintetico'} hayCambios={valor!==publicado} aviso={null}
            guardar={{disabled:valor===publicado,guardando:false,onClick:()=>{window.__envios.push({modo,valor});setPublicado(valor)}}}
            izquierda={<label>Borrador de {modo}<input aria-label={'Borrador de '+modo} value={valor} onChange={e=>setValor(e.target.value)}/></label>}>
            <a href="/configuracion/apariencia?paso=letra">Colores y tipografía</a>
          </Marco>;
        }
        export const PaginaApp=p=><Sonda {...p} modo="app"/>;
        export const PaginaWidgets=p=><Sonda {...p} modo="widgets"/>;
        export const PaginaReservas=p=><Sonda {...p} modo="reservas"/>;
        export const PaginaBioEditor=()=>null;`, loader: 'tsx', resolveDir: raiz }));
    } }],
  });
  bundle = r.outputFiles[0].text;
});
test.beforeEach(async ({ page }) => {
  await page.route('http://editor.local/**', r => r.fulfill({ contentType: 'text/html', body: new URL(r.request().url()).pathname === '/antes'
    ? '<h1>Pantalla anterior</h1>' : '<div class="panel-app"><div id="root"></div></div><script>'+bundle+'</script>' }));
});
const modo = (page: import('@playwright/test').Page) => page.getByTestId('editor-web');

test('los tres borradores sobreviven a los cambios de modo, atrás y guardado independiente', async ({ page }) => {
  await page.goto('http://editor.local/configuracion/editor-web?pagina=app&volver=app');
  await page.getByLabel('Borrador de app').fill('#FFD1DE · Outfit');
  await modo(page).getByLabel('Página que editas').selectOption('widgets');
  await page.getByLabel('Borrador de widgets').fill('Verde y texto arena');
  await modo(page).getByLabel('Página que editas').selectOption('reservas');
  await page.getByLabel('Borrador de reservas').fill('Horario del estudio');
  await expect(page.getByTestId('editor-web')).toHaveCount(1);
  await expect(page.getByLabel('Página que editas')).toHaveCount(1);
  await page.goBack();
  await expect(page.getByLabel('Borrador de widgets')).toHaveValue('Verde y texto arena');
  await modo(page).getByRole('button', { name: 'Guardar', exact: true }).click();
  expect(await page.evaluate(() => (window as any).__envios)).toEqual([{ modo: 'widgets', valor: 'Verde y texto arena' }]);
  await modo(page).getByLabel('Página que editas').selectOption('app');
  await expect(page.getByLabel('Borrador de app')).toHaveValue('#FFD1DE · Outfit');
  await expect(modo(page).getByRole('button', { name: 'Guardar', exact: true })).toBeEnabled();
  await modo(page).getByLabel('Página que editas').selectOption('reservas');
  await expect(page.getByLabel('Borrador de reservas')).toHaveValue('Horario del estudio');
  await expect(page).toHaveURL(/pagina=reservas/);
});

test('salir avisa también del borrador de un modo oculto y conserva el origen', async ({ page }) => {
  await page.goto('http://editor.local/configuracion/editor-web?pagina=app&volver=app');
  await page.getByLabel('Borrador de app').fill('Mi color');
  await modo(page).getByLabel('Página que editas').selectOption('widgets');
  page.once('dialog', d => d.dismiss());
  await modo(page).getByRole('button', { name: 'Salir del editor' }).click();
  await expect(page).toHaveURL(/pagina=widgets/);
  await modo(page).getByLabel('Página que editas').selectOption('app');
  await expect(page.getByLabel('Borrador de app')).toHaveValue('Mi color');
  page.once('dialog', d => d.accept());
  await modo(page).getByRole('button', { name: 'Salir del editor' }).click();
  await expect(page).toHaveURL('http://editor.local/configuracion?tab=marca');
});

test('el enlace antiguo dentro del editor cambia de modo y sección sin remontar ni perder el borrador', async ({ page }) => {
  await page.goto('http://editor.local/configuracion/editor-web?pagina=app&volver=web');
  await page.getByLabel('Borrador de app').fill('Marca propia');
  await modo(page).getByLabel('Página que editas').selectOption('widgets');
  await modo(page).getByRole('link', { name: 'Colores y tipografía' }).click();
  await expect(page).toHaveURL(/pagina=app.*seccion=letra/);
  await expect(page.getByLabel('Borrador de app')).toHaveValue('Marca propia');
});

test('recargar conserva el modo y un modo no autorizado no se monta', async ({ page }) => {
  await page.goto('http://editor.local/configuracion/editor-web?pagina=app&solo=app');
  await expect(modo(page).getByRole('option', { name: 'Página de reservas' })).toBeDisabled();
  await modo(page).getByLabel('Página que editas').selectOption('widgets');
  await page.reload();
  await expect(page.getByLabel('Borrador de widgets')).toBeVisible();
  await modo(page).getByRole('button', { name: 'Salir del editor' }).click();
  await expect(page).toHaveURL('http://editor.local/configuracion?tab=marca');
});

test('historial completo con tres borradores: atrás y adelante, cancelar salida y salir una sola vez', async ({ page }) => {
  await page.goto('http://editor.local/antes');
  await page.goto('http://editor.local/configuracion/editor-web?pagina=app&volver=app');
  await page.getByLabel('Borrador de app').fill('App pendiente');
  await page.getByLabel('Página que editas').selectOption('widgets');
  await page.getByLabel('Borrador de widgets').fill('Widgets pendientes');
  await page.getByLabel('Página que editas').selectOption('reservas');
  await page.getByLabel('Borrador de reservas').fill('Reservas pendientes');
  await page.goBack();
  await expect(page.getByLabel('Borrador de widgets')).toHaveValue('Widgets pendientes');
  await page.goForward();
  await expect(page.getByLabel('Borrador de reservas')).toHaveValue('Reservas pendientes');
  await page.goBack();
  await page.goBack();
  await expect(page.getByLabel('Borrador de app')).toHaveValue('App pendiente');
  const cancelar = new Promise<void>(resolve => page.once('dialog', async d => { await d.dismiss(); resolve(); }));
  await Promise.all([page.goBack(), cancelar]);
  await expect(page).toHaveURL(/pagina=app/);
  await expect(page.getByLabel('Borrador de app')).toHaveValue('App pendiente');
  for (const modo of ['app', 'widgets', 'reservas']) {
    await expect(page.locator(`[data-modo-editor="${modo}"]`)).toHaveAttribute('data-cambios-pendientes', 'true');
  }
  let preguntas = 0;
  page.on('dialog', async d => { preguntas++; await d.accept(); });
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Pantalla anterior' })).toBeVisible();
  expect(preguntas).toBe(1);
});

test('restauración de documento vuelve a armar la guardia sin perder el borrador', async ({ page }) => {
  await page.goto('http://editor.local/configuracion/editor-web?pagina=app');
  await page.getByLabel('Borrador de app').fill('App pendiente al restaurar');
  await expect(page.locator('[data-modo-editor=app]')).toHaveAttribute('data-cambios-pendientes', 'true');
  // Evento controlado: no afirma que Chrome haya usado su caché de navegación.
  await page.evaluate(() => {
    history.replaceState({ ...history.state, editorConCambios: undefined }, '', location.href);
    dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  });
  expect(await page.evaluate(() => history.state.editorConCambios)).toBe(true);
  page.once('dialog', d => d.dismiss());
  await page.goBack();
  await expect(page.getByLabel('Borrador de app')).toHaveValue('App pendiente al restaurar');
});
