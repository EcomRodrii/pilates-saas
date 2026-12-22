// Cuándo lo que hay en pantalla deja de ser de quien está delante. Puro y sin `@/` (cambio-de-persona.test.ts).

/** Cuenta los cambios de cuenta (entrar, salir, otra persona). Renovar el token no cuenta. */
export function crearContadorDePersona(leer: () => string | null) {
  let ultima = leer();
  let epoca = 0;
  return {
    revisar(): boolean {
      const ahora = leer();
      if (ahora === ultima) return false;
      ultima = ahora;
      epoca++;
      return true;
    },
    epoca: () => epoca,
  };
}

/** El servidor dice que no: hay que vaciar lo pintado y lo recordado. No es un fallo de red. */
export const sinPermiso = (status: unknown) => status === 401 || status === 403;
