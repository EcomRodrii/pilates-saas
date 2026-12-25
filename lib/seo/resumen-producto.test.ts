import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { RESUMEN_PRODUCTO } from './resumen-producto.ts';
import { faqPageLd } from './faq-jsonld.ts';
import { PLAN_INFO } from '../billing/entitlements.ts';
import { CONDICIONES_FOUNDING_PUBLICAS, GRATIS_MARGEN_DIAS, GRATIS_RESERVAS_MES, PRECIO_FOUNDING_PAGO, SI_PASAS } from '../landing/founding-gratis.ts';
import { BASE_URL, paginaDe, urlDe, RUTAS_REDIRECCION, esNoIndexable } from './paginas.ts';
import { ARTICULOS_META } from '../recursos/articulos/meta.ts';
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
// Sigue el formato propuesto en llmstxt.org (no es un estándar obligatorio y Google no lo usa para buscar ni para sus funciones de
// IA): H1, resumen en cita, texto libre sin encabezados y secciones H2 que son listas de enlaces anotados, con «Optional» al final.
const LLMS = readFileSync('public/llms.txt', 'utf8');
const ENLACES = [...LLMS.matchAll(/^- \[([^\]]+)\]\(([^)\s]+)\)(?:: (.+))?$/gm)].map((m) => ({ texto: m[1], url: m[2], nota: m[3] ?? '' }));

function existeRutaPublica(ruta: string): boolean {
  if (ruta.startsWith('/ayuda/') && ruta.split('/').length === 4) {
    const [, , categoria, slug] = ruta.split('/');
    return articuloDe(categoria, slug)?.estado === 'publicado';
  }
  if (ruta.startsWith('/recursos/') && ARTICULOS_META.some((a) => ruta === '/recursos/' + a.slug)) {
    return existsSync('app/recursos/[slug]/page.tsx') && paginaDe(ruta)?.path === ruta;
  }
  if (ruta === '/sitemap.xml') return existsSync('app/sitemap.ts');
  return ['', '/(legal)'].some((g) => existsSync(`app${g}${ruta}/page.tsx`) || existsSync(`app${g}${ruta}/route.ts`));
}

// La entidad es la plataforma de gestión integral para centros y estudios boutique de Pilates (Reformer, Mat o suelo), yoga y barre
// (decisión del fundador, 25-dic-2026; antes «software de gestión… y wellness»). El nicho Reformer es una página especializada, no la
// definición de toda la empresa. Todas las descripciones GENERALES dicen lo mismo, y las ESPECIALIZADAS tienen su título y su descripción fijados aquí.
const leer = (ruta: string) => readFileSync(ruta, 'utf8');
const DISCIPLINAS = [/Pilates/, /Reformer/, /Mat o suelo/, /yoga/, /barre/];

test('las descripciones generales de la entidad nombran Reformer, Mat o suelo, yoga y barre, sin prometer módulos por disciplina', () => {
  const generales: Record<string, string> = {
    'resumen «¿Qué es Tentare?»': RESUMEN_PRODUCTO.find((q) => q.id === 'que-es')!.a,
    'llms.txt (cita)': LLMS.split('\n').find((l) => l.startsWith('> '))!,
    'schema SoftwareApplication': leer('lib/seo/software-application.ts').match(/description:\s*'([^']+)'/)![1],
    'schema Organization': leer('components/OrganizationStructuredData.tsx').match(/description: '(Tentare es una plataforma[^']+)'/)![1],
    'schema Organization (desambiguación)': leer('components/OrganizationStructuredData.tsx').match(/disambiguatingDescription: '([^']+)'/)![1],
    'descripción de /sobre-tentare': paginaDe('/sobre-tentare')!.descripcion,
    'texto visible de /sobre-tentare': leer('app/sobre-tentare/page.tsx').match(/st-entrada">\s*([^<]+)</)![1],
    'descripción de /soluciones': paginaDe('/soluciones')!.descripcion,
    'texto visible de /soluciones': leer('app/soluciones/page.tsx').match(/texto="(Es el mismo producto[^"]+)"/)![1],
    'texto visible de /funcionalidades': leer('app/funcionalidades/page.tsx').match(/(guías de funcionalidades en cinco áreas[^<]+)</)![1],
  };
  for (const [donde, texto] of Object.entries(generales)) {
    for (const d of DISCIPLINAS) assert.match(texto, d, `${donde} debe nombrar ${d}`);
    assert.ok(!/(módulo|módulos) (específico|propio)s? (de|para) /i.test(texto), `${donde} no promete módulos por disciplina`);
  }
  // Los buscadores con IA resumían Tentare como «startup de sustituciones de instructores»: ninguna descripción general las lleva, ni
  // tampoco lo que heredan las páginas sin metadatos propios. Son una función más, con su página y su fila en las comparativas.
  const heredados = { 'app/layout.tsx': leer('app/layout.tsx').match(/export const metadata[\s\S]*?\n};/)![0].replace(/^\s*\/\/.*$/gm, ''), 'app/manifest.ts': leer('app/manifest.ts').match(/description: '([^']+)'/)![1] };
  for (const [donde, texto] of Object.entries({ ...generales, ...heredados })) assert.ok(!/sustituci/i.test(texto), `${donde} no define Tentare por las sustituciones`);
  // Las imágenes sociales de esas páginas dejaron de decir solo «Pilates y yoga».
  for (const og of ['app/sobre-tentare/opengraph-image.tsx', 'app/soluciones/opengraph-image.tsx']) assert.match(leer(og), /barre/, `${og} nombra barre`);
  // La definición completa (resumen, llms.txt, schemas y /sobre-tentare) es literalmente la misma frase.
  const ENTIDAD = 'plataforma española de gestión integral para centros y estudios boutique de Pilates (Reformer, Mat o suelo), yoga y barre';
  for (const donde of ['resumen «¿Qué es Tentare?»', 'llms.txt (cita)', 'schema SoftwareApplication', 'schema Organization', 'texto visible de /sobre-tentare']) {
    assert.ok(generales[donde].includes(ENTIDAD), `${donde} usa la definición de entidad`);
  }
  // Otras disciplinas solo «cuando el motor lo permite»: así lo dicen el resumen y llms.txt.
  assert.match(generales['resumen «¿Qué es Tentare?»'], /otras disciplinas pueden configurarse igual cuando encajan en el motor de reservas/);
  assert.match(LLMS, /otras disciplinas pueden configurarse igual cuando encajan en el motor de reservas/);
});

test('las páginas especializadas tienen fijados su título y su descripción', () => {
  const ESPECIALIZADAS: Record<string, { titulo: string; descripcion?: string }> = {
    '/': {
      titulo: 'Software de gestión para Pilates, Yoga y Barre | Tentare',
      descripcion: 'Software para estudios de Pilates Reformer, yoga y barre en España: reservas por sala, plazas fijas, bonos, cuotas, cobros y app con tu marca. Empieza gratis.',
    },
    '/soluciones/estudio-de-pilates-reformer': {
      titulo: 'Software para estudios de Pilates Reformer | Tentare',
      descripcion: 'Reservas por reformer, aforo por sala, plazas fijas y lista de espera automática para estudios de Pilates reformer. Empieza gratis, sin tarjeta.',
    },
    '/soluciones/estudio-de-yoga': {
      titulo: 'Programa para Centros y Estudios de Yoga | Tentare',
    },
    // Las tres páginas comerciales por disciplina (títulos del encargo del fundador, 25-dic-2026).
    '/soluciones/programa-de-gestion-para-estudio-de-pilates': { titulo: 'Programa para Centros de Pilates y Reformer | Tentare' },
    '/soluciones/estudio-de-barre': { titulo: 'Programa para Centros y Estudios de Barre | Tentare' },
    '/soluciones': { titulo: 'Soluciones: Pilates, yoga y barre | Tentare' },
    '/funcionalidades': { titulo: 'Funciones: software para Pilates, yoga y barre | Tentare' },
  };
  for (const [ruta, esperado] of Object.entries(ESPECIALIZADAS)) {
    const pagina = paginaDe(ruta)!;
    assert.equal(pagina.titulo, esperado.titulo, `título de ${ruta}`);
    if (esperado.descripcion) assert.equal(pagina.descripcion, esperado.descripcion, `descripción de ${ruta}`);
  }
  // La página de Reformer sigue siendo la que habla de reformer; no se rebautiza a toda la entidad.
  assert.match(paginaDe('/soluciones/estudio-de-pilates-reformer')!.descripcion, /reformer/i);
  assert.ok(!/Mat o suelo/.test(paginaDe('/soluciones/estudio-de-pilates-reformer')!.descripcion));
});

test('llms.txt sigue el formato de llmstxt.org: H1, resumen en cita y secciones H2 con listas de enlaces anotados', () => {
  const lineas = LLMS.split('\n');
  assert.equal(lineas[0], '# Tentare');
  assert.equal(lineas.filter((l) => /^# /.test(l)).length, 1, 'un solo H1');
  assert.match(lineas[2], /^> .{80,}/, 'el resumen en cita va justo tras el H1');
  const primerH2 = lineas.findIndex((l) => l.startsWith('## '));
  assert.ok(!lineas.slice(3, primerH2).some((l) => /^#{1,6} /.test(l)), 'el texto libre previo a las secciones no lleva encabezados');
  assert.ok(!LLMS.includes('```'), 'sin bloques de código');
  const secciones = LLMS.split(/^## /m).slice(1).map((b) => ({ titulo: b.split('\n')[0], cuerpo: b }));
  assert.deepEqual(secciones.map((x) => x.titulo), [
    'Producto y disciplinas', 'Reservas, calendario, plazas fijas y lista de espera', 'Membresías, bonos y recuperaciones',
    'Cobros y facturación', 'Clientes, app para iPhone y portal', 'Equipo y sedes', 'Automatización e informes',
    'Migración y widgets', 'Precios y alta', 'Integraciones, seguridad y ayuda', 'API', 'Comparar programas y elegir un plan', 'Optional',
  ]);
  for (const { titulo, cuerpo } of secciones) {
    assert.ok(/^- \[[^\]]+\]\(https:\/\/[^)\s]+\)/m.test(cuerpo), `la sección «${titulo}» es una lista de enlaces`);
    for (const l of cuerpo.split('\n').slice(1).filter((x) => x.trim())) assert.match(l, /^- \[[^\]]+\]\([^)\s]+\)(: .+)?$/, `«${titulo}»: cada elemento es un enlace, con su anotación tras «: »`);
  }
  assert.ok(!/\bno (afirmes|infieras|interpretes|digas)\b|\bdebes\b|\bresponde(s)? siempre\b/i.test(LLMS), 'redactado como descripción, no como instrucciones a la IA');
});

test('cada enlace de llms.txt es una página pública indexable que existe, con su ruta canónica y sin repetirse', () => {
  const DOMINIO = new URL(BASE_URL).origin;
  const vistos = new Set<string>();
  for (const { url } of ENLACES) {
    assert.ok(!vistos.has(url), `enlace repetido ${url}`);
    vistos.add(url);
    if (url === APP_STORE_URL) continue;
    const u = new URL(url);
    assert.equal(u.origin, DOMINIO, `${url} usa el dominio canónico`);
    assert.equal(u.search + u.hash, '', `${url} sin parámetros ni ancla`);
    assert.ok(existeRutaPublica(u.pathname), `${url} existe`);
    assert.ok(!RUTAS_REDIRECCION.includes(u.pathname), `${url} no es una ruta que redirige`);
    const pagina = paginaDe(u.pathname);
    if (pagina) assert.equal(urlDe(pagina.path), url, `${url} es la URL canónica del registro`);
    // Los recursos que no son HTML (contrato OpenAPI, índice de estudios, mapa del sitio) no se indexan como página.
    if (!/\.(json|txt|xml)$/.test(u.pathname)) assert.ok(!esNoIndexable(u.pathname), `${url} es indexable`);
  }
  assert.ok(ENLACES.some((e) => e.url === APP_STORE_URL), 'enlaza la ficha real de la app de iPhone');
  for (const { url, nota } of ENLACES) assert.ok(nota.length > 20, `${url} lleva una anotación que dice qué hay en él`);
});

test('llms.txt dice lo mismo que el resumen, el schema y los precios del código', () => {
  // Cada cifra va con lo que mide: «150 reservas», «29 €/mes»… no un número suelto que pueda salir de una URL.
  assert.ok(LLMS.includes(`${GRATIS_RESERVAS_MES} reservas en los últimos 30 días (ventana móvil, no mes natural)`));
  assert.ok(LLMS.includes(`${SI_PASAS} con IVA incluido`), 'el precio de pago va atado a «si pasas de ahí»');
  assert.ok(LLMS.includes(`${GRATIS_MARGEN_DIAS} días de margen`));
  assert.ok(LLMS.includes(`Estudio cuesta ${PLAN_INFO.ESTUDIO.precioMes} €/mes y Cadena ${PLAN_INFO.CADENA.precioMes} €/mes, con IVA incluido y sin permanencia`));
  for (const complemento of ['Autopilot de Rendimiento', 'sustituciones automáticas', 'redacción con IA']) assert.ok(LLMS.includes(complemento), complemento);
  assert.ok(!/gratis hasta \d+ reservas al mes|prueba de 7 días/i.test(LLMS), 'ni límite mensual ni prueba de 7 días: ya no existen');
  // La app de iPhone y la ausencia de Android coinciden con el resumen público.
  assert.ok(!/no es una app nativa|no app nativa/i.test(LLMS), 'no niega la app publicada');
  assert.ok(/ni una app para Android/.test(LLMS) && !/Google Play/i.test(LLMS));
  assert.ok(/no hay una app propia de cada estudio en las tiendas/i.test(LLMS) && /también en Android/.test(LLMS), 'portal instalable también en Android, sin app propia por estudio');
  const app = RESUMEN_PRODUCTO.find((q) => q.id === 'app-y-sedes')!;
  assert.ok(app.a.includes('App Store') && app.a.includes('No hay app para Android'));
  // Matices que la página enlazada sí explica y una frase corta confundiría: marcado automático ≠ presencia comprobada, la renovación
  // de series es opcional por serie y las sustituciones piden visto bueno en el modo de serie.
  assert.ok(/marcado automático[^.]*sin comprobación de presencia/.test(LLMS));
  assert.ok(/renovación automática es opcional y se puede activar o apagar serie por serie/.test(LLMS));
  assert.ok(/modo asistido, el de serie, no escribe a nadie hasta recibir el visto bueno/.test(LLMS));
  // Diferenciadores de /precios: sin comisión propia sobre los cobros (la de Stripe sí) y migración sin coste aparte.
  assert.ok(/Según las condiciones publicadas en esa página, Tentare no añade comisión propia a los cobros con tarjeta \(Stripe aplica la suya\)/.test(LLMS), 'la comisión es una condición comercial publicada, no una configuración de Stripe comprobada');
  assert.ok(/ya pagaban Founding Studio antes de los complementos los conservan sin coste adicional/.test(LLMS));
  assert.ok(/importación de datos desde otra plataforma no se cobra aparte/.test(LLMS));
  assert.ok(/incluidos en Estudio y Cadena y, en Founding Studio de pago, aparte/.test(LLMS));
  // Plazas fijas: configurable, y la salvedad solo vale para lo reservado desde que se activa.
  assert.ok(/De serie, la clase fija queda fuera del máximo; la opción «Se para en su máximo»/.test(LLMS));
  assert.ok(/para lo reservado desde que se activa/.test(LLMS));
  // El estado de cada integración y de Veri*Factu es el del resumen: ni más ni menos disponible.
  const integraciones = RESUMEN_PRODUCTO.find((q) => q.id === 'integraciones')!.a;
  for (const estado of ['ClassPass se registra manualmente', 'Urban Sports Club está en beta con estudios participantes', 'Wellhub todavía no tiene la conexión general abierta']) {
    assert.ok(integraciones.includes(estado), `el resumen dice «${estado}»`);
    assert.ok(LLMS.includes(estado), `llms.txt dice «${estado}»`);
  }
  assert.ok(RESUMEN_PRODUCTO.find((q) => q.id === 'facturacion-y-api')!.a.includes('Veri*Factu no está activo'));
  assert.ok(/Veri\*Factu a la AEAT todavía no está activo/.test(LLMS));
  // Lo que no está verificado de extremo a extremo no se presenta como disponible. Si SEPA, la app Manager o una integración en
  // piloto se verifican, se quita de esta lista y se describe con la página que lo mantiene.
  assert.ok(!/\bSEPA\b|Tentare Manager|\bpiloto\b/i.test(LLMS), 'sin remesas SEPA, app Manager ni integraciones en piloto');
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
