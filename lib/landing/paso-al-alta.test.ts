import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  arrancarPasoAlAlta, esClicEnLaMismaPestana, llevarOrigenAlAlta, recibirOrigen, soloUtm, urlConOrigen,
} from './paso-al-alta.ts';
import { CLAVE_ORIGEN_ALTA } from './medicion.ts';
import { CLAVE_ORIGEN_IA } from './origen-ia.ts';

const WWW = 'https://www.tentare.app';
const NADA = { llegada: null, origenIa: null, utm: '' };

function almacen(inicial: Record<string, string> = {}) {
  const datos = new Map(Object.entries(inicial));
  return {
    datos,
    getItem: (k: string) => datos.get(k) ?? null,
    setItem: (k: string, v: string) => { datos.set(k, v); },
  };
}

function ventana(href: string, sesion = almacen()) {
  const url = new URL(href);
  const navegaciones: string[] = [];
  (globalThis as { window?: unknown }).window = {
    location: { origin: url.origin, pathname: url.pathname, search: url.search, assign: (u: string) => navegaciones.push(u) },
    sessionStorage: sesion,
  };
  return { navegaciones, sesion };
}

afterEach(() => { delete (globalThis as { window?: unknown }).window; });

function enlace(atributos: Record<string, string>) {
  const mapa = new Map(Object.entries(atributos));
  return {
    getAttribute: (n: string) => mapa.get(n) ?? null,
    hasAttribute: (n: string) => mapa.has(n),
    setAttribute: (n: string, v: string) => { mapa.set(n, v); },
  } as unknown as Element;
}

function clic(extra: Partial<MouseEvent> = {}) {
  const e = {
    button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false, ...extra,
    preventDefault() { (e as { defaultPrevented: boolean }).defaultPrevented = true; },
  };
  return e as unknown as MouseEvent;
}

test('de los parámetros de la visita solo pasan los utm_*, y nunca un correo', () => {
  assert.equal(soloUtm('?utm_source=meta&fbclid=abc&utm_campaign=alta&email=a@example.com'), 'utm_source=meta&utm_campaign=alta');
  assert.equal(soloUtm('?utm_source=ana%40example.com&utm_medium=correo'), 'utm_medium=correo');
  assert.equal(soloUtm(`?utm_term=${'x'.repeat(101)}`), '');
  assert.equal(soloUtm(''), '');
});

test('el enlace al alta se lleva el botón, el asistente de IA y los utm_*', () => {
  assert.equal(
    urlConOrigen('/crear-estudio', WWW, { llegada: 'hero', origenIa: 'chatgpt', utm: 'utm_source=chatgpt.com' }),
    '/crear-estudio?desde=hero&ia=chatgpt&utm_source=chatgpt.com',
  );
  assert.equal(
    urlConOrigen('/crear-estudio', WWW, { ...NADA, llegada: '/funcionalidades/plazas-fijas' }),
    '/crear-estudio?desde=%2Ffuncionalidades%2Fplazas-fijas',
  );
});

test('lo que no vale no viaja, y lo que el enlace ya llevaba se respeta', () => {
  assert.equal(urlConOrigen('/crear-estudio', WWW, { llegada: 'cta final', origenIa: 'otro', utm: 'q=1' }), '/crear-estudio');
  assert.equal(
    urlConOrigen(`${WWW}/crear-estudio?alta=nueva&utm_source=enlace#x`, WWW, { ...NADA, llegada: 'pie', utm: 'utm_source=visita' }),
    '/crear-estudio?alta=nueva&utm_source=enlace&desde=pie#x',
  );
  // Un segundo clic sobre el mismo enlace ya reescrito no duplica nada.
  assert.equal(urlConOrigen('/crear-estudio?desde=hero', WWW, { ...NADA, llegada: 'nav' }), '/crear-estudio?desde=nav');
});

test('al llegar, las dos etiquetas quedan donde el alta las lee', () => {
  const s = almacen();
  recibirOrigen('?desde=%20Hero%20&ia=perplexity', s);
  assert.equal(s.getItem(CLAVE_ORIGEN_ALTA), 'hero');
  assert.equal(s.getItem(CLAVE_ORIGEN_IA), 'perplexity');
});

test('una dirección sin origen, o con basura, no borra ni escribe nada', () => {
  const s = almacen({ [CLAVE_ORIGEN_ALTA]: 'precio' });
  recibirOrigen('', s);
  recibirOrigen('?desde=%3Cscript%3E&ia=bard', s);
  assert.deepEqual([...s.datos], [[CLAVE_ORIGEN_ALTA, 'precio']]);
});

test('solo el clic normal en esta pestaña lo navegamos nosotros', () => {
  assert.equal(esClicEnLaMismaPestana(clic(), enlace({})), true);
  assert.equal(esClicEnLaMismaPestana(clic(), enlace({ target: '_self' })), true);
  assert.equal(esClicEnLaMismaPestana(clic(), enlace({ target: '_blank' })), false);
  for (const tecla of ['metaKey', 'ctrlKey', 'shiftKey', 'altKey'] as const) {
    assert.equal(esClicEnLaMismaPestana(clic({ [tecla]: true }), enlace({})), false, tecla);
  }
  assert.equal(esClicEnLaMismaPestana(clic({ button: 1 }), enlace({})), false);
  assert.equal(esClicEnLaMismaPestana(clic({ defaultPrevented: true }), enlace({})), false);
});

test('un clic normal: reescribe el href, para al <Link> y navega con el origen', () => {
  const { navegaciones, sesion } = ventana(`${WWW}/precios?utm_source=meta`, almacen({ [CLAVE_ORIGEN_IA]: 'claude' }));
  const a = enlace({ href: '/crear-estudio' });
  const e = clic();
  llevarOrigenAlAlta(e, a, '/precios');
  const destino = '/crear-estudio?desde=%2Fprecios&ia=claude&utm_source=meta';
  assert.equal(a.getAttribute('href'), destino);
  assert.equal(e.defaultPrevented, true);
  assert.deepEqual(navegaciones, [destino]);
  assert.equal(sesion.getItem(CLAVE_ORIGEN_ALTA), null, 'en la web no se guarda nada nuevo');
});

test('en pestaña nueva solo se reescribe el href: la abre el navegador', () => {
  const { navegaciones } = ventana(`${WWW}/`);
  const a = enlace({ href: '/crear-estudio' });
  const e = clic({ metaKey: true });
  llevarOrigenAlAlta(e, a, 'hero');
  assert.equal(a.getAttribute('href'), '/crear-estudio?desde=hero');
  assert.equal(e.defaultPrevented, false);
  assert.deepEqual(navegaciones, []);
});

test('los utm_* de la primera página siguen ahí aunque se navegue a otra sin ellos', () => {
  ventana(`${WWW}/?utm_source=meta&utm_campaign=otono`);
  arrancarPasoAlAlta();
  const { navegaciones } = ventana(`${WWW}/precios`);
  llevarOrigenAlAlta(clic(), enlace({ href: '/crear-estudio' }), '/precios');
  assert.deepEqual(navegaciones, ['/crear-estudio?desde=%2Fprecios&utm_source=meta&utm_campaign=otono']);
});

test('arrancar solo recibe el origen en /crear-estudio', () => {
  const fuera = ventana(`${WWW}/precios?desde=hero`);
  arrancarPasoAlAlta();
  assert.equal(fuera.sesion.datos.size, 0);
  const alta = ventana('https://admin.tentare.app/crear-estudio?desde=hero&ia=gemini');
  arrancarPasoAlAlta();
  assert.equal(alta.sesion.getItem(CLAVE_ORIGEN_ALTA), 'hero');
  assert.equal(alta.sesion.getItem(CLAVE_ORIGEN_IA), 'gemini');
});

test('sin sessionStorage no revienta el arranque', () => {
  (globalThis as { window?: unknown }).window = {
    location: { pathname: '/crear-estudio', search: '?desde=hero' },
    get sessionStorage(): Storage { throw new Error('bloqueado'); },
  };
  assert.doesNotThrow(() => arrancarPasoAlAlta());
});
