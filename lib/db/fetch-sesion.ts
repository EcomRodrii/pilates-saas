// «Cerrar sesión» en este dispositivo no espera al servidor.
//
// auth-js manda `/logout` y solo cuando contesta quita la sesión del navegador. Con la red congelada, quien
// ha salido seguía a la vista (y dentro, en otra pestaña) más de 20 s; y al soltarse aquella petición se
// borraba la sesión que hubiera en ese momento, que ya podía ser la de la persona siguiente.
//
// Aquí la petición sale igual, pero se da por contestada al momento: la sesión se va en el acto y el servidor
// revoca la suya cuando le llegue. `keepalive`, porque casi todas las salidas cambian de página enseguida.
// Si no llega nunca, pasa lo mismo que antes: auth-js ya quitaba la sesión del navegador también con error.
//
// Solo `scope=local`. Cerrar las de los demás dispositivos sí tiene que saber si ha funcionado.
//
// Sin imports ni `@/`: así lo prueba `node --test`.

const CIERRE_AQUI = /\/auth\/v1\/logout\?scope=local$/;

const direccion = (input: RequestInfo | URL) =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

/** `base` se resuelve en cada petición: `fetch` puede estar sustituido después de crear el cliente (Sentry, pruebas). */
export function crearFetchSesion(base: typeof fetch = (input, init) => fetch(input, init)): typeof fetch {
  return async (input, init) => {
    if (!CIERRE_AQUI.test(direccion(input))) return base(input, init);
    void base(input, { ...init, keepalive: true }).catch(() => { /* sin red: ya no hay sesión aquí que quitar */ });
    return new Response(null, { status: 204 });
  };
}
