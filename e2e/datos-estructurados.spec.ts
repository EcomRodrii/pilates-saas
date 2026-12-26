import { test, expect } from '@playwright/test';
import { faqPageLd } from '../lib/seo/faq-jsonld.ts';
import { FAQ_AYUDA, FAQ_DESARROLLADORES, FAQ_ESTUDIOS, FAQ_SEGURIDAD, FAQ_SOPORTE } from '../lib/seo/faq-hubs.ts';

// ─────────────────────────────────────────────────────────────────────────────
// Los datos estructurados de los índices y las páginas sueltas (26-dic-2026), leídos del HTML que recibe un buscador o un
// asistente de IA, sin ejecutar JavaScript:
//  · cada una se describe a sí misma (WebPage o la que le toque) y dice dónde está (migas);
//  · todas apuntan a la MISMA organización;
//  · las preguntas del marcado son las que se leen en la página;
//  · y tiene una imagen para compartir que existe.
// ─────────────────────────────────────────────────────────────────────────────

test.setTimeout(240_000);

const ORIGEN = 'https://www.tentare.app';
type Nodo = Record<string, unknown> & { '@type'?: string };

const PAGINAS = [
  { ruta: '/comparativa', tipo: 'CollectionPage' },
  { ruta: '/funcionalidades', tipo: 'CollectionPage' },
  { ruta: '/soluciones', tipo: 'CollectionPage' },
  { ruta: '/precios', tipo: 'WebPage' },
  { ruta: '/academy', tipo: 'WebPage' },
  { ruta: '/seguridad', tipo: 'WebPage', faq: FAQ_SEGURIDAD },
  { ruta: '/estudios', tipo: 'CollectionPage', faq: FAQ_ESTUDIOS },
  { ruta: '/desarrolladores', faq: FAQ_DESARROLLADORES },
  { ruta: '/ayuda', tipo: 'CollectionPage', faq: FAQ_AYUDA },
  { ruta: '/ayuda/novedades', tipo: 'CollectionPage' },
  { ruta: '/edicion/invierno-26', tipo: 'CollectionPage' },
  { ruta: '/soporte', tipo: 'ContactPage', faq: FAQ_SOPORTE },
  { ruta: '/legal', tipo: 'WebPage' },
  { ruta: '/privacidad', tipo: 'WebPage' },
  { ruta: '/terminos', tipo: 'WebPage' },
  { ruta: '/cookies', tipo: 'WebPage' },
] as const;

const desescapar = (t: string) => t.replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

for (const p of PAGINAS) {
  test(`${p.ruta}: se describe, dice dónde está y tiene imagen para compartir`, async ({ request }) => {
    const res = await request.get(p.ruta, { timeout: 120_000 });
    expect(res.status()).toBe(200);
    const html = await res.text();
    const nodos = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]) as Nodo);
    const de = (tipo: string) => nodos.filter((n) => n['@type'] === tipo);
    const url = `${ORIGEN}${p.ruta}`;

    if ('tipo' in p) {
      expect(de(p.tipo), `${p.tipo} (hay ${nodos.map((n) => n['@type']).join(', ')})`).toHaveLength(1);
      const nodo = de(p.tipo)[0];
      expect(nodo).toMatchObject({ url, inLanguage: 'es-ES' });
      expect(String(nodo.name ?? '').length).toBeGreaterThan(5);
    }
    // Las migas acaban en la propia página.
    expect(de('BreadcrumbList')).toHaveLength(1);
    const migas = de('BreadcrumbList')[0].itemListElement as { position: number; item: string }[];
    expect(migas.map((m) => m.position)).toEqual(migas.map((_, i) => i + 1));
    expect(migas.at(-1)!.item).toBe(url);
    // Una sola organización, la de siempre.
    const orgs = de('Organization');
    expect(new Set(orgs.map((o) => o['@id']))).toEqual(new Set([`${ORIGEN}/#organizacion`]));

    // Como mucho una lista de preguntas, y cada respuesta entera se lee en la página.
    expect(de('FAQPage').length).toBeLessThanOrEqual(1);
    const cuerpo = desescapar(html.replace(/<script[\s\S]*?<\/script>/g, ''));
    if ('faq' in p) expect(de('FAQPage')[0]?.mainEntity).toEqual(faqPageLd(p.faq).mainEntity);
    for (const f of (de('FAQPage')[0]?.mainEntity ?? []) as { name: string; acceptedAnswer: { text: string } }[]) {
      expect(cuerpo, f.name).toContain(f.name);
      expect(cuerpo, f.name).toContain(f.acceptedAnswer.text);
    }

    const og = /<meta property="og:image" content="([^"]+)"/.exec(html)?.[1];
    expect(og, 'sin og:image').toBeTruthy();
    const imagen = await request.get(new URL(desescapar(og!)).pathname + new URL(desescapar(og!)).search, { timeout: 120_000 });
    expect(imagen.status(), og).toBe(200);
    expect(imagen.headers()['content-type']).toMatch(/^image\//);
  });
}
