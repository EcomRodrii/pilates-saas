/** Periodo cerrado del mes anterior, a partir de la fecha local del estudio. */
export function periodoMesAnterior(hoy: string): { desde: string; hasta: string; texto: string } {
  const [year, month] = hoy.split('-').map(Number);
  const desde = new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 10);
  const hasta = new Date(Date.UTC(year, month - 1, 1)).toISOString().slice(0, 10);
  const texto = new Date(`${desde}T12:00:00Z`).toLocaleDateString('es-ES', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return { desde, hasta, texto: texto.charAt(0).toUpperCase() + texto.slice(1) };
}
