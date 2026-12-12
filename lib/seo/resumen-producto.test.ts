import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { RESUMEN_PRODUCTO } from './resumen-producto.ts';
import { faqPageLd } from './faq-jsonld.ts';
import { PLAN_INFO } from '../billing/entitlements.ts';
import { CONDICIONES_FOUNDING_PUBLICAS, GRATIS_MARGEN_DIAS, GRATIS_RESERVAS_MES, PRECIO_FOUNDING_PAGO } from '../landing/founding-gratis.ts';
import { articuloDe } from '../ayuda/registro.ts';

test('las respuestas y los datos estructurados comparten texto y condiciones reales del producto', () => {
  const faq = faqPageLd(RESUMEN_PRODUCTO);
  assert.deepEqual(faq.mainEntity.map((q) => [q.name, q.acceptedAnswer.text]), RESUMEN_PRODUCTO.map((q) => [q.q, q.a]));
  const precio = RESUMEN_PRODUCTO.find((q) => q.id === 'precios-y-condiciones')!;
  assert.ok(precio.a.includes(CONDICIONES_FOUNDING_PUBLICAS));
  for (const cifra of [GRATIS_RESERVAS_MES, GRATIS_MARGEN_DIAS, PRECIO_FOUNDING_PAGO, PLAN_INFO.ESTUDIO.precioMes, PLAN_INFO.CADENA.precioMes]) {
    assert.ok(precio.a.includes(String(cifra)));
  }
});

test('cada respuesta tiene un ancla única y fuentes públicas existentes, excluyendo Network', () => {
  assert.equal(new Set(RESUMEN_PRODUCTO.map((q) => q.id)).size, RESUMEN_PRODUCTO.length);
  for (const item of RESUMEN_PRODUCTO) {
    assert.ok(item.fuentes.length);
    for (const fuente of item.fuentes) {
      assert.ok(!fuente.href.startsWith('/network'));
      if (fuente.href.startsWith('/ayuda/')) {
        const [, , categoria, slug] = fuente.href.split('/');
        assert.equal(articuloDe(categoria, slug)?.estado, 'publicado');
      } else {
        assert.ok(existsSync(`app${fuente.href}/page.tsx`), fuente.href);
      }
    }
  }
});
