// La respuesta cuando la pregunta no sale fuera: sin modelo, sin gastar consulta y
// sin guardar la pregunta. Puro: se prueba con `node --test`.

import type { EventoAsistente } from './protocolo.ts';
import type { BloqueAsistente } from './tipos.ts';
import { CONSULTAS_CERRADAS } from './privacidad.ts';

export const TEXTO_SIN_IA = 'Tienes «Redactar con IA» apagado, así que tu pregunta no se envía fuera. Te dejo las cifras de tu estudio, calculadas aquí.';

export const TEXTO_CON_OPOSICION = [
  'Alguien se ha opuesto a que sus datos se usen en recomendaciones automáticas, así que no envío fuera preguntas escritas a mano. Te dejo las cifras de tu estudio, calculadas aquí.',
  '',
  'Puedes preguntarme esto tal cual:',
  ...CONSULTAS_CERRADAS.map(c => `- ${c}`),
].join('\n');

export function eventosSinIA(
  bloques: readonly BloqueAsistente[], refs: Record<string, { nombre: string; href: string | null }>, disponibles: number, texto: string = TEXTO_SIN_IA,
): EventoAsistente[] {
  return [
    // Sin conversación: la siguiente pregunta empieza de cero.
    { t: 'inicio', conversacionId: '', disponibles },
    ...(Object.keys(refs).length ? [{ t: 'referencias' as const, refs }] : []),
    { t: 'texto', delta: texto },
    ...bloques.map((bloque, i) => ({ t: 'bloque' as const, id: `local_${i}`, bloque })),
    { t: 'fin', unidades: 0, disponibles, motivo: 'OK' },
  ];
}
