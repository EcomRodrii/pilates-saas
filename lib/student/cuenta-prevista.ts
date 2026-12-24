// La cuenta que esta pestaña está enseñando (lib/auth/cuenta-prevista.ts). Solo
// la fija quien la conoce y la suelta al irse: hoy, `useSociaSession` (/reservar).
let prevista: string | null = null;
const avisar = new Set<() => void>();

export function fijarCuentaPrevista(userId: string | null) { prevista = userId; }
export function cuentaPrevista() { return prevista; }

/** Otra pestaña ha cambiado la sesión y aquí no llegó el aviso. */
export function alCambiarDeCuenta(fn: () => void) { avisar.add(fn); return () => { avisar.delete(fn); }; }
export function avisarSiEsOtraCuenta(userId: string | undefined) {
  if (prevista && userId && userId !== prevista) avisar.forEach((fn) => fn());
}
