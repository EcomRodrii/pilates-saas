// «Cerca de mí»: la distancia en línea recta y el orden de la lista. Puro.
export interface Punto { lat: number; lng: number }

export function kmEntre(a: Punto, b: Punto): number {
  const rad = (g: number) => (g * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export const textoDistancia = (km: number) =>
  km < 1 ? `${Math.max(1, Math.round(km * 10)) * 100} m` : `${km.toLocaleString('es-ES', { maximumFractionDigits: km < 10 ? 1 : 0 })} km`;

/** De más cerca a más lejos; los que no se sabe dónde están, al final y en el orden que traían. */
export function porCercania<T>(lista: readonly T[], slugDe: (x: T) => string, sitios: Readonly<Record<string, Punto>>, desde: Punto): { item: T; km: number | null }[] {
  return lista
    .map((item) => { const p = sitios[slugDe(item)]; return { item, km: p ? kmEntre(desde, p) : null }; })
    .sort((a, b) => (a.km ?? Infinity) - (b.km ?? Infinity) || 0);
}
