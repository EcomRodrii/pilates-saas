import { test, expect, type Page } from '@playwright/test';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Un traductor o una extensión cambian nuestros nodos de texto por `<font>`. React conserva la referencia al nodo
// viejo, y al quitarlo (`removeChild`) o insertar delante de él (`insertBefore`) la pantalla entera se cae.
// Aquí se simula ese cambio con los componentes reales; no hace falta servidor.
let codigo = '';
test.beforeAll(async () => {
  const r = await build({
    stdin: {
      contents: `import React,{useState} from 'react';import{createRoot}from'react-dom/client';import{flushSync}from'react-dom';
        import{Button}from'./components/student/ui/Button';import{Sheet}from'./components/student/ui/Sheet';
        function Prueba(){const[cargando,setCargando]=useState(false);const[hoja,setHoja]=useState(false);
          window.__cargar=v=>flushSync(()=>setCargando(v));window.__hoja=v=>flushSync(()=>setHoja(v));
          return <main>
            <Button loading={cargando} id="entrar">Entrar</Button>
            <Button loading={cargando} id="pagar">Pagar {12} €</Button>
            <Sheet open={hoja} onClose={()=>{}} label="Condiciones"><p>Texto de la hoja</p></Sheet>
          </main>}
        window.__errores=[];
        createRoot(document.getElementById('raiz'),{onUncaughtError:e=>window.__errores.push(e.message)}).render(<Prueba/>);`,
      resolveDir: process.cwd(), loader: 'tsx',
    },
    bundle: true, write: false, format: 'iife', platform: 'browser', jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' }, tsconfig: resolve(process.cwd(), 'tsconfig.json'),
  });
  codigo = r.outputFiles[0].text;
});

async function montar(page: Page) {
  await page.setContent('<div id="raiz"></div>');
  await page.addScriptTag({ content: codigo });
  await expect(page.locator('#entrar')).toHaveText('Entrar');
}

/** Lo que hace un traductor: cada texto pasa a vivir dentro de un `<font>` y el nodo original queda suelto. */
const traducir = (page: Page) => page.evaluate(() => {
  const paseo = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest('script,style') || !n.textContent?.trim() ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const textos: Text[] = [];
  while (paseo.nextNode()) textos.push(paseo.currentNode as Text);
  for (const t of textos) {
    const font = document.createElement('font');
    font.textContent = t.textContent;
    t.replaceWith(font);
  }
});

const errores = (page: Page) => page.evaluate(() => (window as unknown as { __errores: string[] }).__errores);
const poner = (page: Page, que: '__cargar' | '__hoja', v: boolean) =>
  page.evaluate(([f, valor]) => (window as unknown as Record<string, (v: boolean) => void>)[f as string](valor as boolean), [que, v] as const);

test('un botón que pasa a «Un momento…» aguanta que le hayan cambiado el texto', async ({ page }) => {
  await montar(page);
  await traducir(page);
  await poner(page, '__cargar', true);
  expect(await errores(page)).toEqual([]);
  await expect(page.locator('#entrar')).toHaveText('Un momento…');
  await expect(page.locator('#pagar')).toHaveText('Un momento…');
  await traducir(page);
  await poner(page, '__cargar', false);
  expect(await errores(page)).toEqual([]);
  await expect(page.locator('#entrar')).toHaveText('Entrar');
  await expect(page.locator('#pagar')).toHaveText('Pagar 12 €');
});

test('la hoja en portal se abre y se cierra con el texto cambiado', async ({ page }) => {
  await montar(page);
  for (let i = 0; i < 2; i++) {
    await poner(page, '__hoja', true);
    await traducir(page);
    await poner(page, '__hoja', false);
  }
  expect(await errores(page)).toEqual([]);
});

test('el botón se llama, se ve y se desactiva igual que sin el envoltorio', async ({ page }) => {
  await montar(page);
  await page.addStyleTag({ content: readFileSync(resolve(process.cwd(), 'app/portal/[slug]/student.css'), 'utf8') });
  await expect(page.getByRole('button', { name: 'Pagar 12 €', exact: true })).toBeEnabled();
  const medidas = await page.evaluate(() => {
    const medir = (dentro: string) => {
      const b = document.createElement('button');
      b.className = 'btn btn--primary';
      b.innerHTML = dentro;
      const caja = document.createElement('div');
      caja.className = 'student-app';
      caja.append(b);
      document.body.append(caja);
      return [b.offsetWidth, b.offsetHeight];
    };
    const hijos = '<i style="width:14px;height:14px"></i>Pagar';
    return { suelto: medir(hijos), envuelto: medir(`<span style="display:contents">${hijos}</span>`) };
  });
  expect(medidas.envuelto).toEqual(medidas.suelto);
  await poner(page, '__cargar', true);
  const ocupado = page.getByRole('button', { name: 'Un momento…', exact: true });
  await expect(ocupado).toHaveCount(2);
  await expect(ocupado.first()).toBeDisabled();
  await expect(ocupado.first()).toHaveAttribute('aria-busy', 'true');
});
