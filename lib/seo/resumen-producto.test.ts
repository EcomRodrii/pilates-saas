import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { RESUMEN_PRODUCTO } from './resumen-producto.ts';
import { faqPageLd } from './faq-jsonld.ts';
import { PLAN_INFO } from '../billing/entitlements.ts';
import { CONDICIONES_FOUNDING_PUBLICAS, GRATIS_MARGEN_DIAS, GRATIS_RESERVAS_MES, PRECIO_FOUNDING_PAGO } from '../landing/founding-gratis.ts';
import { articuloDe } from '../ayuda/registro.ts';
import { APP_STORE_URL } from '../landing/app-store.ts';
import { EVENTOS_NAVEGADOR } from '../analytics-navegador.ts';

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

// public/llms.txt es un fichero a mano: nada lo une al código. El 12-dic decía que no hay app en la App Store mientras el schema,
// el glosario y el resumen decían que sí, y no recogía que la cuota puede hacer que la clase fija respete el máximo mensual.
test('llms.txt dice lo mismo que el resumen, el schema y los precios del código', () => {
  const llms = readFileSync('public/llms.txt', 'utf8');
  assert.ok(llms.includes(APP_STORE_URL), 'llms.txt enlaza la ficha real de la app de iPhone');
  assert.ok(!/no es una app nativa|no app nativa/i.test(llms), 'llms.txt no niega la app publicada');
  assert.ok(!/google play/i.test(llms) || /sin app para Android|No hay app para Android/i.test(llms));
  for (const cifra of [GRATIS_RESERVAS_MES, GRATIS_MARGEN_DIAS, PRECIO_FOUNDING_PAGO, PLAN_INFO.ESTUDIO.precioMes, PLAN_INFO.CADENA.precioMes]) {
    assert.ok(llms.includes(String(cifra)), `llms.txt lleva la cifra ${cifra}`);
  }
  assert.ok(/se para en su máximo/i.test(llms), 'llms.txt recoge el ajuste de la clase fija y el máximo mensual');
  const app = RESUMEN_PRODUCTO.find((q) => q.id === 'app-y-sedes')!;
  assert.ok(app.a.includes('App Store'));
});

test('el embudo del alta lleva el origen en cada paso: PostHog no une las recargas por persona', () => {
  for (const evento of ['alta_estudio_cuenta_creada', 'alta_estudio_email_confirmado', 'alta_estudio_creada'] as const) {
    assert.ok((EVENTOS_NAVEGADOR[evento] as readonly string[]).includes('desde'), evento);
  }
});

// Las dos páginas públicas que repetían «la clase fija queda fuera del máximo mensual» sin matiz: con «Se para en su máximo»
// (planes_tarifa.plaza_fija_respeta_limite_mensual) es falso. Cada frase debe llevar el «de serie» y nombrar la opción.
test('las páginas públicas no dan por sentado que la clase fija queda siempre fuera del máximo mensual', () => {
  for (const ruta of [
    'app/soluciones/estudio-de-pilates-reformer/page.tsx', 'lib/recursos/prueba-software.ts',
    'app/funcionalidades/bonos-y-membresias/page.tsx', 'components/ayuda/articulos/bonos-crear-un-plan.tsx',
  ]) {
    const texto = readFileSync(ruta, 'utf8');
    assert.ok(texto.includes('Se para en su máximo'), `${ruta} nombra la opción «Se para en su máximo»`);
    assert.ok(!/La clase fija no consume el máximo mensual\./.test(texto), `${ruta} no afirma sin matiz que no consume el máximo`);
    assert.ok(!/(?<!de serie, )queda fuera del máximo mensual/i.test(texto), `${ruta} dice «de serie» antes de «queda fuera del máximo mensual»`);
    const plano = texto.replace(/\s+/g, ' ');
    assert.ok(!/(Las plazas fijas quedan fuera\.|[Uu]na clase fija no consume ese tope\.|Las plazas fijas no lo consumen\.)/.test(plano), `${ruta} no deja la afirmación sin la salvedad`);
  }
});
