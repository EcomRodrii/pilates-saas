import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nodoFueraDeLaSombra } from './fuera-de-la-sombra.ts';

// DOM mínimo: solo padres, hijos y `getRootNode` a través de sombras.
class Nodo {
  hijos: Nodo[] = []; padre: Nodo | null = null; name = ''; slot = ''; style = { cssText: '' };
  declare host?: Nodo; // `declare`: solo las sombras tienen la propiedad
  appendChild(h: Nodo) { h.padre = this; this.hijos.push(h); return h; }
  getRootNode(): Nodo { return this.padre ? this.padre.getRootNode() : this; }
  remove() { if (this.padre) this.padre.hijos = this.padre.hijos.filter(h => h !== this); this.padre = null; }
}
(globalThis as { document?: unknown }).document = { createElement: () => new Nodo() };

/** Cuelga de `padre` un elemento con su sombra, y devuelve un div dentro de ella. */
function conSombra(padre: Nodo) {
  const host = padre.appendChild(new Nodo());
  const sombra = new Nodo();
  sombra.host = host;
  return { host, dentro: sombra.appendChild(new Nodo()) };
}
const montar = (d: Nodo) => nodoFueraDeLaSombra(d as unknown as HTMLElement);

test('fuera de una sombra no toca nada', () => {
  const destino = new Nodo().appendChild(new Nodo());
  const r = montar(destino);
  assert.equal(r.nodo, destino as unknown as HTMLElement);
  assert.equal(destino.hijos.length, 0);
});

test('dentro de una sombra el nodo sale al DOM normal, unido por un slot, y se quita', () => {
  const documento = new Nodo();
  const { host, dentro } = conSombra(documento);
  const r = montar(dentro);
  const nodo = r.nodo as unknown as Nodo;
  assert.equal(nodo.getRootNode(), documento);
  assert.equal(nodo.padre, host);
  assert.equal(nodo.slot, dentro.hijos[0].name);
  r.quitar();
  assert.equal(host.hijos.length, 0);
  assert.equal(dentro.hijos.length, 0);
});

test('con dos sombras anidadas cruza las dos', () => {
  const documento = new Nodo();
  const fuera = conSombra(documento);
  const { dentro } = conSombra(fuera.dentro);
  assert.equal((montar(dentro).nodo as unknown as Nodo).getRootNode(), documento);
});

test('el formulario de tarjeta del pago embebido se monta a través de este nodo', () => {
  const fuente = readFileSync(new URL('../../components/checkout-widget/checkout-embebido.tsx', import.meta.url), 'utf8');
  assert.match(fuente, /nodoTarjeta && createPortal\(\s*<PaymentElement/);
});

test('el widget desmonta el checkout cuando desaparece su contenedor, no desde un efecto con el ref ya vacío', () => {
  const fuente = readFileSync(new URL('../../app/widget-bundle/main.tsx', import.meta.url), 'utf8');
  assert.match(fuente, /<div ref=\{huecoCheckout\} \/>/);
  assert.match(fuente, /queueMicrotask\(\(\) => checkoutModRef\.current\?\.unmountListaPlanes\(el\)\)/);
});
