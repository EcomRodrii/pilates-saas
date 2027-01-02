// Un traductor (o una extensión) cambia nuestros textos por `<font>` y React se queda con el nodo viejo, ya suelto.
// Al quitarlo o insertar delante de él, el DOM lanza `NotFoundError` y se cae la pantalla entera
// (Sentry JAVASCRIPT-NEXTJS-6B y 3P). Solo se actúa en los dos casos que lanzarían; el resto pasa tal cual.
// Precio: con la página traducida puede quedar a la vista algún texto antiguo.
const marca = '__aguantaTraductor';

if (typeof window !== 'undefined' && !(marca in window)) {
  Object.assign(window, { [marca]: true });
  const quitar = Node.prototype.removeChild;
  const insertar = Node.prototype.insertBefore;
  Node.prototype.removeChild = function <T extends Node>(this: Node, hijo: T): T {
    return hijo.parentNode === this ? (quitar.call(this, hijo) as T) : hijo;
  };
  Node.prototype.insertBefore = function <T extends Node>(this: Node, nuevo: T, antesDe: Node | null): T {
    return insertar.call(this, nuevo, antesDe && antesDe.parentNode !== this ? null : antesDe) as T;
  };
}
