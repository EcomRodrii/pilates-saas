import { REGLAS } from '../notifications/catalog.ts';
import { PUSH_POR_TIPO, pushEfectivo, type RolConPushPorTipo } from '../notifications/push-por-tipo.ts';

type Preferencia = { category: string; push: boolean; pushEventos?: Record<string, boolean> };

/** El permiso del dispositivo no implica que ella quiera recibir algún tipo. */
export function hayPushElegido(prefs: readonly Preferencia[], rol: RolConPushPorTipo = 'SOCIA'): boolean {
  return PUSH_POR_TIPO[rol].some((g) => g.tipos.some(({ evento }) => {
    const p = prefs.find((p) => p.category === REGLAS[evento].category);
    return pushEfectivo(p?.push ?? true, p?.pushEventos, evento);
  }));
}

// Solo las categorías de la app alumna; no incluye los avisos de Network.
export const CATEGORIAS_BANDEJA_ALUMNA = [
  { category: 'reservas', label: 'Reservas y listas de espera' },
  { category: 'clases', label: 'Clases y recordatorios' },
  { category: 'pagos', label: 'Bonos y pagos' },
  { category: 'mensajeria', label: 'Mensajes, amigas y comunidad' },
  { category: 'sistema', label: 'Avisos de la cuenta' },
] as const;
