// XP, nivel y cosméticos globales. Puro, sin `@/`. Todo sale de clases ASISTIDAS: no se puede farmear.

export const XP_POR_CLASE = 10;
export const NIVEL_MAXIMO = 50;

/** Clases para llegar al nivel `n` (documento de arquitectura, §31: 0,2 × (n−1)²). */
export const clasesPara = (n: number): number => (n <= 1 ? 0 : Math.max(1, Math.round(0.2 * (n - 1) ** 2)));

export function nivelDe(clases: number): number {
  let n = 1;
  while (n < NIVEL_MAXIMO && clases >= clasesPara(n + 1)) n++;
  return n;
}

export interface Progreso { nivel: number; xp: number; xpSiguiente: number | null; pct: number }

export function progresoDe(clases: number): Progreso {
  const nivel = nivelDe(clases);
  if (nivel === NIVEL_MAXIMO) return { nivel, xp: clases * XP_POR_CLASE, xpSiguiente: null, pct: 1 };
  const [de, a] = [clasesPara(nivel), clasesPara(nivel + 1)];
  return { nivel, xp: clases * XP_POR_CLASE, xpSiguiente: a * XP_POR_CLASE, pct: a > de ? (clases - de) / (a - de) : 0 };
}

export interface Cosmetico { id: string; nombre: string; valor: string; nivel: number }

export const COLORES: readonly Cosmetico[] = [
  { id: 'sage', nombre: 'Salvia', valor: '#5F7A5A', nivel: 5 },
  { id: 'blush', nombre: 'Blush', valor: '#B05A73', nivel: 10 },
  { id: 'lavender', nombre: 'Lavanda', valor: '#7A68A6', nivel: 18 },
  { id: 'gold', nombre: 'Oro', valor: '#96732A', nivel: 30 },
];
export const MARCOS: readonly Cosmetico[] = [
  { id: 'soft', nombre: 'Soft Bloom', valor: '#D9A5B3', nivel: 12 },
  { id: 'era', nombre: 'Pilates Era', valor: '#8FA585', nivel: 21 },
  { id: 'gold', nombre: 'Gold', valor: '#C2A14D', nivel: 30 },
];

/** Títulos bajo el nombre. `valor` = lo que se lee. */
export const TITULOS: readonly Cosmetico[] = [
  { id: 'first-move', nombre: 'First Move', valor: 'First Move', nivel: 3 },
  { id: 'sunday-reset', nombre: 'Sunday Reset', valor: 'Sunday Reset', nivel: 8 },
  { id: 'in-my-era', nombre: 'In My Era', valor: 'In My Era', nivel: 16 },
  { id: 'wellness-muse', nombre: 'Wellness Muse', valor: 'Wellness Muse', nivel: 25 },
];

/** Lo siguiente que se desbloquea y cuántas clases faltan. `null` = ya lo tiene todo. */
export function siguientePremioNivel(clases: number): { faltan: number; nivel: number; premios: string[] } | null {
  const nivel = nivelDe(clases);
  const todos = [...COLORES.map((c) => ({ ...c, que: `color ${c.nombre}` })), ...MARCOS.map((c) => ({ ...c, que: `marco ${c.nombre}` })), ...TITULOS.map((c) => ({ ...c, que: `título ${c.nombre}` }))];
  const pendientes = todos.filter((c) => c.nivel > nivel);
  if (pendientes.length === 0) return null;
  const n = Math.min(...pendientes.map((c) => c.nivel));
  return { faltan: clasesPara(n) - clases, nivel: n, premios: pendientes.filter((c) => c.nivel === n).map((c) => c.que) };
}

/** El cosmético, solo si lo tiene desbloqueado con ese nivel. */
export const desbloqueado = (lista: readonly Cosmetico[], id: unknown, nivel: number): Cosmetico | null =>
  lista.find((c) => c.id === id && nivel >= c.nivel) ?? null;
