// «Mi trayectoria»: hitos calculados de las asistencias. Sin tablas: nada que migrar. Puro, sin `@/`.
import { lunesDe } from './ritmo.ts';
import type { Periodo } from './objetivos-reglas.ts';

export interface Hito { id: string; nombre: string; detalle: string; conseguido: boolean }
export interface Trayectoria { total: number; desde: string | null; hitos: Hito[] }

const POR_CLASES: [number, string, string][] = [
  [1, 'first-step', 'First Step'], [10, 'finding-balance', 'Finding Balance'], [25, 'pilates-era', 'Pilates Era'],
  [50, 'glow-up', 'Glow Up'], [100, 'dedicated', 'Dedicated'],
];

type Meta = { periodo: Periodo; meta: number; desde: string; hasta?: string };

/** ¿Algún periodo, desde el que se lo puso (entero, como su progreso) y hasta que lo quitó, llegó a la meta? */
export function objetivoCumplido(o: Meta, dias: readonly string[]): boolean {
  const clave = (d: string) => (o.periodo === 'semana' ? lunesDe(d) : d.slice(0, 7));
  const n = new Map<string, number>();
  for (const d of dias) if (clave(d) >= clave(o.desde) && (!o.hasta || d <= o.hasta)) n.set(clave(d), (n.get(clave(d)) ?? 0) + 1);
  return [...n.values()].some((v) => v >= o.meta);
}

/** `dias`: el día (ISO) de cada clase asistida, una entrada por clase. */
export function trayectoriaDe(dias: readonly string[], hoy: string, objetivos: readonly Meta[]): Trayectoria {
  const total = dias.length;
  const desde = total > 0 ? [...dias].sort()[0] : null;
  const unAnio = desde ? `${Number(desde.slice(0, 4)) + 1}${desde.slice(4)}` <= hoy : false;
  return {
    total,
    desde,
    hitos: [
      ...POR_CLASES.map(([n, id, nombre]) => ({
        id, nombre, conseguido: total >= n,
        detalle: total >= n ? (n === 1 ? 'Tu primera clase' : `${n} clases`) : (n === 1 ? 'Tu primera clase' : `${total} de ${n} clases`),
      })),
      { id: 'one-year', nombre: 'One Year Together', detalle: 'Un año desde tu primera clase', conseguido: unAnio },
      { id: 'goal-getter', nombre: 'Goal Getter', detalle: 'Cumple uno de tus objetivos', conseguido: objetivos.some((o) => objetivoCumplido(o, dias)) },
    ],
  };
}
