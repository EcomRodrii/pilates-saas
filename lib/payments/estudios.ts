// Tentare Payments está en prueba: solo lo ven, y solo les responde el servidor, estos estudios.
// Abrirlo a más estudios es añadir su id aquí; abrirlo a todos, quitar este fichero.
const ESTUDIOS_CON_PAYMENTS = new Set([
  "studio-1", // Pilates Boutique
]);

export function paymentsActivo(studioId: string | null | undefined): boolean {
  return !!studioId && ESTUDIOS_CON_PAYMENTS.has(studioId);
}
