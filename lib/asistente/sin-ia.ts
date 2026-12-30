// La respuesta con «Redactar con IA» apagado: sin modelo, sin gastar consulta y
// sin guardar la pregunta. Puro: se prueba con `node --test`.

import type { EventoAsistente } from './protocolo.ts';
import type { BloqueAsistente } from './tipos.ts';

export const TEXTO_SIN_IA = 'Tienes «Redactar con IA» apagado, así que tu pregunta no se envía fuera. Te dejo las cifras de tu estudio, calculadas aquí.';

export function eventosSinIA(
  bloques: readonly BloqueAsistente[], refs: Record<string, { nombre: string; href: string | null }>, disponibles: number,
): EventoAsistente[] {
  return [
    // Sin conversación: la siguiente pregunta empieza de cero.
    { t: 'inicio', conversacionId: '', disponibles },
    ...(Object.keys(refs).length ? [{ t: 'referencias' as const, refs }] : []),
    { t: 'texto', delta: TEXTO_SIN_IA },
    ...bloques.map((bloque, i) => ({ t: 'bloque' as const, id: `local_${i}`, bloque })),
    { t: 'fin', unidades: 0, disponibles, motivo: 'OK' },
  ];
}
