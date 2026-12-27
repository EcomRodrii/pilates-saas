// Quien pulsa «Google» o «Apple» en el alta vuelve por /login, que es la dirección autorizada. Esta marca le dice a /login que
// venía a crear su estudio: la lleva directa, sin el aviso de «esta cuenta todavía no tiene un estudio».

const CLAVE = 'tentare:sale-del-alta';
const CADUCA_MS = 15 * 60_000;

export function marcarSalidaAProveedor(ahora = Date.now()): void {
  try { sessionStorage.setItem(CLAVE, String(ahora)); } catch { /* sin almacenamiento: verá el aviso */ }
}

/** Se lee una vez. */
export function vieneDelAlta(ahora = Date.now()): boolean {
  try {
    const t = Number(sessionStorage.getItem(CLAVE) ?? 0);
    sessionStorage.removeItem(CLAVE);
    return t > 0 && ahora - t < CADUCA_MS;
  } catch { return false; }
}
