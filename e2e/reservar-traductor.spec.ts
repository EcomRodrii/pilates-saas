import { test, expect, type Page } from '@playwright/test';
import { build } from 'esbuild';

// Sentry JAVASCRIPT-NEXTJS-6B: `removeChild` en /reservar con la página traducida (`button > font > font` en las
// migas). Componente mínimo con los dos cambios de React que rompe un traductor; no hace falta servidor.
async function paquete(conProteccion: boolean) {
  const r = await build({
    stdin: {
      contents: `${conProteccion ? "import'./lib/reservar/aguantar-traductor';" : ''}
        import React,{useState} from 'react';import{createRoot}from'react-dom/client';import{flushSync}from'react-dom';
        function Prueba(){const[v,setV]=useState(true);window.__ver=x=>flushSync(()=>setV(x));
          return <main><p id="quita">{v&&'Acceder'}<b>·</b></p><p id="inserta">{!v&&<i>Hola </i>}{'Reservar'}</p></main>}
        window.__errores=[];
        createRoot(document.getElementById('raiz'),{onUncaughtError:e=>window.__errores.push(e.name)}).render(<Prueba/>);`,
      resolveDir: process.cwd(), loader: 'tsx',
    },
    bundle: true, write: false, format: 'iife', platform: 'browser', jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  return r.outputFiles[0].text;
}

async function traducirYCambiar(page: Page, conProteccion: boolean) {
  await page.setContent('<div id="raiz"></div>');
  await page.addScriptTag({ content: await paquete(conProteccion) });
  await expect(page.locator('#quita')).toHaveText('Acceder·');
  await page.evaluate(() => {
    for (const id of ['quita', 'inserta']) {
      const texto = document.getElementById(id)!.firstChild!;
      const font = document.createElement('font');
      font.textContent = texto.textContent;
      texto.replaceWith(font);
    }
    (window as unknown as { __ver: (v: boolean) => void }).__ver(false);
  });
  return page.evaluate(() => (window as unknown as { __errores: string[] }).__errores);
}

test('CONTROL: sin la protección, la página traducida se cae', async ({ page }) => {
  expect(await traducirYCambiar(page, false)).toContain('NotFoundError');
});

test('con la protección, React sigue pintando', async ({ page }) => {
  expect(await traducirYCambiar(page, true)).toEqual([]);
  await expect(page.locator('#inserta i')).toHaveText('Hola ');
});
