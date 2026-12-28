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
