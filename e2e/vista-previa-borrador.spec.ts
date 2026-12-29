import { test, expect, type Page, type Frame } from '@playwright/test';
import { build, type Plugin } from 'esbuild';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { temaAppCssText } from '../lib/student/apariencia';
import { tarjetasEnVista, MENSAJE_CONTENIDO, MENSAJE_CONTENIDO_LISTO, type ContenidoEnBorrador } from '../lib/student/borrador-contenido';
import type { BannerPortal } from '../lib/types';

// Las piezas reales del Inicio («Descubre» y el mensaje destacado) dentro de un marco, recibiendo el borrador del
// editor. Datos sintéticos, sin servidor, sin sesión y sin escrituras. La app publicada no tiene nada puesto.
const css = ['student.css', 'student-tokens.css'].map((f) => readFileSync(join(process.cwd(), 'app/portal/[slug]', f), 'utf8')).join('\n');
let codigo = '';

const sustitutos: Record<string, string> = {
  '@/lib/student/datos': 'export const getDescubre=async()=>[];export const getMensajeDestacado=async()=>null;',
  'next/link': "import React from 'react';export default ({href,children,...p})=><a href={String(href)} {...p}>{children}</a>;",
  '@/components/student/ui/Foto': "export const Foto=({style})=><img alt='' style={style}/>;",
};
const sinServidor: Plugin = {
  name: 'sin-servidor',
  setup(b) {
    b.onResolve({ filter: /^(@\/lib\/student\/datos|next\/link|@\/components\/student\/ui\/Foto)$/ }, (a) => ({ path: a.path, namespace: 'sustituto' }));
    b.onLoad({ filter: /.*/, namespace: 'sustituto' }, (a) => ({ contents: sustitutos[a.path], loader: 'jsx', resolveDir: process.cwd() }));
  },
};

test.beforeAll(async () => {
  const r = await build({
    stdin: {
      contents: `import React from 'react';import{createRoot}from'react-dom/client';
        import{Descubre}from'./components/student/domain/Descubre';import{MensajeDestacado}from'./components/student/domain/MensajeDestacado';
        createRoot(document.getElementById('raiz')).render(<><MensajeDestacado slug="muestra"/><div className="px"><Descubre slug="muestra" href={(p)=>p}/></div></>);`,
      resolveDir: process.cwd(), loader: 'tsx',
    },
    bundle: true, write: false, format: 'iife', platform: 'browser', jsx: 'automatic', plugins: [sinServidor],
    define: { 'process.env': '{"NODE_ENV":"production","NEXT_PUBLIC_SUPABASE_URL":"http://editor.local"}' }, tsconfig: resolve(process.cwd(), 'tsconfig.json'),
  });
  codigo = r.outputFiles[0].text;
});

const HOY = '2026-10-15';
const tarjeta = (id: string, extra: Partial<BannerPortal> = {}): BannerPortal => ({
  id, studioId: 'muestra', imagenUrl: 'https://fotos.example.com/a.jpg', titulo: id, texto: null, linkTipo: 'interno', linkValor: '/reservar',
  ubicacion: ['home'], activo: true, orden: 0, fechaInicio: null, fechaFin: null, ...extra,
} as BannerPortal);

async function montar(page: Page, ancho: number, apariencia: Record<string, string> = { estilo: 'rubor', acento: '#FFDBE5' }) {
  await page.setViewportSize({ width: 800, height: 800 });
  const escrituras: string[] = [];
  page.on('request', (r) => { if (r.method() !== 'GET') escrituras.push(r.url()); });
  await page.route('http://editor.local/**', (r) => r.fulfill({
    contentType: 'text/html; charset=utf-8',
    body: new URL(r.request().url()).pathname === '/app'
      ? `<style>${css}</style><style>${temaAppCssText('#8A3B5E', apariencia)}</style><style>*{animation:none!important}</style><div class="student-app" data-capa="nueva" id="raiz"></div>`
      : `<iframe name="tentare-solo-mirar" src="/app" style="width:${ancho}px;height:700px;border:0"></iframe>
         <script>window.borrador=null;addEventListener('message',e=>{if(e.data&&e.data.tipo==='${MENSAJE_CONTENIDO_LISTO}'&&window.borrador)e.source.postMessage({tipo:'${MENSAJE_CONTENIDO}',contenido:window.borrador},location.origin)})</script>`,
  }));
  await page.goto('http://editor.local/');
  await expect.poll(() => page.frames().length).toBe(2);
  const marco = page.frames()[1];
  await marco.waitForLoadState();
  await marco.addScriptTag({ content: codigo });
  return { marco, escrituras };
}

const escribir = (page: Page, contenido: ContenidoEnBorrador) => page.evaluate(([tipo, c]) => {
  (window as unknown as { borrador: unknown }).borrador = c;
  document.querySelector('iframe')!.contentWindow!.postMessage({ tipo, contenido: c }, location.origin);
}, [MENSAJE_CONTENIDO, contenido] as const);

/** Textos que no llegan a 4,5:1 sobre lo que tienen detrás (también `color-mix` y colores heredados). */
const malContraste = (marco: Frame) => marco.locator('[data-testid=mensaje-destacado] span, [data-testid=descubre] h2, [data-testid=descubre] li span').evaluateAll((nodos) => {
  const lienzo = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  const pixel = (capas: string[]) => { for (const c of capas) { lienzo.fillStyle = c; lienzo.fillRect(0, 0, 1, 1); } return [...lienzo.getImageData(0, 0, 1, 1).data].slice(0, 3); };
  const luz = (rgb: number[]) => rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((t, v, i) => t + v * [0.2126, 0.7152, 0.0722][i], 0);
  return nodos.filter((n) => [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent!.trim())).flatMap((n) => {
    const fondos: string[] = [];
    for (let e: Element | null = n; e; e = e.parentElement) fondos.unshift(getComputedStyle(e).backgroundColor);
    const [a, b] = [luz(pixel(['#FFFFFF', ...fondos])), luz(pixel(['#FFFFFF', ...fondos, getComputedStyle(n).color]))];
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    return ratio >= 4.5 ? [] : [`${n.textContent}: ${ratio.toFixed(2)}`];
  });
});

for (const ancho of [320, 390]) {
  test(`a ${ancho}: el mensaje sin guardar y la tarjeta oculta que se edita se ven, marcada como oculta`, async ({ page }) => {
    const { marco, escrituras } = await montar(page, ancho);
    await expect(marco.getByTestId('mensaje-destacado')).toHaveCount(0);
    await expect(marco.getByTestId('descubre')).toHaveCount(0);

    await escribir(page, { mensaje: 'Cerramos el lunes.', tarjetas: [], foco: 'mensaje' });
    await expect(marco.getByTestId('mensaje-destacado')).toContainText('Cerramos el lunes.');
    await escribir(page, { mensaje: null, tarjetas: [], foco: 'tarjetas' });
    await expect(marco.getByTestId('mensaje-destacado')).toHaveCount(0);
    await expect(marco.getByTestId('descubre')).toContainText('Aquí saldrán tus tarjetas');

    const tarjetas = tarjetasEnVista([tarjeta('Taller', { activo: false }), tarjeta('Otra oculta', { activo: false })], 'Taller', HOY);
    await escribir(page, { mensaje: null, tarjetas, foco: 'tarjetas' });
    await expect(marco.getByTestId('descubre')).toContainText('Solo la ves tú');
    await expect(marco.getByTestId('descubre')).not.toContainText('Otra oculta');
    expect(await malContraste(marco)).toEqual([]);

    await escribir(page, { mensaje: null, tarjetas: tarjetasEnVista([tarjeta('Sin foto', { imagenUrl: '', activo: false })], 'Sin foto', HOY), foco: 'tarjetas' });
    await expect(marco.getByTestId('descubre')).toContainText('Sin foto no sale');
    expect(await malContraste(marco)).toEqual([]);
    expect(await marco.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    if (process.env.CAPTURAS) await page.locator('iframe').screenshot({ path: `${process.env.CAPTURAS}/borrador-oculta-${ancho}.png` });
    expect(escrituras).toEqual([]);
  });

  test(`a ${ancho}: tarjetas 16:9 con la siguiente asomando, botón solo con destino y una sola a todo el ancho`, async ({ page }) => {
    const { marco } = await montar(page, ancho, { estilo: 'carbon', acento: '#FFDBE5' });
    const tres = tarjetasEnVista([
      tarjeta('Taller', { texto: null }), tarjeta('Solo informa', { linkTipo: 'ninguno', linkValor: '' }), tarjeta('x', { titulo: '' }),
    ], null, HOY);
    await escribir(page, { mensaje: 'Hola', tarjetas: tres, foco: 'tarjetas' });
    if (process.env.CAPTURAS) await page.locator('iframe').screenshot({ path: `${process.env.CAPTURAS}/borrador-tarjetas-${ancho}.png` });
    const filas = marco.getByTestId('descubre').locator('li');
    await expect(filas).toHaveCount(3);
    const [t0, t1] = [(await filas.nth(0).boundingBox())!, (await filas.nth(1).boundingBox())!];
    const pantalla = (await page.locator('iframe').boundingBox())!;
    expect(t0.width / t0.height).toBeCloseTo(16 / 9, 1);
    expect(t1.x).toBeLessThan(pantalla.x + pantalla.width);
    expect(t1.x + t1.width).toBeGreaterThan(pantalla.x + pantalla.width);
    await expect(filas.nth(0)).toContainText('Ver más');
    await expect(filas.nth(1)).not.toContainText('Ver más');
    await expect(filas.nth(2)).toHaveText('');
    expect(await malContraste(marco)).toEqual([]);

    await escribir(page, { mensaje: null, tarjetas: tres.slice(0, 1), foco: 'tarjetas' });
    await expect(filas).toHaveCount(1);
    const fila = await filas.first().evaluate((li) => ({ li: li.getBoundingClientRect().width, caja: li.closest('section')!.getBoundingClientRect().width }));
    expect(fila.li).toBeCloseTo(fila.caja, 0);
  });
}

test('un mensaje que no viene del marco que la contiene no cambia nada', async ({ page }) => {
  const { marco } = await montar(page, 390);
  await marco.evaluate((tipo) => window.postMessage({ tipo, contenido: { mensaje: 'colado', tarjetas: [], foco: 'mensaje' } }, location.origin), MENSAJE_CONTENIDO);
  await page.waitForTimeout(300);
  await expect(marco.getByTestId('mensaje-destacado')).toHaveCount(0);
});
