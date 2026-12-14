// El reto de constancia del mes: semanas con al menos una clase verificada. Puro, sin `@/`.
import { lunesDe } from './ritmo.ts';
import { MARCOS, type Cosmetico } from './nivel.ts';

/** Semanas activas para completarlo. Las mismas para todas: con meta propia, bastaría ponerse 1. */
export const META_RETO = 4;
/** Primer mes con reto: antes no se reparte nada hacia atrás. */
export const RETO_DESDE = '2026-12';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
/** El marco de reto es el cordón, en el color del estudio donde se ve. */
export const MARCO_CORDON = 'var(--accent)';

export const nombreMes = (mes: string): string => {
  const n = MESES[Number(mes.slice(5, 7)) - 1] ?? '';
  return n.charAt(0).toUpperCase() + n.slice(1);
};

/** El marco de un mes (`reto-AAAA-MM`). Haberlo ganado se comprueba al equiparlo. */
export function marcoReto(id: unknown): Cosmetico | null {
  const m = typeof id === 'string' ? /^reto-(\d{4})-(0[1-9]|1[0-2])$/.exec(id) : null;
  return m ? { id: m[0], nombre: `${nombreMes(`${m[1]}-${m[2]}`)} ${m[1]}`, valor: MARCO_CORDON, nivel: 1 } : null;
}

/** Cualquier marco, de nivel o de reto. */
export const marcoDe = (id: unknown): Cosmetico | null => MARCOS.find((c) => c.id === id) ?? marcoReto(id);

const semanas = (dias: readonly string[], mes: string) => new Set(dias.filter((d) => d.startsWith(mes)).map(lunesDe));

/** Meses en los que llegó a la meta en un mismo estudio, como ids de marco. */
export function retosConseguidos(clases: readonly { dia: string; ficha: string }[]): string[] {
  const por = new Map<string, string[]>();
  for (const c of clases) {
    const clave = `${c.ficha}|${c.dia.slice(0, 7)}`;
    por.set(clave, [...(por.get(clave) ?? []), c.dia]);
  }
  const meses = [...por].map(([clave, dias]) => [clave.split('|')[1], dias] as const)
    .filter(([mes, dias]) => mes >= RETO_DESDE && semanas(dias, mes).size >= META_RETO)
    .map(([mes]) => `reto-${mes}`);
  return [...new Set(meses)].sort();
}

export interface EstadoReto { mes: string; semanas: number; meta: number; siguiente: 'ahora' | string | null }

/** `siguiente`: cuándo puede sumar otra semana. `ahora`, el lunes que viene, o `null` si ya no cabe en el mes. */
export function estadoReto(dias: readonly string[], hoy: string): EstadoReto {
  const mes = hoy.slice(0, 7);
  const activas = semanas(dias, mes);
  let siguiente: string | null = 'ahora';
  if (activas.has(lunesDe(hoy))) {
    const lunes = new Date(Date.parse(`${lunesDe(hoy)}T12:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
    siguiente = lunes.startsWith(mes) ? lunes : null;
  }
  return { mes, semanas: activas.size, meta: META_RETO, siguiente };
}
