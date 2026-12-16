/** Una foto como fondo: así un enlace roto deja el hueco gris, no el icono de imagen rota. */
export const fondo = (url: string) => ({ backgroundImage: `url("${url.replace(/"/g, '%22')}")` });
