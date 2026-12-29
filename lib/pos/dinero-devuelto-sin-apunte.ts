/**
 * Stripe ya devolvió el dinero y la base no deja quitar lo comprado (usado, renovado o cambiado). No se devuelve otra
 * vez ni se fuerza la retirada: se dice que el dinero salió y queda anotado, con el id del reembolso, para revisarlo.
 *
 * Sin `import` de la app a propósito: se prueba con `node --test`.
 */
export type ReembolsoVisto = {
  id: string; amount: number; currency: string; status: string | null; metadata?: Record<string, string> | null;
};

/** Céntimos confirmados por Stripe que las líneas de ESTA venta no dan por devueltos, y sus ids. `null` si no hay. */
export function confirmadoSinApuntar(p: {
  reembolsos: readonly ReembolsoVisto[]; studioId: string; ventaId: string; enLineas: number;
}): { importe: number; ids: string[] } | null {
  const suyos = p.reembolsos.filter((r) => {
    const de = r.metadata ?? {};
    return r.currency === 'eur' && (!de.studioId || de.studioId === p.studioId) && (!de.ventaId || de.ventaId === p.ventaId);
  });
  const suma = (estados: (string | null)[]) => suyos.filter((r) => estados.includes(r.status)).reduce((s, r) => s + r.amount, 0);
  // Un reembolso que falló pudo quedar apuntado en las líneas: se descuenta, como al conciliar.
  const importe = suma(['succeeded']) - Math.max(0, p.enLineas - suma(['failed', 'canceled']));
  return importe > 0 ? { importe, ids: suyos.filter((r) => r.status === 'succeeded').map((r) => r.id) } : null;
}

export function mensajeDevueltoSinApunte(importeCentimos: number, ids: readonly string[]): string {
  const euros = (importeCentimos / 100).toFixed(2).replace('.', ',');
  return `El dinero YA está devuelto: Stripe confirma ${euros} € (${ids.join(', ')}). No lo devuelvas otra vez. `
    + 'Lo comprado no se puede quitar (se ha usado, renovado o cambiado), así que la devolución queda sin apuntar aquí y pendiente de revisión.';
}

/**
 * Deja el pendiente UNA vez por reembolso, aunque se reintente. Si no se puede anotar, se suelta la marca para que el
 * siguiente intento lo vuelva a probar. `anotar` devuelve si quedó escrito.
 */
export async function dejarPendienteUnaVez(p: {
  clave: string;
  reclamar: (clave: string) => Promise<boolean>;
  anotar: () => Promise<boolean>;
  completar: (clave: string) => Promise<void>;
  soltar: (clave: string) => Promise<void>;
}): Promise<void> {
  if (!await p.reclamar(p.clave)) return;
  await (await p.anotar() ? p.completar : p.soltar)(p.clave);
}
