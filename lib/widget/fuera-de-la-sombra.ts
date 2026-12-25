/**
 * El formulario de tarjeta de Stripe no termina de cargar si se monta dentro de
 * un shadow root: no dispara ni `ready` ni `loaderror`, y «Pagar» se queda
 * apagado. Es el caso del widget que el estudio pega en su web (I-057).
 *
 * Devuelve un nodo en el DOM normal que se sigue VIENDO dentro de `destino`,
 * proyectado con un `<slot>` por cada shadow root que haya que cruzar. Fuera de
 * una sombra (la página /reservar, la app) devuelve el propio `destino`.
 */
let n = 0;

export function nodoFueraDeLaSombra(destino: HTMLElement): { nodo: HTMLElement; quitar: () => void } {
  const puestos: HTMLElement[] = [];
  let nodo = destino;
  for (let raiz = nodo.getRootNode(); 'host' in raiz; raiz = nodo.getRootNode()) {
    const nombre = `tentare-pago-${++n}`;
    const hueco = document.createElement('slot');
    hueco.name = nombre;
    nodo.appendChild(hueco);
    const fuera = document.createElement('div');
    fuera.slot = nombre;
    // Vive en la web del estudio: que una regla suya (`div { … }`) no lo esconda.
    fuera.style.cssText = 'display:block!important;width:100%!important;color-scheme:normal';
    (raiz as ShadowRoot).host.appendChild(fuera);
    puestos.push(hueco, fuera);
    nodo = fuera;
  }
  return { nodo, quitar: () => puestos.forEach(p => p.remove()) };
}
