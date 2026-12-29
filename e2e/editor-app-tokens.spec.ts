import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { temaAppCssText, resolverApariencia, colorCorregido, acentoDe } from '../lib/student/apariencia';

// Pruebas aisladas: CSS real, sin servidor, estudios, sesión ni escrituras.
const student = ['student.css', 'student-tokens.css'].map(f =>
  readFileSync(join(process.cwd(), 'app/portal/[slug]', f), 'utf8')).join('\n');

test('el borrador y la publicada conservan los mismos tokens por estudio', async ({ page }) => {
  const marcas = [
    { primary: '#245C42', fuente: 'Figtree', app: { estilo: 'arena', tipografia: 'editorial', marca: 'fiel', boton: 'marca' } },
    { primary: '#FF0048', fuente: 'Outfit', app: { estilo: 'rubor', tipografia: 'geometrica', marca: 'fiel', boton: 'propio', botonColor: '#FFD1DE', acento: '#000000' } },
    { primary: '#2858AD', fuente: 'InstrumentSans', app: { estilo: 'carbon', tipografia: 'serena', boton: 'propio', botonColor: '#F3E4CD' } },
  ];
  for (const marca of marcas) {
    const original = JSON.stringify(marca);
    const publicado = temaAppCssText(marca.primary, marca.app);
    const borrador = temaAppCssText(marca.primary, marca.app, '.student-app.student-app', { completo: true });
    const fuentes = ':root{--font-outfit:Outfit;--font-figtree:Figtree;--font-libre-caslon:Caslon;--font-jakarta:Jakarta;--font-cormorant:Cormorant;--font-display:InstrumentSerif;--font-ui:InstrumentSans}';
    const contenido = `<div class="student-app" data-capa="nueva"><h1>Título</h1><button class="btn btn--primary">Reservar</button></div>`;
    const medir = () => page.locator('button').evaluate(el => {
      const s = getComputedStyle(el);
      const h = getComputedStyle(document.querySelector('h1')!);
      const app = getComputedStyle(document.querySelector('.student-app')!);
      return { fondo: s.backgroundColor, texto: s.color, fuente: s.fontFamily, titulo: h.fontFamily, radio: s.borderRadius,
        boton: app.getPropertyValue('--studio-primary').trim(), acento: app.getPropertyValue('--studio-accent').trim(),
        fuenteElegida: app.getPropertyValue('--studio-font-sans').trim() };
    });
    await page.setContent(`<style>${fuentes}${student}</style><style>${publicado}</style>${contenido}`);
    const real = await medir();
    const app = resolverApariencia(marca.app);
    expect(real.boton).toBe(app.botonColor ? colorCorregido(app.botonColor, app).accent : acentoDe(marca.primary, { ...app, acento: undefined }).accent);
    expect(real.acento).toBe(acentoDe(marca.primary, app).accent);
    expect(real.fuenteElegida).not.toBe('');
    expect(real.fuente).toContain(marca.fuente);
    await page.setContent(`<style>${fuentes}${student}</style><style>${borrador}</style><style>${publicado}</style>${contenido}`);
    expect(await medir()).toEqual(real);
    expect(JSON.stringify(marca)).toBe(original);
  }
  // El rosa claro del vídeo se corrige por contraste; no es una pérdida del borrador.
  expect(colorCorregido('#FFD1DE', resolverApariencia({ estilo: 'rubor', marca: 'fiel' })).accent).toBe('#DB003E');
});

test('el texto arena explícito se conserva sobre el botón verde', async ({ page }) => {
  await page.setContent(`<style>${student}
    .student-app{--studio-primary:#245C42;--studio-primary-foreground:#F3E4CD}
    </style><div class="student-app" data-capa="nueva"><button class="btn btn--primary">Reservar</button></div>`);
  await expect(page.locator('button')).toHaveCSS('background-color', 'rgb(36, 92, 66)');
  await expect(page.locator('button')).toHaveCSS('color', 'rgb(243, 228, 205)');
});

test('lo seleccionado se lee con un color de detalles claro, a 320 y 390 y en dos marcas', async ({ page }) => {
  const piezas = `
    <div class="student-app" data-capa="nueva">
      <div class="reserva__chips opciones-pago" style="flex-direction:column">
        <label class="reserva__chip" data-elegida><input type="radio" checked>
          <span><span data-texto>Bono de 10</span><span class="reserva__chip-precio" data-texto>95 €</span></span>
          <span class="t-meta" data-texto>Quedan 4 clases</span></label>
      </div>
      <div class="reserva__metodos"><button type="button" aria-pressed="true" data-texto>Tarjeta</button></div>
      <div class="chips-tienda"><button type="button" aria-pressed="true" data-texto>Bonos</button></div>
      <p class="metodo-elegido" data-texto>Pagas con tu tarjeta</p>
    </div>`;
  const marcas = [{ estilo: 'rubor', acento: '#FFDBE5' }, { estilo: 'crema', acento: '#6666FF' }];
  for (const ancho of [320, 390]) {
    await page.setViewportSize({ width: ancho, height: 700 });
    for (const marca of marcas) {
      await page.setContent(`<style>${student}</style><style>${temaAppCssText('#8A3B5E', marca)}</style><style>*{transition:none!important}</style>${piezas}`);
      const malas = await page.locator('[data-texto]').evaluateAll((nodos) => {
        const lienzo = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
        // Pinta en orden los fondos de los antepasados (también `color-mix`) y lee el píxel que queda.
        const pixel = (capas: string[]) => {
          lienzo.clearRect(0, 0, 1, 1);
          for (const c of capas) { lienzo.fillStyle = c; lienzo.fillRect(0, 0, 1, 1); }
          return [...lienzo.getImageData(0, 0, 1, 1).data].slice(0, 3);
        };
        const luz = (rgb: number[]) => rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
          .reduce((t, v, i) => t + v * [0.2126, 0.7152, 0.0722][i], 0);
        return nodos.flatMap((n) => {
          const capas = ['#FFFFFF'];
          for (let e: Element | null = n; e; e = e.parentElement) capas.splice(1, 0, getComputedStyle(e).backgroundColor);
          const [a, b] = [luz(pixel(capas)), luz(pixel([...capas, getComputedStyle(n).color]))];
          const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
          return ratio >= 4.5 ? [] : [`${n.textContent}: ${ratio.toFixed(2)}`];
        });
      });
      expect(malas, `${marca.estilo} ${marca.acento} a ${ancho}`).toEqual([]);
      if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/seleccionado-${marca.estilo}-${ancho}.png` });
    }
  }
});
