import { test, expect, type Page } from '@playwright/test';
import { build } from 'esbuild';

// Usa el aviso real con un servidor de compra simulado mediante estados.
async function montar(page: Page, protegido: boolean) {
  const bundle = await build({
    stdin: {
      contents: `import React,{useState} from 'react';
        import {createRoot} from 'react-dom/client';
        import {flushSync} from 'react-dom';
        import {AvisoRegistroCompra} from './components/reservar/aviso-registro-compra';
        function App() {
          const [estado, setEstado] = useState(0);
          window.avanzar = n => flushSync(() => setEstado(n));
          if (estado === 3) return <p>Otra página</p>;
          const mensaje = estado === 0 ? 'Regístrate antes de comprar' : 'Registro completado';
          return <div id="aviso">${protegido
            ? '<AvisoRegistroCompra mensaje={mensaje} mostrarRegistro={estado === 0} onRegistro={()=>setEstado(1)} estiloBoton={{}}/>'
            : '{mensaje}{estado === 0 && <button onClick={()=>setEstado(1)}>Registrarme</button>}'}</div>;
        }
        window.errores = [];
        flushSync(()=>createRoot(document.getElementById('raiz'), {onUncaughtError:e=>window.errores.push(e.name)}).render(<App/>));`,
      resolveDir: process.cwd(), loader: 'tsx',
    },
    bundle: true, write: false, format: 'iife', platform: 'browser', jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  await page.setContent('<div id="raiz"></div>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await expect(page.locator('#aviso')).toContainText('Regístrate antes de comprar');
}

async function traducir(page: Page) {
  await page.evaluate(() => {
    const raiz = document.querySelector('#aviso')!;
    const walker = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT);
    const textos: Node[] = [];
    while (walker.nextNode()) textos.push(walker.currentNode);
    for (const texto of textos) {
      const font = document.createElement('font');
      font.textContent = 'Traducido: ' + texto.textContent;
      texto.parentNode!.replaceChild(font, texto);
    }
  });
}

test('control reproduce texto antiguo al cambiar el aviso sin encapsular', async ({ page }) => {
  await montar(page, false);
  await traducir(page);
  await page.getByRole('button', { name: /Registrarme/ }).click();
  await expect(page.locator('#aviso')).toContainText('Traducido: Regístrate antes de comprar');
});

test('registro traducido cambia el aviso y permite navegar sin texto antiguo', async ({ page }) => {
  await montar(page, true);
  await traducir(page);
  await page.getByRole('button', { name: /Registrarme/ }).click();
  await expect(page.locator('#aviso')).toHaveText('Registro completado');
  await page.evaluate(() => (window as unknown as { avanzar: (n: number) => void }).avanzar(3));
  await expect(page.locator('#raiz')).toHaveText('Otra página');
  expect(await page.evaluate(() => (window as unknown as { errores: string[] }).errores)).toEqual([]);
});
