import type { Disponibilidad, Dispositivo, Novedad } from './contenido.ts';

// Cómo se dicen en la página el estado de una novedad y dónde se usa. Un solo sitio: lo comparten la ficha de cada novedad
// y el índice, que además filtra por estas mismas claves.

export const EN: Record<Dispositivo, string> = {
  iphone: 'App para iPhone',
  'app-web': 'App web',
  web: 'Web',
  widget: 'Widget',
  panel: 'Panel',
  manager: 'Tentare Manager',
};

export type Estado = 'disponible' | 'activa' | 'beta' | 'proximamente';

export const ESTADOS: Record<Estado, string> = {
  disponible: 'Disponible',
  activa: 'Lo activas tú',
  beta: 'Beta',
  proximamente: 'Próximamente',
};

export function estadoDe(d: Disponibilidad): Estado {
  return d.tipo === 'todos' || d.tipo === 'app-store' ? 'disponible' : d.tipo;
}

/** El origen del panel: la edición vive en www y sus botones «Abrir en tu panel» van al host donde se entra. */
export const PANEL = 'https://admin.tentare.app';

/** Lo justo para pintar y filtrar una fila del índice, sin mandar al navegador el resto del contenido. */
export interface FilaIndice {
  id: string; titulo: string; tipo: 'lanzamiento' | 'mejora'; estado: Estado; en: Dispositivo[]; plan: boolean; ayuda?: string; accion?: string;
}

export function filaDe(n: Novedad, tipo: FilaIndice['tipo']): FilaIndice {
  return { id: n.id, titulo: n.titulo, tipo, estado: estadoDe(n.disponibilidad), en: n.en, plan: Boolean(n.plan), ayuda: n.ayuda, accion: n.accion };
}

/** Compara sin tildes ni mayúsculas: «clase fija» encuentra «Clase fíja» y «CLASE FIJA». */
export const plano = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export interface Filtro { texto: string; estado: Estado | 'todos'; en: Dispositivo | 'todos'; tipo: FilaIndice['tipo'] | 'todos'; plan: boolean }

export function pasa(f: FilaIndice, q: Filtro): boolean {
  if (q.estado !== 'todos' && f.estado !== q.estado) return false;
  if (q.en !== 'todos' && !f.en.includes(q.en)) return false;
  if (q.tipo !== 'todos' && f.tipo !== q.tipo) return false;
  if (q.plan && !f.plan) return false;
  const palabras = plano(q.texto).split(/\s+/).filter(Boolean);
  const heno = plano(`${f.titulo} ${f.en.map((d) => EN[d]).join(' ')}`);
  return palabras.every((p) => heno.includes(p));
}
