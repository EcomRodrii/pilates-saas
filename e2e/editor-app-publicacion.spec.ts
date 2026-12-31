import { test, expect } from '@playwright/test';
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { ratioContraste } from '../lib/wcag-contrast';
import { DEFAULT_THEME } from '../lib/theme-schema';

/** El editor de la app enseña una sección a la vez: se elige en el árbol de la izquierda. */
const seccion = (page: import('@playwright/test').Page, nombre: string) =>
  page.getByRole('navigation', { name: 'Secciones de tu app' }).getByRole('button', { name: nombre, exact: true }).click();

// PaginaApp y sus campos, Marco y EditorWeb reales; solo servicios y hojas externas
// (subida de fotos, instalación y CMS) sustituidos. Sin Next dev, servidor ni estudio real.
let bundle: string;
test.beforeAll(async () => {
  const raiz = process.cwd();
  const fixture = { ...DEFAULT_THEME, primary: '#FF0048', logoUrl: '/logo-del-estudio.svg', faviconUrl: '/favicon-del-estudio.png', reservarTitular: 'Horario propio', appAlumnaServidor: 1, appAlumna: { estilo: 'rubor', tipografia: 'geometrica', marca: 'fiel', boton: 'marca', encuadre: 'arriba' }, widgetWeb: { estilo: 'bosque', letra: 'serena' } };
  const virtual: Record<string, string> = {
    'next/navigation': `import {useSyncExternalStore} from 'react';const sub=f=>{addEventListener('editor-url',f);addEventListener('popstate',f);return()=>{removeEventListener('editor-url',f);removeEventListener('popstate',f)}};export const useSearchParams=()=>new URLSearchParams(useSyncExternalStore(sub,()=>location.search,()=>''));const router={push:u=>history.pushState({...history.state},'',u)};export const useRouter=()=>router;`,
    'next/dynamic': `import React,{lazy,Suspense} from 'react';export default function dynamic(loader){const C=lazy(()=>loader().then(C=>({default:C})));return p=><Suspense fallback={<p>Cargando</p>}><C {...p}/></Suspense>;}`,
    'next/link': `import React from 'react';export default function Link(p){return <a {...p}/>}`,
    '@/lib/studio-context': `export const useStudio=()=>({studio:{id:'sintetico',slug:'estudio',nombre:'Mi estudio',plan:'ESTUDIO',subscriptionStatus:'active',logoUrl:'/logo-del-estudio.svg'}});`,
    '@/lib/permisos': `export const useRol=()=>new URLSearchParams(location.search).get('rol')==='manager'?'MANAGER':'PROPIETARIO';`,
    '@/lib/estudio/interruptores-cliente': `export const useInterruptor=nombre=>nombre==='miWebNueva';`,
    './pagina-bio': 'export const PaginaBioEditor=()=>null;',
    '@/lib/billing/entitlements': `export const tieneFeature=()=>true;`,
    '@/lib/api-client': `export const fetchThemeParaEditar=async()=>structuredClone(window.__tema);export const publicarThemeApi=async campos=>{window.__envios.push(structuredClone(campos));window.__tema={...window.__tema,...campos};return {ok:true,theme:structuredClone(window.__tema)}};`,
    '@/lib/pagina-publica-cliente': `export const leerPaginaPublica=async()=>({oculta:false});`,
    '@/components/apariencia/guardado-al-momento': `import React from 'react';export const PortadaApp=()=> <p>Portada del estudio</p>;export const TituloEntrada=()=> <p>Titular de entrada del estudio</p>;`,
    '@/components/apariencia/app-en-el-movil': `import React from 'react';export const AppEnElMovil=()=> <p>Enlace y QR de mi estudio</p>;`,
    '@/lib/portal-storage': `export const subirImagenBanner=async()=>({error:'sin almacén en esta prueba'});`,
    '@/components/apariencia/mi-app-de-tienda': `export const MiAppDeTienda=()=>null;`,
    '@/components/configuracion/contenido-app/contenido-de-tu-app': `import React from 'react';export const ContenidoDeTuApp=()=> <p>Contenido propio</p>;`,
    '@/components/configuracion/tab-descubre': `export const TabDescubre=()=>null;`,
    '@/components/configuracion/contenido-app/secciones-del-inicio': `export const SeccionesDelInicio=()=>null;`,
  };
  const r = await build({ stdin: { contents: `import React from 'react';import{createRoot}from'react-dom/client';import{EditorWeb}from'./components/editor-web/editor-web';
    window.__tema=${JSON.stringify(fixture)};window.__envios=[];
    if(new URLSearchParams(location.search).get('marca')==='verde'){window.__tema.primary='#245C42';window.__tema.text='#F3E4CD';window.__tema.appAlumna={...window.__tema.appAlumna,estilo:'arena',tipografia:'editorial'};}
    for(const k of ['pushState','replaceState']){const f=history[k].bind(history);history[k]=(...a)=>{f(...a);dispatchEvent(new Event('editor-url'));};}
    createRoot(document.getElementById('root')).render(<EditorWeb slug="estudio"/>);`, resolveDir: raiz, loader: 'tsx' },
    absWorkingDir: raiz, bundle: true, write: false, format: 'iife', platform: 'browser', jsx: 'automatic',
    plugins: [{ name: 'servicios-aislados', setup(b) {
      b.onResolve({ filter: /.*/ }, a => virtual[a.path] ? { path: a.path, namespace: 'servicio' } : undefined);
      b.onLoad({ filter: /.*/, namespace: 'servicio' }, a => ({ contents: virtual[a.path], loader: 'tsx', resolveDir: raiz }));
      b.onResolve({ filter: /^\.\/pagina-(widgets|reservas)$/ }, a => a.importer.endsWith('/editor-web.tsx') ? { path: a.path, namespace: 'otro-modo' } : undefined);
      b.onLoad({ filter: /.*/, namespace: 'otro-modo' }, a => ({ contents: `import React from 'react';import{Marco}from${JSON.stringify(resolve(raiz, 'components/editor-web/marco.tsx'))};
        const P=p=><Marco pagina="${a.path.endsWith('widgets') ? 'widgets' : 'reservas'}" onPagina={p.onPagina} verHref="/reservar/estudio" hayCambios={false} guardar={{disabled:true,onClick:()=>{},guardando:false}} aviso={null} izquierda={<p>Otro modo</p>}><p>Vista propia</p></Marco>;
        export const PaginaWidgets=P;export const PaginaReservas=P;`, loader: 'tsx', resolveDir: raiz }));
    } }],
  });
  bundle = r.outputFiles[0].text;
});
test.beforeEach(async ({ page }) => {
  await page.route('http://editor.local/**', r => r.fulfill({ contentType: 'text/html', body: new URL(r.request().url()).pathname.startsWith('/portal/')
    ? '<div class="student-app">App de mi estudio</div>'
    : '<div class="panel-app"><div id="root"></div></div><script>'+bundle+'</script>' }));
});
const activo = (page: import('@playwright/test').Page) => page.getByTestId('editor-web');

for (const marca of ['rosa', 'verde']) test(`App real de marca ${marca}: conserva preferencias y publica solo su delta`, async ({ page }) => {
  await page.goto(`http://editor.local/configuracion/editor-web?pagina=app&seccion=color&volver=app&marca=${marca}`);
  await page.getByLabel('Color de tu marca en hexadecimal', { exact: true }).fill('#245C42');
  await page.getByRole('radiogroup', { name: 'Color del botón principal' }).getByRole('radio', { name: 'Otro' }).click();
  await page.getByLabel('Color de los botones en hexadecimal', { exact: true }).fill('#FFD1DE');
  await seccion(page, 'Tipografía');
  await page.getByRole('radiogroup', { name: 'Tipografía de la app' }).getByRole('radio', { name: /Serena/ }).click();
  await activo(page).getByLabel('Página que editas').selectOption('widgets');
  await page.getByTestId('editor-web').getByLabel('Página que editas').selectOption('reservas');
  await page.getByTestId('editor-web').getByLabel('Página que editas').selectOption('app');
  await seccion(page, 'Colores');
  await expect(page.getByLabel('Color de los botones en hexadecimal', { exact: true })).toHaveValue('#FFD1DE');
  await seccion(page, 'Tipografía');
  await expect(page.getByRole('radio', { name: /Serena/ })).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('iframe')).toHaveAttribute('name', 'tentare-solo-mirar');
  const colores = await page.frameLocator('iframe').locator('.student-app').evaluate(el => {
    const css = getComputedStyle(el); return { fondo: css.getPropertyValue('--primary').trim(), texto: css.getPropertyValue('--primary-foreground').trim() };
  });
  expect(colores.fondo).toBe('#FFD1DE');
  expect(ratioContraste(colores.fondo, colores.texto)).toBeGreaterThanOrEqual(4.5);
  await activo(page).getByRole('button', { name: 'Guardar', exact: true }).click();
  const { envios, tema } = await page.evaluate(() => ({ envios: (window as any).__envios, tema: (window as any).__tema }));
  expect(envios).toHaveLength(1);
  expect(Object.keys(envios[0]).sort()).toEqual(marca === 'rosa' ? ['appAlumna', 'primary'] : ['appAlumna']);
  expect(envios[0]).toMatchObject({ appAlumna: { botonColor: '#FFD1DE', boton: 'propio', botonContraste: 'texto', tipografia: 'serena', encuadre: 'arriba' } });
  expect(tema.primary).toBe('#245C42');
  if (marca === 'verde') expect(tema.text).toBe('#F3E4CD');
  expect(tema).toMatchObject({ logoUrl: '/logo-del-estudio.svg', faviconUrl: '/favicon-del-estudio.png', reservarTitular: 'Horario propio', widgetWeb: { estilo: 'bosque', letra: 'serena' } });
});

test('el manager conserva Contenido pero no ve ni publica los controles de marca', async ({ page }) => {
  await page.goto('http://editor.local/configuracion/editor-web?pagina=app&rol=manager');
  await expect(page.getByText('Contenido propio', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Color de tu marca en hexadecimal', { exact: true })).toHaveCount(0);
  await expect(activo(page).getByRole('button', { name: 'Guardar', exact: true })).toBeDisabled();
});
